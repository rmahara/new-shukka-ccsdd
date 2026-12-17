import { materialName } from '@/domain/master/material-kind';
import { AGGREGATE_COLUMN_INDEX, COLUMN_COUNT, COLUMN_KINDS } from '@/domain/tanniryo/types';

// 納入書の配合表: 15 列の列名と、計の列を除く 13 列の選び方。
// 現行 TanniryoCalc.MakeRetsuMei と同じ規則: 区分の列が 1 つならその区分名、複数なら区分名 + 丸数字。
// 名前はビンの割り当てと無関係に列の位置だけで決まる(ビンが入らない列にも付く)。

const MARU_SUJI: readonly string[] = ['①', '②', '③'];
const TOTAL_SUFFIX = '計';

const TOTAL_COLUMN_INDEXES: readonly number[] = Object.values(AGGREGATE_COLUMN_INDEX);

/** 配合表に出す 13 列(計の列 7、11 を除く)の 15 列中のインデックス。 */
export const MIX_TABLE_COLUMN_INDEXES: readonly number[] = Array.from(
  { length: COLUMN_COUNT },
  (_, index) => index,
).filter((index) => !TOTAL_COLUMN_INDEXES.includes(index));

/** 列の位置(0〜14)の列名。 */
export function columnHeading(index: number): string {
  const kind = COLUMN_KINDS[index];
  if (!Number.isInteger(index) || kind === undefined) {
    throw new RangeError(`列の位置は 0〜${COLUMN_COUNT - 1} の整数で指定してください: ${index}`);
  }
  if (TOTAL_COLUMN_INDEXES.includes(index)) return materialName(kind) + TOTAL_SUFFIX;

  const sameKind = COLUMN_KINDS.flatMap((k, i) =>
    k === kind && !TOTAL_COLUMN_INDEXES.includes(i) ? [i] : [],
  );
  if (sameKind.length === 1) return materialName(kind);
  const order = sameKind.indexOf(index);
  return materialName(kind) + (MARU_SUJI[order] ?? '');
}

/** 15 列すべての列名。 */
export function columnHeadings(): readonly string[] {
  return COLUMN_KINDS.map((_, index) => columnHeading(index));
}

/** 配合表 13 列の見出し。 */
export function mixTableHeadings(): readonly string[] {
  return MIX_TABLE_COLUMN_INDEXES.map(columnHeading);
}
