import type {
  PrintCell,
  PrintColumn,
  PrintHeader,
  PrintRow,
  PrintRowId,
  PrintTable,
} from '@/domain/tanniryo/types';
import { estimateWidth, fitText, type Align, type RectCommand, type TextCommand } from './draw';
import {
  FAILED_FRAME,
  HEADER_ITEMS,
  TANNIRYO_FONT,
  TANNIRYO_INNER,
  TANNIRYO_SIZE,
  type HeaderItemKey,
} from './layout-constants';
import {
  flattenRows,
  type RowPlacement,
  type TicketLayout,
  type TicketSizing,
} from './tanniryo-layout';

/**
 * 単位量計量印字記録のページ描画(現行 TanniryoPrint の DrawTitle / DrawHeader / DrawRetsuMidashi)。
 * このファイルの部分: タイトル・右上の通し番号と会社名・ヘッダ・列見出し(2.4)、表の行(2.5)。
 * 長さは u(1/100 インチ)、文字の大きさは pt。罫線は tanniryo-rules が担当する。
 */

export const TITLE = '単位量計量印字記録';
export const TITLE_CONTINUED_SUFFIX = '（つづき）';

/** ヘッダの値を枠の右端から離す余白(現行の SERU_YOHAKU) */
const CELL_PADDING = TANNIRYO_SIZE.cellPadding;
/** 本文・ヘッダ・タイトルの縮小の下限(現行の HONBUN_FONT_SIZE_MIN) */
const TEXT_MIN_FONT = TANNIRYO_FONT.bodyMin;
/** 縮小の下限なし */
const NO_MIN_FONT = 0;
/** 計量時刻の区切り(全角空白 2 つ。要件 4.6) */
const BATCH_TIME_SEPARATOR = '　　';
const HEADING_ROW_COUNT = 2;

const INNER_WIDTH = TANNIRYO_INNER.right - TANNIRYO_INNER.left;

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 枠の中に 1 行で文字を置く命令。空文字・幅 0 以下の枠には作らない(null)。 */
export function makeText(
  text: string,
  rect: Rect,
  align: Align,
  fontSize: number,
  minFontSize: number,
  bold = false,
): TextCommand | null {
  if (text === '' || rect.width <= 0) return null;
  const fitted = fitText(text, fontSize, rect.width, minFontSize);
  return { kind: 'text', text, ...rect, align, fontSize: fitted.fontSize, bold };
}

function compact(commands: readonly (TextCommand | null)[]): readonly TextCommand[] {
  return commands.filter((command): command is TextCommand => command !== null);
}

/** 伝票の 2 ページ目以降(pageInTicket >= 1)は「(つづき)」を添える。 */
export function titleFor(pageInTicket: number): string {
  return pageInTicket >= 1 ? TITLE + TITLE_CONTINUED_SUFFIX : TITLE;
}

/**
 * タイトル(帯の中央)、右上の `P. n`(帯の上半分)と会社名(帯の下半分)。いずれも右寄せは帯の右端まで。
 * pageNo は全伝票を通した通し番号(1 始まり)。会社名が空なら描かない。
 */
export function drawTitleBand(
  pageNo: number,
  pageInTicket: number,
  companyName: string,
): readonly TextCommand[] {
  const band: Rect = {
    x: TANNIRYO_INNER.left,
    y: TANNIRYO_INNER.top,
    width: INNER_WIDTH,
    height: TANNIRYO_SIZE.titleHeight,
  };
  const half = band.height / 2;
  const pageRect: Rect = { ...band, height: half };
  const companyRect: Rect = { ...band, y: band.y + half, height: half };
  return compact([
    makeText(titleFor(pageInTicket), band, 'center', TANNIRYO_FONT.title, TEXT_MIN_FONT),
    makeText(`P. ${pageNo}`, pageRect, 'right', TANNIRYO_FONT.header, TEXT_MIN_FONT),
    makeText(companyName, companyRect, 'right', TANNIRYO_FONT.header, TEXT_MIN_FONT),
  ]);
}

