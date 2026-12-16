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
  BackwardBatchCell,
  BackwardColumn,
  BackwardResult,
  BinInfo,
  ColumnIndex,
  ColumnPlan,
  TicketInput,
} from './types';
import { COLUMN_KINDS } from './types';

// 逆算(03 §3-4)。丸めるのは t・v・w だけで、途中の値は丸めない。

const PERCENT = new Decimal(100);

const EMPTY_CELL: BackwardBatchCell = { q: null, r: null, s: null, t: null, u: null, v: null };

/** 使われている列(計の列を除く)。 */
interface ColumnSlot {
  readonly index: ColumnIndex;
  readonly kind: MaterialKind;
  readonly bin: BinInfo;
}

const isAggregate = (kind: MaterialKind): boolean => kind === 4 || kind === 5;

/** その列の計量値。空・空白だけは値なし(null)。数値として読めない文字列は例外のまま。 */
function measuredOf(usable: UsableBatch, binNo: number): Decimal | null {
  const text = usable.batch.details.find((d) => d.binNo === binNo)?.measuredValue ?? null;
  return text === null || text.trim() === '' ? null : toDecimal(text);
}

/** 容量変更 q = 計量値 ÷ 練量。 */
function capacityQ(usable: UsableBatch, slot: ColumnSlot): Decimal | null {
  const measured = measuredOf(usable, slot.bin.binNo);
  return measured === null ? null : div(measured, usable.volume);
}

/** 骨材の表面水補正 s = q ÷ (1 + 表面水率/100)。 */
function aggregateS(usable: UsableBatch, slot: ColumnSlot, q: Decimal): Decimal {
  const detail = usable.batch.details.find((d) => d.binNo === slot.bin.binNo);
  const g = surfaceRateOf(slot.kind, detail?.surfaceWaterRate ?? null) ?? new Decimal(0);
  return div(q, add(new Decimal(1), div(g, PERCENT)));
}

/** 水の補正量: 同じバッチの各骨材列の (q − s) の合計(計量値のない骨材は含めない)。 */
function waterCorrection(usable: UsableBatch, slots: readonly ColumnSlot[]): Decimal {
  const parts = slots
    .filter((slot) => isAggregate(slot.kind))
    .map((slot) => {
      const q = capacityQ(usable, slot);
      return q === null ? null : sub(q, aggregateS(usable, slot, q));
    });
  return sumCorrections(parts);
}

/** 表面水補正 s(補正のない列は null)。 */
function correctedS(
  usable: UsableBatch,
  slot: ColumnSlot,
  q: Decimal,
  slots: readonly ColumnSlot[],
): Decimal | null {
  if (isAggregate(slot.kind)) return aggregateS(usable, slot, q);
  if (slot.kind === 3) return add(q, waterCorrection(usable, slots));
  return null;
}

function buildCell(
  usable: UsableBatch,
  slot: ColumnSlot,
  slots: readonly ColumnSlot[],
  factor: Decimal,
): BackwardBatchCell {
  const q = capacityQ(usable, slot);
  if (q === null) return EMPTY_CELL;
  const s = correctedS(usable, slot, q, slots);
  const r = s === null ? null : sub(s, q);
  const t = roundTo(s ?? q, slot.bin.decimals);
  const u = t === null ? null : div(t, factor);
  return { q, r, s, t, u, v: roundTo(u, slot.bin.decimals) };
}

/** w = Round(Σ(v × n) ÷ Σn, keta)。値のあるバッチが 0 件なら null。 */
function averageW(
  cells: ReadonlyMap<number, BackwardBatchCell>,
  usable: readonly UsableBatch[],
  keta: number,
): Decimal | null {
  let weighted = new Decimal(0);
  let volumeSum = new Decimal(0);
  for (const u of usable) {
    const v = cells.get(u.batch.batchNo)?.v ?? null;
    if (v === null) continue;
    weighted = add(weighted, mul(v, u.volume));
    volumeSum = add(volumeSum, u.volume);
  }
  return volumeSum.isZero() ? null : roundTo(div(weighted, volumeSum), keta);
}

function buildColumn(
  slot: ColumnSlot,
  input: TicketInput,
  usable: readonly UsableBatch[],
  slots: readonly ColumnSlot[],
  factor: Decimal | null,
): BackwardColumn {
  const cells = new Map<number, BackwardBatchCell>();
  for (const u of usable) {
    cells.set(u.batch.batchNo, factor === null ? EMPTY_CELL : buildCell(u, slot, slots, factor));
  }
  const batches: Record<number, BackwardBatchCell> = {};
  for (const batch of input.batches)
    batches[batch.batchNo] = cells.get(batch.batchNo) ?? EMPTY_CELL;
  return { index: slot.index, w: averageW(cells, usable, slot.bin.decimals), batches };
}

/** 逆算。使われている列(plan.slots が非 null の列)だけを、インデックスの昇順で返す。 */
export function calculateBackward(input: TicketInput, plan: ColumnPlan): BackwardResult {
  const factor = usableVolumeFactor(input.header);
  const usable = usableBatches(input.batches);
  const slots = plan.slots.flatMap((bin, index): ColumnSlot[] =>
    bin === null
      ? []
      : [{ index: index as ColumnIndex, kind: COLUMN_KINDS[index] as MaterialKind, bin }],
  );
  return { columns: slots.map((slot) => buildColumn(slot, input, usable, slots, factor)) };
}
