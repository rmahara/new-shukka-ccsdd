/**
 * 帳票のレイアウト定数(1 か所に集約)。長さは u(1/100 インチ)、文字の大きさは pt。
 * 値は design.md と research.md(現行の定数)のとおり。
 */

// ============================================================
// 単位量計量印字記録(A4 縦)
// ============================================================

export const TANNIRYO_PAGE = {
  widthU: 827,
  heightU: 1169,
  marginX: 40,
  marginY: 35,
} as const;

/** 余白を除いた内側の領域(u)。現行の naka と同じ。 */
export const TANNIRYO_INNER = {
  left: TANNIRYO_PAGE.marginX,
  top: TANNIRYO_PAGE.marginY,
  right: TANNIRYO_PAGE.widthU - TANNIRYO_PAGE.marginX,
  bottom: TANNIRYO_PAGE.heightU - TANNIRYO_PAGE.marginY,
} as const;

export const TANNIRYO_FONT = {
  title: 14,
  header: 9,
  body: 8,
  /** 本文の縮小の下限 */
  bodyMin: 5,
  formula: 7,
} as const;

export const TANNIRYO_SIZE = {
  titleHeight: 36,
  headerRowHeight: 16,
  headerRowCount: 4,
  /** ヘッダと列見出しの隙間 */
  headerGap: 6,
  /** 列見出し(2 段) */
  headingHeight: 30,
  rowHeight: 13.5,
  /** 縦の縮小率の下限 */
  minVerticalScale: 0.8,
  materialWidth: 160,
  unitWidth: 34,
  batchWidth: 18,
  maxColumnWidth: 72,
  /** セルの左右の余白 */
  cellPadding: 3,
  formulaRowHeight: 11,
  formulaHeadingHeight: 14,
  /** 表と計算式の隙間 */
  formulaGap: 8,
  formulaColumns: 2,
  /** ヘッダの項目名の幅 */
  headerLabelWidth: 56,
} as const;

export const TANNIRYO_RULE_WIDTH = {
  /** 外枠と列見出しの下 */
  frame: 1.2,
  /** ブロックの区切り */
  block: 0.6,
  /** ブロック内の点線 */
  dotted: 0.4,
} as const;

/** 不合格の枠 */
export const FAILED_FRAME = {
  margin: 1.5,
  lineWidth: 1,
} as const;

export type HeaderItemKey =
  | 'shipDate'
  | 'contractor'
  | 'mixNo'
  | 'shipNo'
  | 'site'
  | 'nominal'
  | 'ticketNo'
  | 'vehicle'
  | 'quantity'
  | 'volumeIncrease'
  | 'departureTime'
  | 'batchTimes';

export interface HeaderItem {
  readonly key: HeaderItemKey;
  /** 項目名(現行の空白を含む表記) */
  readonly label: string;
  readonly row: number;
  /** 内側の幅に対する左端・右端の割合 */
  readonly left: number;
  readonly right: number;
}

export const HEADER_ITEMS: readonly HeaderItem[] = [
  { key: 'shipDate', label: '出荷日付', row: 0, left: 0, right: 0.25 },
  { key: 'contractor', label: '施工者名', row: 0, left: 0.25, right: 0.75 },
  { key: 'mixNo', label: '配合番号', row: 0, left: 0.75, right: 1 },
  { key: 'shipNo', label: '出荷No', row: 1, left: 0, right: 0.25 },
  { key: 'site', label: '現 場 名', row: 1, left: 0.25, right: 0.75 },
  { key: 'nominal', label: '呼 び 方', row: 1, left: 0.75, right: 1 },
  { key: 'ticketNo', label: '伝票No', row: 2, left: 0, right: 0.25 },
  { key: 'vehicle', label: '車    番', row: 2, left: 0.25, right: 0.5 },
  { key: 'quantity', label: '製 造 量', row: 2, left: 0.5, right: 0.75 },
  { key: 'volumeIncrease', label: '容積割増', row: 2, left: 0.75, right: 1 },
  { key: 'departureTime', label: '発 時 刻', row: 3, left: 0.25, right: 0.5 },
  { key: 'batchTimes', label: '時    刻', row: 3, left: 0.5, right: 1 },
];

// ============================================================
// 納入書(A5 横)
// ============================================================

export const NONYUSHO_PAGE = {
  widthU: 827,
  heightU: 583,
  marginX: 35,
  marginY: 30,
} as const;

export const NONYUSHO_FONT = {
  title: 14,
  addressee: 12,
  label: 8,
  subHeading: 7,
  value: 9,
  /** 値の縮小の下限 */
  min: 5,
} as const;

export const NONYUSHO_HEIGHT = {
  title: 36,
  /** 右上の枠の 1 行 */
  topRow: 22,
  row: 28,
  /** 呼び方・配合表の見出し */
  heading: 22,
  remarks: 40,
  stampHeading: 18,
  stampBox: 50,
  afterTitle: 4,
  beforeTable: 8,
  beforeStamp: 10,
} as const;

export const NONYUSHO_WIDTH = {
  /** 表の左端の項目名 */
  label: 120,
  topLabel: 90,
  topValue: 170,
  /** 宛先と右上の枠の隙間 */
  addresseeGap: 20,
  /** 運搬車番号・納入容積の値 */
  value: 150,
  /** 納入時刻・累計の項目名 */
  timeLabel: 90,
  /** 「発」「着」 */
  departureArrival: 30,
  departureValue: 90,
  stamp: 110,
} as const;

/** 呼び方 5 列の幅の比 */
export const NOMINAL_RATIOS: readonly number[] = [150, 100, 100, 137, 150];

export const NONYUSHO_RULE_WIDTH = {
  thick: 1.6,
  frame: 0.7,
} as const;
