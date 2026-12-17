import type { PrintTable } from '@/domain/tanniryo/types';
import type { DrawCommand, PageDrawing, TextCommand } from './draw';
import { TANNIRYO_FONT, TANNIRYO_INNER, TANNIRYO_PAGE, TANNIRYO_SIZE } from './layout-constants';
import { layoutTicket, type FormulaPlacement, type TicketLayout } from './tanniryo-layout';
import {
  drawColumnHeadings,
  drawHeader,
  drawTableRows,
  drawTitleBand,
  makeText,
} from './tanniryo-pages';
import { buildTanniryoRules } from './tanniryo-rules';

/**
 * 単位量計量印字記録の計算式(現行 DrawShiki)と、伝票ごとのページの組み立て(現行 Document_PrintPage / DrawPage)。
 * 長さは u(1/100 インチ)、文字の大きさは pt。
 */

export const FORMULA_HEADING = '計算式';
/** 計算式の行の縮小の下限(現行は DrawMoji の既定 = 本文の下限) */
const FORMULA_MIN_FONT = TANNIRYO_FONT.bodyMin;
const CELL_PADDING = TANNIRYO_SIZE.cellPadding;

export interface FormulaLineInput {
  readonly symbol: string;
  readonly text: string;
}

export interface TanniryoDocumentInput {
  /** 載せる伝票だけ(呼び出し側で選別済み) */
  readonly tables: readonly PrintTable[];
  readonly companyName: string;
  readonly formulaLines: readonly FormulaLineInput[];
}

function compact(commands: readonly (TextCommand | null)[]): readonly TextCommand[] {
  return commands.filter((command): command is TextCommand => command !== null);
}

/**
 * 計算式の見出しと説明。枠の最上部に見出し(高さ 14)、その下に 2 列(前半が左、後半が右。
 * 行数 = ceil(件数 / 2) なので、奇数なら左が 1 行多い)。1 行の高さ 11、左寄せ、7pt。
 * 各行は「記号 説明」の 1 つの文字列。
 */
export function drawFormula(
  lines: readonly FormulaLineInput[],
  placement: FormulaPlacement,
): readonly TextCommand[] {
  if (lines.length === 0) return [];
  const left = TANNIRYO_INNER.left;
  const width = TANNIRYO_INNER.right - TANNIRYO_INNER.left;
  const columns = TANNIRYO_SIZE.formulaColumns;
  const rowsPerColumn = Math.ceil(lines.length / columns);
  const columnWidth = width / columns;
  const headingHeight = TANNIRYO_SIZE.formulaHeadingHeight;
  const rowHeight = TANNIRYO_SIZE.formulaRowHeight;

  const heading = makeText(
    FORMULA_HEADING,
    { x: left, y: placement.top, width, height: headingHeight },
    'left',
    TANNIRYO_FONT.formula,
    FORMULA_MIN_FONT,
  );
  const body = lines.map((line, i) =>
    makeText(
      `${line.symbol} ${line.text}`,
      {
        x: left + columnWidth * Math.floor(i / rowsPerColumn) + CELL_PADDING,
        y: placement.top + headingHeight + rowHeight * (i % rowsPerColumn),
        width: columnWidth - CELL_PADDING * 2,
        height: rowHeight,
      },
      'left',
      TANNIRYO_FONT.formula,
      FORMULA_MIN_FONT,
    ),
  );
  return compact([heading, ...body]);
}

interface TicketPageContext {
  readonly table: PrintTable;
  readonly layout: TicketLayout;
  readonly companyName: string;
  readonly formulaLines: readonly FormulaLineInput[];
}

/** 1 ページぶんの命令。計算式だけのページ(表ページ数以降)には列見出し・行・罫線を描かない。 */
function drawTicketPage(
  context: TicketPageContext,
  pageNo: number,
  pageInTicket: number,
): PageDrawing {
  const { table, layout, companyName, formulaLines } = context;
  const commands: DrawCommand[] = [
    ...drawTitleBand(pageNo, pageInTicket, companyName),
    ...drawHeader(table.header),
  ];
  if (pageInTicket < layout.tablePageCount) {
    commands.push(
      ...drawColumnHeadings(table.columns, layout.sizing),
      ...drawTableRows(table, layout, pageInTicket),
      ...buildTanniryoRules(table, layout, pageInTicket),
    );
  }
  if (layout.formula !== null && layout.formula.pageInTicket === pageInTicket) {
    commands.push(...drawFormula(formulaLines, layout.formula));
  }
  return { widthU: TANNIRYO_PAGE.widthU, heightU: TANNIRYO_PAGE.heightU, commands };
}

/**
 * 伝票ごとに新しいページから始め、P. n を全伝票を通して 1 から振る。
 * pages.length = 各伝票の pageCount の合計。伝票が 0 件なら空配列。
 */
export function layoutTanniryoDocument(input: TanniryoDocumentInput): readonly PageDrawing[] {
  const { tables, companyName, formulaLines } = input;
  const pages: PageDrawing[] = [];
  for (const table of tables) {
    const layout = layoutTicket(table, formulaLines.length);
    const context: TicketPageContext = { table, layout, companyName, formulaLines };
    for (let pageInTicket = 0; pageInTicket < layout.pageCount; pageInTicket += 1) {
      pages.push(drawTicketPage(context, pages.length + 1, pageInTicket));
    }
  }
  return pages;
}
