import type { PrintColumn, PrintHeader } from '@/domain/tanniryo/types';
import { fitText, type Align, type TextCommand } from './draw';
import {
  HEADER_ITEMS,
  TANNIRYO_FONT,
  TANNIRYO_INNER,
  TANNIRYO_SIZE,
  type HeaderItemKey,
} from './layout-constants';
import type { TicketSizing } from './tanniryo-layout';

/**
 * 単位量計量印字記録のページ描画(現行 TanniryoPrint の DrawTitle / DrawHeader / DrawRetsuMidashi)。
 * このファイルの部分: タイトル・右上の通し番号と会社名・ヘッダ・列見出し(2.4)。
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
