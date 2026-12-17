import type { PrintRow, PrintRowId, PrintTable } from '@/domain/tanniryo/types';
import { estimateWidth } from './draw';
import { TANNIRYO_FONT, TANNIRYO_INNER, TANNIRYO_SIZE } from './layout-constants';

/**
 * 単位量計量印字記録の配置(現行 TanniryoLayout.Keisan と同じ規則)。
 * 長さは u(1/100 インチ)、文字の大きさは pt。
 *
 * このファイルの構成:
 * - 大きさの決定(下記。表の列幅・縦横の縮小率・ブロック・文字の大きさ)
 * - 行の置き方(タスク 2.2 がこの下に足す。computeSizing の結果 TicketSizing と flattenRows の行を使う)
 */

export interface TicketSizing {
  /** 印字行の総数(全ブロックの行数の合計) */
  readonly rowCount: number;
  /** table.columns.length */
  readonly columnCount: number;
  /** 材料列の左端の x */
  readonly columnLeft: number;
  /** 材料列の幅。列数 0 なら上限、それ以外は min(上限, (右端 − columnLeft) / 列数) */
  readonly columnWidth: number;
  /** columnLeft + columnWidth × 列数 */
  readonly tableRight: number;
  /** 列見出しの上端 */
  readonly headingTop: number;
  /** 列見出しの下端 = 表の最初の行の上端 */
  readonly headingBottom: number;
  /** 各行のブロック番号(0 始まり、行の並びと同じ長さ) */
  readonly blockNos: readonly number[];
  /** 縦の縮小率(1 以下、下限 minVerticalScale) */
  readonly verticalScale: number;
  /** 横の縮小率(1 以下。下限なし) */
  readonly horizontalScale: number;
  /** 行の高さ。全ページ共通 */
  readonly rowHeight: number;
  /** 本文の文字の大きさ(下限あり) */
  readonly bodyFontSize: number;
  /** 列見出しの文字の大きさ(下限なし) */
  readonly headingFontSize: number;
}

/** 差・合否判定基準・合否判定は 1 つのブロックにまとめる(現行の BlockKey)。 */
const BLOCK_KEY_ALIASES: Partial<Readonly<Record<PrintRowId, PrintRowId>>> = {
  kijun: 'diff',
  verdict: 'diff',
};

function blockKey(id: PrintRowId): PrintRowId {
  return BLOCK_KEY_ALIASES[id] ?? id;
}

/** blocks の行を上から順に 1 つの配列にする。 */
export function flattenRows(table: PrintTable): readonly PrintRow[] {
  return table.blocks.flatMap((block) => block.rows);
}

/**
 * 行ごとのブロック番号(0 始まり)。行の種類(ID)が変わるたびに +1。
 * バッチごとの行は同じ ID が続くので 1 ブロック。tanniryo-calc の PrintBlock(3 区分)より細かい。
 */
export function blockNumbers(rows: readonly PrintRow[]): readonly number[] {
  const numbers: number[] = [];
  rows.forEach((row, index) => {
    if (index === 0) {
      numbers.push(0);
      return;
    }
    const sameBlock = blockKey(row.id) === blockKey(rows[index - 1]!.id);
    numbers.push(sameBlock ? numbers[index - 1]! : numbers[index - 1]! + 1);
  });
  return numbers;
}

function computeColumnWidth(columnCount: number, columnLeft: number): number {
  if (columnCount === 0) return TANNIRYO_SIZE.maxColumnWidth;
  return Math.min(TANNIRYO_SIZE.maxColumnWidth, (TANNIRYO_INNER.right - columnLeft) / columnCount);
}

/** 1 ページ目の空きだけで決める。必要 <= 空き なら 1、そうでなければ下限つきの空き / 必要。 */
function computeVerticalScale(rowCount: number, headingBottom: number): number {
  const needed = rowCount * TANNIRYO_SIZE.rowHeight;
  const available = TANNIRYO_INNER.bottom - headingBottom;
  if (needed <= available) return 1;
  return Math.max(TANNIRYO_SIZE.minVerticalScale, available / needed);
}

/** 文字が列の幅に入るための文字の倍率(1 以下)。8pt での最大見積り幅で測る。 */
function computeHorizontalScale(texts: readonly string[], columnWidth: number): number {
  const fitWidth = columnWidth - TANNIRYO_SIZE.cellPadding * 2;
  const widest = texts.reduce(
    (max, text) => Math.max(max, estimateWidth(text, TANNIRYO_FONT.body)),
    0,
  );
  return widest <= fitWidth || widest <= 0 ? 1 : fitWidth / widest;
}

/**
 * 値のセル(結合された側を除く)の文字列。結合セルも 1 列の幅で測る(現行の YokoBairitsu と同じ)。
 */
function cellTexts(rows: readonly PrintRow[]): readonly string[] {
  return rows.flatMap((row) => row.cells.filter((cell) => !cell.covered).map((cell) => cell.text));
}

function headingTexts(table: PrintTable): readonly string[] {
  return table.columns.flatMap((column) => [column.heading, column.symbol]);
}

/** 表の大きさ(列幅・縦横の縮小率・ブロック・文字の大きさ)を決める。副作用なし。 */
export function computeSizing(table: PrintTable): TicketSizing {
  const rows = flattenRows(table);
  const columnCount = table.columns.length;
  const columnLeft =
    TANNIRYO_INNER.left +
    TANNIRYO_SIZE.materialWidth +
    TANNIRYO_SIZE.unitWidth +
    TANNIRYO_SIZE.batchWidth;
  const columnWidth = computeColumnWidth(columnCount, columnLeft);
  const headingTop =
    TANNIRYO_INNER.top +
    TANNIRYO_SIZE.titleHeight +
    TANNIRYO_SIZE.headerRowHeight * TANNIRYO_SIZE.headerRowCount +
    TANNIRYO_SIZE.headerGap;
  const headingBottom = headingTop + TANNIRYO_SIZE.headingHeight;
  const verticalScale = computeVerticalScale(rows.length, headingBottom);
  const horizontalScale = computeHorizontalScale(cellTexts(rows), columnWidth);
  const headingScale = computeHorizontalScale(headingTexts(table), columnWidth);

  return {
    rowCount: rows.length,
    columnCount,
    columnLeft,
    columnWidth,
    tableRight: columnLeft + columnWidth * columnCount,
    headingTop,
    headingBottom,
    blockNos: blockNumbers(rows),
    verticalScale,
    horizontalScale,
    rowHeight: TANNIRYO_SIZE.rowHeight * verticalScale,
    bodyFontSize: Math.max(
      TANNIRYO_FONT.bodyMin,
      TANNIRYO_FONT.body * Math.min(verticalScale, horizontalScale),
    ),
    headingFontSize: TANNIRYO_FONT.body * headingScale,
  };
}