/** ヘッダの項目キーごとの値(PrintHeader の項目の対応)。計量時刻は全角空白 2 つで連結。 */
const HEADER_VALUES: Readonly<Record<HeaderItemKey, (header: PrintHeader) => string>> = {
  shipDate: (h) => h.shipDate,
  contractor: (h) => h.contractorName,
  mixNo: (h) => h.mixNo,
  shipNo: (h) => h.shipNoBranch,
  site: (h) => h.siteName,
  nominal: (h) => h.callName,
  ticketNo: (h) => h.ticketNo,
  vehicle: (h) => h.vehicleNo,
  quantity: (h) => h.producedQuantity,
  volumeIncrease: (h) => h.volumeFactor,
  departureTime: (h) => h.departureTime,
  batchTimes: (h) => h.batchTimes.map((b) => b.weighTime).join(BATCH_TIME_SEPARATOR),
};

/** ヘッダ 4 行。項目名(幅 56 の左寄せ)と値(項目名の右から項目の右端 − 3 まで、左寄せ)。 */
export function drawHeader(header: PrintHeader): readonly TextCommand[] {
  const headerTop = TANNIRYO_INNER.top + TANNIRYO_SIZE.titleHeight;
  return HEADER_ITEMS.flatMap((item) => {
    const left = TANNIRYO_INNER.left + INNER_WIDTH * item.left;
    const right = TANNIRYO_INNER.left + INNER_WIDTH * item.right;
    const y = headerTop + TANNIRYO_SIZE.headerRowHeight * item.row;
    const height = TANNIRYO_SIZE.headerRowHeight;
    const labelRect: Rect = { x: left, y, width: TANNIRYO_SIZE.headerLabelWidth, height };
    const valueX = left + TANNIRYO_SIZE.headerLabelWidth;
    const valueRect: Rect = { x: valueX, y, width: right - CELL_PADDING - valueX, height };
    return compact([
      makeText(item.label, labelRect, 'left', TANNIRYO_FONT.header, TEXT_MIN_FONT),
      makeText(
        HEADER_VALUES[item.key](header),
        valueRect,
        'left',
        TANNIRYO_FONT.header,
        TEXT_MIN_FONT,
      ),
    ]);
  });
}

/** 左の 3 欄の見出し(材料・単位・バッチ)。見出し帯の縦中央・中央寄せ。 */
function drawFixedHeadings(sizing: TicketSizing): readonly TextCommand[] {
  const { headingTop, headingBottom, columnLeft } = sizing;
  const height = headingBottom - headingTop;
  const materialRight = TANNIRYO_INNER.left + TANNIRYO_SIZE.materialWidth;
  const unitRight = materialRight + TANNIRYO_SIZE.unitWidth;
  const size = sizing.bodyFontSize;
  const rectOf = (left: number, right: number): Rect => ({
    x: left,
    y: headingTop,
    width: right - left,
    height,
  });
  return compact([
    makeText('材料', rectOf(TANNIRYO_INNER.left, materialRight), 'center', size, TEXT_MIN_FONT),
    makeText('単位', rectOf(materialRight, unitRight), 'center', size, NO_MIN_FONT),
    makeText('ﾊﾞｯﾁ', rectOf(unitRight, columnLeft), 'center', size, NO_MIN_FONT),
  ]);
}

/** 材料列の 2 段の見出し(上段=材料名、下段=ビン記号)。枠(列幅 − 余白)に収まるよう縮める。 */
function drawMaterialHeadings(
  columns: readonly PrintColumn[],
  sizing: TicketSizing,
): readonly TextCommand[] {
  const stepHeight = (sizing.headingBottom - sizing.headingTop) / HEADING_ROW_COUNT;
  return columns.flatMap((column, i) => {
    const x = sizing.columnLeft + sizing.columnWidth * i + CELL_PADDING;
    const width = sizing.columnWidth - CELL_PADDING * 2;
    const rectAt = (step: number): Rect => ({
      x,
      y: sizing.headingTop + stepHeight * step,
      width,
      height: stepHeight,
    });
    return compact([
      makeText(column.heading, rectAt(0), 'center', sizing.headingFontSize, NO_MIN_FONT),
      makeText(column.symbol, rectAt(1), 'center', sizing.headingFontSize, NO_MIN_FONT),
    ]);
  });
}

