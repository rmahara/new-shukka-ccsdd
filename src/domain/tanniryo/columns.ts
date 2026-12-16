import type { MaterialKind } from '@/domain/settings/keys';
import {
  AGGREGATE_COLUMN_INDEX,
  COLUMN_COUNT,
  COLUMN_KINDS,
  type BinInfo,
  type ColumnPlan,
  type ExcludedReason,
  type TicketInput,
  type TicketWarning,
} from './types';

// 15 列へのビンの割り当てと警告(03 §2)。計算はせず、値の有無だけで判断する。

/** 計の列(細骨材計・粗骨材計)のインデックス。ビンを割り当てない。 */
const TOTAL_COLUMN_INDEXES: readonly number[] = Object.values(AGGREGATE_COLUMN_INDEX);

/** 材料区分ごとの、ビンを割り当てられる列のインデックス(昇順)。 */
function columnsOfKind(kind: MaterialKind): readonly number[] {
  return COLUMN_KINDS.flatMap((columnKind, index) =>
    columnKind === kind && !TOTAL_COLUMN_INDEXES.includes(index) ? [index] : [],
  );
}

function isMaterialKind(value: number): value is MaterialKind {
  return Number.isInteger(value) && value >= 1 && value <= 6;
}

/** 値があるか。null・空文字・空白のみは無し、'0' は有り。 */
function hasValue(text: string | null | undefined): boolean {
  return text !== null && text !== undefined && text.trim() !== '';
}

function ascending(binNos: Iterable<number>): readonly number[] {
  return [...new Set(binNos)].sort((a, b) => a - b);
}

/** 配合計画値のあるビン番号(昇順)。 */
function plannedBinNos(input: TicketInput): readonly number[] {
  return ascending(
    Object.entries(input.plannedAmounts)
      .filter(([, value]) => hasValue(value))
      .map(([binNo]) => Number(binNo)),
  );
}

/** 配合にはないが、動荷重に設定値か計量値があるビン番号(昇順)。表面水率だけのビンは含めない。 */
function extraBinNos(input: TicketInput, planned: ReadonlySet<number>): readonly number[] {
  const used = input.batches.flatMap((batch) =>
    batch.details
      .filter((d) => hasValue(d.setValue) || hasValue(d.measuredValue))
      .map((d) => d.binNo),
  );
  return ascending(used.filter((binNo) => !planned.has(binNo)));
}

/** 対象外の理由。優先順位は 使用外 → 区分不正 → マスタに無い(design「仕様に無い境界の扱い」8)。 */
function excludedReason(bin: BinInfo | undefined): ExcludedReason | null {
  if (bin !== undefined && !bin.isActive) return 'inactive';
  if (bin !== undefined && !isMaterialKind(bin.materialKind)) return 'invalidKind';
  if (bin === undefined) return 'unknown';
  return null;
}

/**
 * ビンを 15 列に割り当てる。
 * 区分ごとに、配合計画値のあるビン、続いて配合外で動荷重に値のあるビンを、それぞれビン番号の昇順で
 * 先頭の列から詰める。割り当てたビンは必ず配合か動荷重で使われているので、slots が非 null の列が
 * そのまま「使われている列」になる。
 */
export function assignColumns(input: TicketInput): ColumnPlan {
  const planned = plannedBinNos(input);
  const candidates = [...planned, ...extraBinNos(input, new Set(planned))];

  const masterByNo = new Map<number, BinInfo>();
  for (const bin of input.bins) {
    if (!masterByNo.has(bin.binNo)) masterByNo.set(bin.binNo, bin);
  }

  const slots: (BinInfo | null)[] = Array.from({ length: COLUMN_COUNT }, () => null);
  const filled = new Map<MaterialKind, number>();
  const warnings: TicketWarning[] = [];

  for (const binNo of candidates) {
    const bin = masterByNo.get(binNo);
    const reason = excludedReason(bin);
    if (reason !== null || bin === undefined || !isMaterialKind(bin.materialKind)) {
      warnings.push({ kind: 'excluded', binNo, reason: reason ?? 'unknown' });
      continue;
    }
    const kind = bin.materialKind;
    const columns = columnsOfKind(kind);
    const used = filled.get(kind) ?? 0;
    const column = columns[used];
    if (column === undefined) {
      warnings.push({ kind: 'overflow', binNo, materialKind: kind });
      continue;
    }
    slots[column] = bin;
    filled.set(kind, used + 1);
  }

  return { slots, warnings: [...warnings].sort((a, b) => a.binNo - b.binNo) };
}
