import type { Align, DrawCommand, PageDrawing } from './draw';
import {
  NOMINAL_RATIOS,
  NONYUSHO_FONT,
  NONYUSHO_HEIGHT,
  NONYUSHO_PAGE,
  NONYUSHO_RULE_WIDTH,
  NONYUSHO_WIDTH,
} from './layout-constants';
import type { NonyushoData } from './nonyusho-types';
import { makeText } from './tanniryo-pages';

/**
 * 納入書(A5 横 1 ページ)の配置と描画命令(現行 NonyushoLayout.Keisan / NonyushoPrint.DrawPage)。
 * 長さは u(1/100 インチ)、文字の大きさは pt。命令の順は現行の描く順
 * (枠と文字をセルごとに、そのあと表の外枠・右上枠・宛先の下線)。
 */

export interface NonyushoLayoutInput {
  readonly data: NonyushoData;
}

export const NONYUSHO_TITLE = 'レディーミクストコンクリート納入書';
/** 枠の中の文字の左右の余白(現行の SERU_YOHAKU) */
const CELL_PADDING = 3;
const UNIT_SUFFIX = ' m³';

const NOMINAL_HEADINGS = {
  symbol: 'コンクリートの種類による記号',
  strength: '呼び強度',
  slump: 'スランプ(cm)',
  maxAggregate: '粗骨材の最大寸法(mm)',
  cementSymbol: 'セメントの種類による記号',
} as const;
const MIX_LABEL = '配合表(kg/m³)';
const STAMP_LABELS = { receiver: '荷受職員認印', shipper: '出荷係' } as const;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

type FontKey = 'title' | 'addressee' | 'label' | 'subHeading' | 'value';

interface CellSpec {
  readonly box: Box;
  readonly text: string;
  readonly font: FontKey;
  readonly align: Align;
  readonly framed: boolean;
}

const INNER: Box = {
  left: NONYUSHO_PAGE.marginX,
  top: NONYUSHO_PAGE.marginY,
  right: NONYUSHO_PAGE.widthU - NONYUSHO_PAGE.marginX,
  bottom: NONYUSHO_PAGE.heightU - NONYUSHO_PAGE.marginY,
};

function boxOf(left: number, top: number, width: number, height: number): Box {
  return { left, top, right: left + width, bottom: top + height };
}

function cellCommands(spec: CellSpec): readonly DrawCommand[] {
  const { box } = spec;
  const commands: DrawCommand[] = [];
  if (spec.framed) {
    commands.push({
      kind: 'rect',
      x: box.left,
      y: box.top,
      width: box.right - box.left,
      height: box.bottom - box.top,
      lineWidth: NONYUSHO_RULE_WIDTH.frame,
    });
  }
  const text = makeText(
    spec.text,
    {
      x: box.left + CELL_PADDING,
      y: box.top,
      width: box.right - box.left - CELL_PADDING * 2,
      height: box.bottom - box.top,
    },
    spec.align,
    NONYUSHO_FONT[spec.font],
    NONYUSHO_FONT.min,
  );
  return text === null ? commands : [...commands, text];
}

const label = (box: Box, text: string, align: Align = 'left'): CellSpec => ({
  box,
  text,
  font: 'label',
  align,
  framed: true,
});
const value = (box: Box, text: string, align: Align): CellSpec => ({
  box,
  text,
  font: 'value',
  align,
  framed: true,
});
const subHeading = (box: Box, text: string): CellSpec => ({
  box,
  text,
  font: 'subHeading',
  align: 'center',
  framed: true,
});

/** 項目名の枠と、右端までの値の枠(左寄せ)。 */
function labelAndValue(top: number, labelText: string, valueText: string): readonly CellSpec[] {
  const labelRight = INNER.left + NONYUSHO_WIDTH.label;
  return [
    label(
      { left: INNER.left, top, right: labelRight, bottom: top + NONYUSHO_HEIGHT.row },
      labelText,
    ),
    value(
      { left: labelRight, top, right: INNER.right, bottom: top + NONYUSHO_HEIGHT.row },
      valueText,
      'left',
    ),
  ];
}