/** 列見出し(表を描くページにだけ呼ぶ)。列数 0 なら左の 3 欄だけ。 */
export function drawColumnHeadings(
  columns: readonly PrintColumn[],
  sizing: TicketSizing,
): readonly TextCommand[] {
  return [...drawFixedHeadings(sizing), ...drawMaterialHeadings(columns, sizing)];
}

// ============================================================
// 2.5 表の行(現行 DrawHyo / DrawAtai / DrawFugokakuWaku)
// ============================================================

/** 単位の欄の左右の余白は、値のセルの半分(現行の SERU_YOHAKU / 2) */
const FIXED_CELL_PADDING = CELL_PADDING / 2;
const POINTS_PER_INCH = 72;
const U_PER_INCH = 100;
/**
 * 文字の行の高さ ÷ 文字の大きさ。現行は Font.GetHeight(MS ゴシック系で 1.0 に近い)。
 * 同梱フォント(BIZ UDGothic)の行間は 1.0 em として見積もる。
 */
const LINE_HEIGHT_RATIO = 1;

export type RowCommand = TextCommand | RectCommand;

/**
 * 骨材の区分(細骨材 4・粗骨材 5)。出所は tanniryo-calc の print-rows.ts の AGGREGATE_KINDS
 * (上流は変更しないので、描画側に同じ定義を置く)。
 */
const AGGREGATE_KINDS: readonly number[] = [4, 5];
/** 骨材の列を区分ごとに結合する行(現行の IsKetsugo: TanniA・TanniB・Sa・HanteiKijun・Hantei)。 */
const MERGED_ROW_IDS: readonly PrintRowId[] = ['A', 'B', 'diff', 'kijun', 'verdict'];

/**
 * 値のセルを中央寄せにするか。結合する行の骨材の列は、区分に列が 1 つだけでも中央寄せ
 * (現行は MakeKetsugoHani が Su=1 の範囲も作り、DrawAtai が中央寄せにする)。
 */
function isCentered(row: PrintRow, column: PrintColumn | undefined): boolean {
  return (
    column !== undefined && MERGED_ROW_IDS.includes(row.id) && AGGREGATE_KINDS.includes(column.kind)
  );
}

/** 行の上端・高さと、左右(x・幅)から作る枠。 */
function cellRect(placement: RowPlacement, x: number, width: number): Rect {
  return { x, y: placement.top, width, height: placement.height };
}

/**
 * 材料の欄の大見出しを描く行か。ページ先頭の行、前の行と見出しが変わる行、ブロックの先頭の行。
 * previous は同じページの 1 つ前の行(ページ先頭なら undefined)。
 */
function showsMainHeading(
  rows: readonly PrintRow[],
  placement: RowPlacement,
  previous: RowPlacement | undefined,
): boolean {
  if (previous === undefined) return true;
  if (rows[previous.rowIndex]!.title !== rows[placement.rowIndex]!.title) return true;
  return previous.blockNo !== placement.blockNo;
}

