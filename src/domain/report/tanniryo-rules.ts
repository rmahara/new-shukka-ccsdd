import type { PrintRow, PrintRowId, PrintTable } from '@/domain/tanniryo/types';
import type { LineCommand, RectCommand } from './draw';
import { TANNIRYO_INNER, TANNIRYO_RULE_WIDTH, TANNIRYO_SIZE } from './layout-constants';
import { flattenRows, type RowPlacement, type TicketLayout } from './tanniryo-layout';

/**
 * 単位量計量印字記録の罫線の規則(現行 TanniryoPrint.DrawKeisen と同じ)。
 * 長さは u(1/100 インチ)。表を描くページ(伝票の中のページ)ごとに、線と枠の命令を返す純粋関数。
 */

export type HorizontalRuleKind = 'frame' | 'block' | 'dotted';

export type RuleCommand = LineCommand | RectCommand;

/** 判定の最初の行(A)と逆算の最初の行(q)。この行の上は太線にする。 */
const THICK_RULE_BELOW_IDS: ReadonlySet<PrintRowId> = new Set<PrintRowId>(['A', 'q']);

const RULE_WIDTH_BY_KIND: Readonly<Record<HorizontalRuleKind, number>> = {
  frame: TANNIRYO_RULE_WIDTH.frame,
  block: TANNIRYO_RULE_WIDTH.block,
  dotted: TANNIRYO_RULE_WIDTH.dotted,
};

/**
 * 行と行の間の横線の種類。
 * 次の行が判定の最初の行(A)か逆算の最初の行(q)で、種別が変わるなら太線(frame)、
 * ブロックが変わるだけなら細線(block)、同じブロックの中は点線(dotted)。
 */
export function horizontalRuleKind(
  currentId: PrintRowId,
  nextId: PrintRowId,
  isSameBlock: boolean,
): HorizontalRuleKind {
  if (THICK_RULE_BELOW_IDS.has(nextId) && currentId !== nextId) return 'frame';
  return isSameBlock ? 'dotted' : 'block';
}

function line(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  lineWidth: number,
  dashed = false,
): LineCommand {
  return { kind: 'line', x1, y1, x2, y2, lineWidth, dashed };
}

/** そのページに置かれた行(上から順)。 */
function rowsOnPage(layout: TicketLayout, pageInTicket: number): readonly RowPlacement[] {
  return layout.rows.filter((placement) => placement.pageInTicket === pageInTicket);
}

/** 行の間の横線。ページの最初の行の上と最後の行の下には引かない(外枠が担う)。 */
function horizontalRules(
  rows: readonly PrintRow[],
  page: readonly RowPlacement[],
  right: number,
): readonly LineCommand[] {
  const commands: LineCommand[] = [];
  for (let n = 0; n + 1 < page.length; n += 1) {
    const current = page[n]!;
    const next = page[n + 1]!;
    const kind = horizontalRuleKind(
      rows[current.rowIndex]!.id,
      rows[next.rowIndex]!.id,
      current.blockNo === next.blockNo,
    );
    const y = current.top + current.height;
    commands.push(
      line(TANNIRYO_INNER.left, y, right, y, RULE_WIDTH_BY_KIND[kind], kind === 'dotted'),
    );
  }
  return commands;
}

/** 行の結合セルの内側にある区切りの番号(1 始まり。先頭セルの列 c、幅 s なら c < i < c + s)。 */
function mergedInteriorSeparators(row: PrintRow): ReadonlySet<number> {
  const interior = new Set<number>();
  row.cells.forEach((cell, column) => {
    if (cell.covered || cell.colSpan < 2) return;
    for (let i = column + 1; i < column + cell.colSpan; i += 1) interior.add(i);
  });
  return interior;
}

/** 単位の左・バッチの左・最初の材料列の左(列見出しの上端からそのページの表の下端まで)。 */
function leftVerticalRules(
  columnLeft: number,
  top: number,
  bottom: number,
): readonly LineCommand[] {
  const batchX = columnLeft - TANNIRYO_SIZE.batchWidth;
  const unitX = batchX - TANNIRYO_SIZE.unitWidth;
  return [unitX, batchX, columnLeft].map((x) => line(x, top, x, bottom, TANNIRYO_RULE_WIDTH.block));
}

/**
 * 材料列の区切り(2 列目以降の左)。見出し部分は常に引き、行の部分は行ごとに引く。
 * 結合セルの内側(先頭セルの列 < 区切り < 先頭セルの列 + 幅)は引かない。
 */
function separatorRules(
  rows: readonly PrintRow[],
  page: readonly RowPlacement[],
  layout: TicketLayout,
): readonly LineCommand[] {
  const { columnLeft, columnWidth, columnCount, headingTop, headingBottom } = layout.sizing;
  const interiors = page.map((placement) => mergedInteriorSeparators(rows[placement.rowIndex]!));
  const commands: LineCommand[] = [];
  for (let i = 1; i < columnCount; i += 1) {
    const x = columnLeft + columnWidth * i;
    commands.push(line(x, headingTop, x, headingBottom, TANNIRYO_RULE_WIDTH.block));
    page.forEach((placement, n) => {
      if (interiors[n]!.has(i)) return;
      commands.push(
        line(x, placement.top, x, placement.top + placement.height, TANNIRYO_RULE_WIDTH.block),
      );
    });
  }
  return commands;
}

/**
 * 伝票の中の pageInTicket ページ目の罫線。表を描かないページ(計算式だけのページ)では空を返す。
 * 順序は現行の描画順: 行間の横線、左の縦線、材料列の区切り、列見出しの下の線、外枠。
 */
export function buildTanniryoRules(
  table: PrintTable,
  layout: TicketLayout,
  pageInTicket: number,
): readonly RuleCommand[] {
  if (pageInTicket < 0 || pageInTicket >= layout.tablePageCount) return [];
  const rows = flattenRows(table);
  const page = rowsOnPage(layout, pageInTicket);
  const { columnLeft, tableRight, headingTop, headingBottom } = layout.sizing;
  const bottom = layout.pageBottoms[pageInTicket]!;
  const left = TANNIRYO_INNER.left;

  return [
    ...horizontalRules(rows, page, tableRight),
    ...leftVerticalRules(columnLeft, headingTop, bottom),
    ...separatorRules(rows, page, layout),
    line(left, headingBottom, tableRight, headingBottom, TANNIRYO_RULE_WIDTH.frame),
    {
      kind: 'rect',
      x: left,
      y: headingTop,
      width: tableRight - left,
      height: bottom - headingTop,
      lineWidth: TANNIRYO_RULE_WIDTH.frame,
    },
  ];
}