/** 現行 TsukeruTanni: 空欄は空欄のまま、空でなければ ` m³` を付ける。 */
function withUnit(text: string): string {
  return text === '' ? '' : text + UNIT_SUFFIX;
}

function transportRow(top: number, data: NonyushoData): readonly CellSpec[] {
  const bottom = top + NONYUSHO_HEIGHT.row;
  const w = NONYUSHO_WIDTH;
  const x1 = INNER.left + w.label;
  const x2 = x1 + w.value;
  const x3 = x2 + w.timeLabel;
  const x4 = x3 + w.departureArrival;
  const x5 = x4 + w.departureValue;
  const x6 = x5 + w.departureArrival;
  const col = (left: number, right: number): Box => ({ left, top, right, bottom });
  return [
    label(col(INNER.left, x1), '運搬車番号'),
    value(col(x1, x2), data.vehicleNo, 'left'),
    label(col(x2, x3), '納入時刻'),
    label(col(x3, x4), '発', 'center'),
    value(col(x4, x5), data.departureTime, 'center'),
    label(col(x5, x6), '着', 'center'),
    value(col(x6, INNER.right), data.arrivalTime, 'center'),
  ];
}

function volumeRow(top: number, data: NonyushoData): readonly CellSpec[] {
  const bottom = top + NONYUSHO_HEIGHT.row;
  const w = NONYUSHO_WIDTH;
  const x1 = INNER.left + w.label;
  const x2 = x1 + w.value;
  const x3 = x2 + w.timeLabel;
  return [
    label({ left: INNER.left, top, right: x1, bottom }, '納入容積'),
    // 納入容積はデータの時点で ` m³` 付き。累計だけレイアウトで付ける
    value({ left: x1, top, right: x2, bottom }, data.volume, 'left'),
    label({ left: x2, top, right: x3, bottom }, '累計'),
    value({ left: x3, top, right: INNER.right, bottom }, withUnit(data.cumulative), 'left'),
  ];
}

/** 呼び方: 左に項目名(2 段を貫く)、右に 5 列(幅は比で按分、最後は右端まで)。 */
function nominalRows(top: number, data: NonyushoData): readonly CellSpec[] {
  const height = NONYUSHO_HEIGHT.heading + NONYUSHO_HEIGHT.row;
  const labelRight = INNER.left + NONYUSHO_WIDTH.label;
  const columns = [
    { heading: NOMINAL_HEADINGS.symbol, text: data.nominal.symbol },
    { heading: NOMINAL_HEADINGS.strength, text: data.nominal.strength },
    { heading: NOMINAL_HEADINGS.slump, text: data.nominal.slump },
    { heading: NOMINAL_HEADINGS.maxAggregate, text: data.nominal.maxAggregate },
    { heading: NOMINAL_HEADINGS.cementSymbol, text: data.nominal.cementSymbol },
  ];
  const total = NOMINAL_RATIOS.reduce((sum, ratio) => sum + ratio, 0);
  const width = INNER.right - labelRight;
  const specs: CellSpec[] = [
    label({ left: INNER.left, top, right: labelRight, bottom: top + height }, '呼び方'),
  ];
  let x = labelRight;
  columns.forEach((column, i) => {
    const ratio = NOMINAL_RATIOS[i] as number;
    const right = i === columns.length - 1 ? INNER.right : x + (width * ratio) / total;
    specs.push(...headingAndValue(x, right, top, column.heading, column.text, 'center'));
    x = right;
  });
  return specs;
}

function headingAndValue(
  left: number,
  right: number,
  top: number,
  heading: string,
  valueText: string,
  valueAlign: Align,
): readonly CellSpec[] {
  const mid = top + NONYUSHO_HEIGHT.heading;
  const bottom = mid + NONYUSHO_HEIGHT.row;
  return [
    subHeading({ left, top, right, bottom: mid }, heading),
    value({ left, top: mid, right, bottom }, valueText, valueAlign),
  ];
}