/** 左の 3 欄(材料の大見出し・単位・バッチ)。 */
function drawFixedColumns(
  row: PrintRow,
  placement: RowPlacement,
  sizing: TicketSizing,
  showMainHeading: boolean,
): readonly (TextCommand | null)[] {
  const size = sizing.bodyFontSize;
  const unitLeft = TANNIRYO_INNER.left + TANNIRYO_SIZE.materialWidth;
  const batchLeft = unitLeft + TANNIRYO_SIZE.unitWidth;
  const material = cellRect(
    placement,
    TANNIRYO_INNER.left + CELL_PADDING,
    TANNIRYO_SIZE.materialWidth - CELL_PADDING * 2,
  );
  const unit = cellRect(
    placement,
    unitLeft + FIXED_CELL_PADDING,
    TANNIRYO_SIZE.unitWidth - CELL_PADDING,
  );
  const batch = cellRect(
    placement,
    batchLeft + FIXED_CELL_PADDING,
    TANNIRYO_SIZE.batchWidth - CELL_PADDING,
  );
  return [
    showMainHeading ? makeText(row.title, material, 'left', size, TEXT_MIN_FONT) : null,
    makeText(row.unit, unit, 'center', size, NO_MIN_FONT),
    makeText(row.batchNo === null ? '' : String(row.batchNo), batch, 'right', size, TEXT_MIN_FONT),
  ];
}

/** 不合格の文字を囲む枠。文字の幅(描いた大きさでの見積り)と行の高さ(本文の大きさ)から決める。 */
function failedFrame(text: TextCommand, sizing: TicketSizing): RectCommand {
  const margin = FAILED_FRAME.margin;
  const textWidth = estimateWidth(text.text, text.fontSize);
  const lineHeight = ((sizing.bodyFontSize * LINE_HEIGHT_RATIO) / POINTS_PER_INCH) * U_PER_INCH;
  const height = Math.min(text.height, lineHeight) + margin;
  const x =
    text.align === 'center'
      ? text.x + (text.width - textWidth) / 2 - margin
      : text.x + text.width - textWidth - margin;
  return {
    kind: 'rect',
    x,
    y: text.y + (text.height - height) / 2,
    width: textWidth + margin * 2,
    height,
    lineWidth: FAILED_FRAME.lineWidth,
  };
}

/** 値のセル 1 つ。結合セルの先頭は結合範囲の中央、通常は右寄せ。不合格は太字と枠。 */
function drawValueCell(
  cell: PrintCell,
  centered: boolean,
  index: number,
  placement: RowPlacement,
  sizing: TicketSizing,
): readonly RowCommand[] {
  if (cell.covered) return [];
  const span = Math.max(1, Math.min(cell.colSpan, sizing.columnCount - index));
  const rect = cellRect(
    placement,
    sizing.columnLeft + sizing.columnWidth * index + CELL_PADDING,
    sizing.columnWidth * span - CELL_PADDING * 2,
  );
  const align: Align = centered || cell.colSpan >= 2 ? 'center' : 'right';
  const text = makeText(cell.text, rect, align, sizing.bodyFontSize, TEXT_MIN_FONT, cell.failed);
  if (text === null) return [];
  return cell.failed ? [text, failedFrame(text, sizing)] : [text];
}

function drawRow(
  row: PrintRow,
  columns: readonly PrintColumn[],
  placement: RowPlacement,
  sizing: TicketSizing,
  showMainHeading: boolean,
): readonly RowCommand[] {
  const values = row.cells
    .slice(0, sizing.columnCount)
    .flatMap((cell, index) =>
      drawValueCell(cell, isCentered(row, columns[index]), index, placement, sizing),
    );
  return [...compact(drawFixedColumns(row, placement, sizing, showMainHeading)), ...values];
}

/**
 * 伝票の pageInTicket ページ目に置かれた行を描く(罫線は tanniryo-rules)。
 * 行の位置は layout.rows の top・height。該当する行がないページは空。
 */
export function drawTableRows(
  table: PrintTable,
  layout: TicketLayout,
  pageInTicket: number,
): readonly RowCommand[] {
  const rows = flattenRows(table);
  const onPage = layout.rows.filter((placement) => placement.pageInTicket === pageInTicket);
  return onPage.flatMap((placement, n) =>
    drawRow(
      rows[placement.rowIndex]!,
      table.columns,
      placement,
      layout.sizing,
      showsMainHeading(rows, placement, onPage[n - 1]),
    ),
  );
}
