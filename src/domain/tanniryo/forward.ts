import { Decimal, add, div, mul, roundTo, sub, toDecimal } from '@/domain/numeric/decimal';
import type { MaterialKind } from '@/domain/settings/keys';
import {
  surfaceRateOf,
  sumCorrections,
  usableBatches,
  usableVolumeFactor,
  type UsableBatch,
} from './shared-rules';
import type {
  BatchInput,
  BinInfo,
  ColumnIndex,
  ColumnPlan,
  ForwardBatchCell,
  ForwardColumn,
  ForwardResult,
  TicketInput,
} from './types';
import { COLUMN_KINDS } from './types';

// 順算(03 §3-3)。丸めるのは f(計量桁)・k(計量桁)・m(計量桁+1 桁)だけで、途中の値は丸めない。

const PERCENT = new Decimal(100);

/** 列ごとに 1 回だけ決まる値(バッチに依らない)。 */
interface ColumnBase {
  readonly index: ColumnIndex;
  readonly kind: MaterialKind;
  readonly bin: BinInfo;
  readonly e: Decimal | null; // 容積保証
  readonly f: Decimal | null; // 丸め
}

const EMPTY_CELL: ForwardBatchCell = {
  e: null,
  g: null,
  h: null,
  i: null,
  j: null,
  k: null,
  m: null,
};

const isAggregate = (kind: MaterialKind): boolean => kind === 4 || kind === 5;

/** 指示値(出荷指示配合値)があればそれ、なければ配合計画値。どちらも無ければ null。 */
function instructedOrPlanned(input: TicketInput, binNo: number): Decimal | null {
  const text = input.instructedAmounts[binNo] ?? input.plannedAmounts[binNo];
  return text === undefined || text.trim() === '' ? null : toDecimal(text);
}

function buildBase(
  input: TicketInput,
  index: ColumnIndex,
  bin: BinInfo,
  factor: Decimal | null,
): ColumnBase {
  const kind = COLUMN_KINDS[index] as MaterialKind;
  const d = instructedOrPlanned(input, bin.binNo);
  if (d === null || factor === null) return { index, kind, bin, e: null, f: null };
  const e = mul(d, factor);
  return { index, kind, bin, e, f: roundTo(e, bin.decimals) };
}

function surfaceRate(batch: BatchInput, base: ColumnBase): Decimal | null {
  const detail = batch.details.find((d) => d.binNo === base.bin.binNo);
  return surfaceRateOf(base.kind, detail?.surfaceWaterRate ?? null);
}

/** 水の補正量: 同じバッチの各骨材列の f × 表面水率 / 100 の合計(f が空の骨材は 0)。 */
function waterCorrection(batch: BatchInput, bases: readonly ColumnBase[]): Decimal {
  const parts = bases
    .filter((b) => isAggregate(b.kind))
    .map((b) => {
      const rate = surfaceRate(batch, b);
      return b.f === null || rate === null ? null : div(mul(b.f, rate), PERCENT);
    });
  return sumCorrections(parts);
}

/** 表面水補正後の値 i と、骨材の表面水率 g(補正のない列は両方 null)。 */
function correctedValue(
  base: ColumnBase,
  f: Decimal,
  batch: BatchInput,
  bases: readonly ColumnBase[],
): { readonly g: Decimal | null; readonly i: Decimal | null } {
  if (isAggregate(base.kind)) {
    const g = surfaceRate(batch, base) ?? new Decimal(0);
    return { g, i: mul(f, add(new Decimal(1), div(g, PERCENT))) };
  }
  if (base.kind === 3) return { g: null, i: sub(f, waterCorrection(batch, bases)) };
  return { g: null, i: null };
}

function buildCell(
  base: ColumnBase,
  usable: UsableBatch,
  bases: readonly ColumnBase[],
  factor: Decimal,
): ForwardBatchCell {
  if (base.f === null) return EMPTY_CELL;
  const { g, i } = correctedValue(base, base.f, usable.batch, bases);
  const h = i === null ? null : sub(i, base.f);
  const j = mul(i ?? base.f, usable.volume);
  const k = roundTo(j, base.bin.decimals);
  const m = k === null ? null : roundTo(div(div(k, usable.volume), factor), base.bin.decimals + 1);
  return { e: base.e, g, h, i, j, k, m };
}

function buildColumn(
  base: ColumnBase,
  batches: readonly BatchInput[],
  usable: readonly UsableBatch[],
  bases: readonly ColumnBase[],
  factor: Decimal | null,
): ForwardColumn {
  const cells: Record<number, ForwardBatchCell> = {};
  for (const batch of batches) {
    const found = usable.find((u) => u.batch.batchNo === batch.batchNo);
    cells[batch.batchNo] =
      found === undefined || factor === null ? EMPTY_CELL : buildCell(base, found, bases, factor);
  }
  return { index: base.index, f: base.f, batches: cells };
}

/** 順算。使われている列(plan.slots が非 null の列)だけを、インデックスの昇順で返す。 */
export function calculateForward(input: TicketInput, plan: ColumnPlan): ForwardResult {
  const factor = usableVolumeFactor(input.header);
  const usable = usableBatches(input.batches);
  const bases = plan.slots.flatMap((bin, index) =>
    bin === null ? [] : [buildBase(input, index as ColumnIndex, bin, factor)],
  );
  return {
    columns: bases.map((base) => buildColumn(base, input.batches, usable, bases, factor)),
  };
}