/** 配合表: 左に項目名、右に列数で等分(最後は右端まで)。値は右寄せ。 */
function mixRows(top: number, data: NonyushoData): readonly CellSpec[] {
  const height = NONYUSHO_HEIGHT.heading + NONYUSHO_HEIGHT.row;
  const labelRight = INNER.left + NONYUSHO_WIDTH.label;
  const count = data.mixColumns.length;
  const width = (INNER.right - labelRight) / Math.max(1, count);
  const specs: CellSpec[] = [
    label({ left: INNER.left, top, right: labelRight, bottom: top + height }, MIX_LABEL),
  ];
  data.mixColumns.forEach((column, i) => {
    const left = labelRight + width * i;
    const right = i === count - 1 ? INNER.right : labelRight + width * (i + 1);
    specs.push(...headingAndValue(left, right, top, column.heading, column.value, 'right'));
  });
  return specs;
}

/** 比の 4 組: 幅は全体を 4 等分(最後は右端まで)、各組は項目名 120 と右寄せの値。 */
function ratioRow(top: number, data: NonyushoData): readonly CellSpec[] {
  const items = [
    { label: '水セメント比(%)', text: data.waterCementRatio },
    { label: '水結合材比(%)', text: data.waterBinderRatio },
    { label: '細骨材率(%)', text: data.fineAggregateRatio },
    { label: 'スラッジ固形分率(%)', text: data.sludgeRatio },
  ];
  const width = (INNER.right - INNER.left) / items.length;
  const bottom = top + NONYUSHO_HEIGHT.row;
  return items.flatMap((item, i) => {
    const left = INNER.left + width * i;
    const right = i === items.length - 1 ? INNER.right : INNER.left + width * (i + 1);
    const labelRight = left + NONYUSHO_WIDTH.label;
    return [
      label({ left, top, right: labelRight, bottom }, item.label),
      value({ left: labelRight, top, right, bottom }, item.text, 'right'),
    ];
  });
}

/** 備考: 項目名、空の枠 1 つ、その上に行数で等分した文字(枠なし、左寄せ)。 */
function remarksRow(top: number, data: NonyushoData): readonly CellSpec[] {
  const labelRight = INNER.left + NONYUSHO_WIDTH.label;
  const bottom = top + NONYUSHO_HEIGHT.remarks;
  const lineHeight = NONYUSHO_HEIGHT.remarks / Math.max(1, data.remarks.length);
  return [
    label({ left: INNER.left, top, right: labelRight, bottom }, '備考'),
    value({ left: labelRight, top, right: INNER.right, bottom }, '', 'left'),
    ...data.remarks.map((text, i): CellSpec => ({
      box: {
        left: labelRight,
        top: top + lineHeight * i,
        right: INNER.right,
        bottom: top + lineHeight * (i + 1),
      },
      text,
      font: 'value',
      align: 'left',
      framed: false,
    })),
  ];
}

function stampCells(left: number, top: number, heading: string): readonly CellSpec[] {
  const right = left + NONYUSHO_WIDTH.stamp;
  const mid = top + NONYUSHO_HEIGHT.stampHeading;
  return [
    label({ left, top, right, bottom: mid }, heading, 'center'),
    value({ left, top: mid, right, bottom: mid + NONYUSHO_HEIGHT.stampBox }, '', 'center'),
  ];
}

const rectOf = (box: Box, lineWidth: number): DrawCommand => ({
  kind: 'rect',
  x: box.left,
  y: box.top,
  width: box.right - box.left,
  height: box.bottom - box.top,
  lineWidth,
});

interface HeaderPart {
  readonly specs: readonly CellSpec[];
  readonly topBox: Box;
  readonly addresseeBox: Box;
}

