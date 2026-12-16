import {
  Decimal,
  add,
  div,
  mul,
  roundTo,
  sub,
  toDecimal,
  type DecimalText,
} from '@/domain/numeric/decimal';
import type { MaterialKind } from '@/domain/settings/keys';
import { divisor } from './shared-rules';
import {
  COLUMN_KINDS,
  type AggregateKind,
  type AggregateResult,
  type BatchInput,
  type BinInfo,
  type ColumnIndex,
  type ColumnPlan,
  type GosaDigits,
  type JudgeBatchCell,
  type JudgeColumn,
  type JudgeResult,
  type JudgeSettings,
  type TicketInput,
  type TicketVerdict,
} from './types';

// 判定(03 §3-2)。設定値計・計量値計はバッチをまたいで合計し(練量の条件は掛けない)、
// 〔A〕〔B〕は計量桁+1 桁へ、差は差の桁へ丸める。計・差は丸めた後の値から求める。

const PERCENT = new Decimal(100);

/** 骨材の区分(計の列を持つ区分)。 */
const AGGREGATE_KINDS: readonly AggregateKind[] = [4, 5];

/** 使われている列(計の列を除く)。 */
interface ColumnSlot {
  readonly index: ColumnIndex;
  readonly kind: MaterialKind;
  readonly bin: BinInfo;
}

const isAggregateKind = (kind: MaterialKind): kind is AggregateKind => kind === 4 || kind === 5;

/** 空・空白だけは値なし(null)。数値として読めない文字列は例外のまま。 */
function parseValue(text: DecimalText | null | undefined): Decimal | null {
  return text === null || text === undefined || text.trim() === '' ? null : toDecimal(text);
}

/** 値のあるものだけを足す。1 つもなければ null。 */
function sumPresent(values: readonly (Decimal | null)[]): Decimal | null {
  return values.reduce<Decimal | null>((sum, value) => {
    if (value === null) return sum;
    return sum === null ? value : add(sum, value);
  }, null);
}

function detailOf(batch: BatchInput, binNo: number) {
  return batch.details.find((d) => d.binNo === binNo);
}

/** 〔A〕〔B〕 = Round(合計 ÷ 割る数, 計量桁+1)。合計または割る数が空なら null。 */
function unitAmount(total: Decimal | null, divisorValue: Decimal | null, keta: number) {
  if (total === null || divisorValue === null) return null;
  return roundTo(div(total, divisorValue), keta + 1);
}

/** 差(%)= Round((B−A)÷A×100, 差の桁)。A が空・0、B が空なら null。-0 は 0。 */
function differenceOf(a: Decimal | null, b: Decimal | null, digits: GosaDigits): Decimal | null {
  if (a === null || b === null || a.isZero()) return null;
  return roundTo(mul(div(sub(b, a), a), PERCENT), digits);
}

/** 合否 = −基準 ≦ 差 ≦ +基準(境界を含む)。差が空なら null。 */
function passOf(diff: Decimal | null, kijun: DecimalText): boolean | null {
  if (diff === null) return null;
  const limit = toDecimal(kijun);
  return diff.gte(limit.neg()) && diff.lte(limit);
}

function buildColumn(
  slot: ColumnSlot,
  input: TicketInput,
  divisorValue: Decimal | null,
  settings: JudgeSettings,
): JudgeColumn {
  const batches: Record<number, JudgeBatchCell> = {};
  const sets: (Decimal | null)[] = [];
  const measured: (Decimal | null)[] = [];
  for (const batch of input.batches) {
    const detail = detailOf(batch, slot.bin.binNo);
    const n = parseValue(detail?.measuredValue);
    batches[batch.batchNo] = { n };
    sets.push(parseValue(detail?.setValue));
    measured.push(n);
  }
  const setTotal = sumPresent(sets);
  const measuredTotal = sumPresent(measured);
  const a = unitAmount(setTotal, divisorValue, slot.bin.decimals);
  const b = unitAmount(measuredTotal, divisorValue, slot.bin.decimals);
  const base = { index: slot.index, batches, setTotal, measuredTotal, a, b };
  if (isAggregateKind(slot.kind)) return { ...base, diff: null, pass: null, kijun: null };
  const kijun = settings.kijunByKind[slot.kind];
  const diff = differenceOf(a, b, settings.gosaDigits);
  return { ...base, diff, pass: passOf(diff, kijun), kijun };
}

/** 骨材の計の列。個別列の丸めた後の〔A〕〔B〕を合計する(丸めない)。 */
function buildAggregate(
  kind: AggregateKind,
  members: readonly JudgeColumn[],
  settings: JudgeSettings,
): AggregateResult {
  const a = sumPresent(members.map((c) => c.a));
  const b = sumPresent(members.map((c) => c.b));
  const kijun = settings.kijunByKind[kind];
  const diff = differenceOf(a, b, settings.gosaDigits);
  return { kind, a, b, diff, pass: passOf(diff, kijun), kijun, width: members.length };
}

/** 判定のある(差のある)列が 1 つ以上あり、1 つでも不合格なら fail、すべて合格なら pass、0 件なら none。 */
function verdictOf(passes: readonly (boolean | null)[]): TicketVerdict {
  const judged = passes.filter((p): p is boolean => p !== null);
  if (judged.length === 0) return 'none';
  return judged.every((p) => p) ? 'pass' : 'fail';
}

/** 判定。使われている列(plan.slots が非 null の列)だけを、インデックスの昇順で返す。 */
export function calculateJudge(
  input: TicketInput,
  plan: ColumnPlan,
  settings: JudgeSettings,
): JudgeResult {
  const divisorValue = divisor(input.header);
  const slots = plan.slots.flatMap((bin, index): ColumnSlot[] =>
    bin === null
      ? []
      : [{ index: index as ColumnIndex, kind: COLUMN_KINDS[index] as MaterialKind, bin }],
  );
  const columns = slots.map((slot) => buildColumn(slot, input, divisorValue, settings));
  const aggregates = AGGREGATE_KINDS.flatMap((kind): AggregateResult[] => {
    const members = columns.filter((_, i) => slots[i]?.kind === kind);
    return members.length === 0 ? [] : [buildAggregate(kind, members, settings)];
  });
  const verdict = verdictOf([...columns, ...aggregates].map((c) => c.pass));
  return { columns, aggregates, verdict };
}