/** タイトル、右上の 2 行枠(No.・納入年月日)、宛先。 */
function headerPart(data: NonyushoData): HeaderPart {
  const h = NONYUSHO_HEIGHT;
  const w = NONYUSHO_WIDTH;
  const titleBox = boxOf(INNER.left, INNER.top, INNER.right - INNER.left, h.title);
  const topBox = boxOf(
    INNER.right - w.topLabel - w.topValue,
    titleBox.bottom + h.afterTitle,
    w.topLabel + w.topValue,
    h.topRow * 2,
  );
  const addresseeBox: Box = {
    left: INNER.left,
    top: topBox.top,
    right: topBox.left - w.addresseeGap,
    bottom: topBox.bottom,
  };
  const topRows = [
    ['No.', data.no],
    ['納入年月日', data.deliveryDate],
  ] as const;
  const topSpecs = topRows.flatMap(([labelText, valueText], i): readonly CellSpec[] => {
    const top = topBox.top + h.topRow * i;
    const mid = topBox.left + w.topLabel;
    const bottom = top + h.topRow;
    return [
      label({ left: topBox.left, top, right: mid, bottom }, labelText),
      value({ left: mid, top, right: topBox.right, bottom }, valueText, 'left'),
    ];
  });
  const specs: readonly CellSpec[] = [
    { box: titleBox, text: NONYUSHO_TITLE, font: 'title', align: 'center', framed: false },
    ...topSpecs,
    { box: addresseeBox, text: data.addressee, font: 'addressee', align: 'left', framed: false },
  ];
  return { specs, topBox, addresseeBox };
}

interface TablePart {
  readonly specs: readonly CellSpec[];
  readonly tableBox: Box;
}

/** 表の 8 行と、その下の認印の枠。 */
function tablePart(data: NonyushoData, tableTop: number): TablePart {
  const rowTops = tableTopsFrom(tableTop);
  const tableBox: Box = {
    left: INNER.left,
    top: tableTop,
    right: INNER.right,
    bottom: rowTops.end,
  };
  const stampTop = rowTops.end + NONYUSHO_HEIGHT.beforeStamp;
  const stampWidth = NONYUSHO_WIDTH.stamp;
  const specs: readonly CellSpec[] = [
    ...labelAndValue(rowTops.maker, '製造会社名・工場名', data.makerName),
    ...labelAndValue(rowTops.place, '納入場所', data.place),
    ...transportRow(rowTops.transport, data),
    ...volumeRow(rowTops.volume, data),
    ...nominalRows(rowTops.nominal, data),
    ...mixRows(rowTops.mix, data),
    ...ratioRow(rowTops.ratio, data),
    ...remarksRow(rowTops.remarks, data),
    ...stampCells(INNER.right - stampWidth * 2, stampTop, STAMP_LABELS.receiver),
    ...stampCells(INNER.right - stampWidth, stampTop, STAMP_LABELS.shipper),
  ];
  return { specs, tableBox };
}

/** 納入書 1 ページ分(A5 横)の描画命令。 */
export function layoutNonyusho(input: NonyushoLayoutInput): PageDrawing {
  const header = headerPart(input.data);
  const table = tablePart(input.data, header.topBox.bottom + NONYUSHO_HEIGHT.beforeTable);
  const { addresseeBox } = header;
  return {
    widthU: NONYUSHO_PAGE.widthU,
    heightU: NONYUSHO_PAGE.heightU,
    commands: [
      ...[...header.specs, ...table.specs].flatMap(cellCommands),
      rectOf(table.tableBox, NONYUSHO_RULE_WIDTH.thick),
      rectOf(header.topBox, NONYUSHO_RULE_WIDTH.thick),
      {
        kind: 'line',
        x1: addresseeBox.left,
        y1: addresseeBox.bottom,
        x2: addresseeBox.right,
        y2: addresseeBox.bottom,
        lineWidth: NONYUSHO_RULE_WIDTH.frame,
        dashed: false,
      },
    ],
  };
}

interface RowTops {
  readonly maker: number;
  readonly place: number;
  readonly transport: number;
  readonly volume: number;
  readonly nominal: number;
  readonly mix: number;
  readonly ratio: number;
  readonly remarks: number;
  readonly end: number;
}

/** 表の各行の上端。上から 28、28、28、28、50、50、28、40(現行の積み上げ)。 */
function tableTopsFrom(tableTop: number): RowTops {
  const row = NONYUSHO_HEIGHT.row;
  const twoTier = NONYUSHO_HEIGHT.heading + row;
  const maker = tableTop;
  const place = maker + row;
  const transport = place + row;
  const volume = transport + row;
  const nominal = volume + row;
  const mix = nominal + twoTier;
  const ratio = mix + twoTier;
  const remarks = ratio + row;
  return {
    maker,
    place,
    transport,
    volume,
    nominal,
    mix,
    ratio,
    remarks,
    end: remarks + NONYUSHO_HEIGHT.remarks,
  };
}
