import { describe, expect, it } from 'vitest';
import { Decimal, type DecimalText } from '@/domain/numeric/decimal';
import { buildPrintTable } from '@/domain/tanniryo/print-table';
import type {
  CalculatedOutcome,
  ColumnIndex,
  ColumnResult,
  PrintCell,
  PrintColumn,
  PrintRow,
  PrintRowId,
  PrintTable,
  TicketResult,
} from '@/domain/tanniryo/types';
import { computeSizing, layoutTicket, placeFormula, placeRows } from './tanniryo-layout';

// 期待値は現行 TanniryoLayout.MakeGyoIchi / MakeShiki の式から手計算した値(実装関数では作らない)。
// 内側の領域は (40, 35)〜(787, 1134)。列見出しの上端 141、下端 = 表の上端 = 171。
// 1 行 13.5 なら 1 ページに 71 行(171 + 71 × 13.5 = 1129.5)まで置ける。72 行目は 1129.5 + 13.5 = 1143 > 1134.01。
// 計算式の枠(22 行)の高さ = 14 + ceil(22 / 2) × 11 = 135。表の下端から 8 空けるので、
// 表の下端 + 143 <= 1134.01 のとき(下端 <= 991.01)表の下に入る。

const TOP = 171;
const BOTTOM = 1134;
const ROW = 13.5;
const FORMULA_COUNT = 22;

const EMPTY_HEADER = {
  shipDate: '',
  shipNoBranch: '',
  ticketNo: '',
  contractorName: '',
  siteName: '',
  callName: '',
  vehicleNo: '',
  producedQuantity: '',
  volumeFactor: '',
  mixNo: '',
  departureTime: '',
  batchTimes: [],
} as const;

function row(id: PrintRowId): PrintRow {
  const cell: PrintCell = { text: '1.0', colSpan: 1, covered: false, failed: false };
  return { id, title: '', unit: '', batchNo: null, cells: [cell] };
}

function column(): PrintColumn {
  return { index: 0 as ColumnIndex, kind: 1, heading: '', symbol: '' };
}

/** 行 id の並びから 1 列の表を作る(id が変わるたびに新しいブロック)。 */
function tableOfIds(ids: readonly PrintRowId[]): PrintTable {
  return {
    header: EMPTY_HEADER,
    columns: [column()],
    blocks: [{ kind: 'forward', rows: ids.map(row) }],
    warnings: [],
    verdict: 'none',
  };
}

function repeat(id: PrintRowId, n: number): readonly PrintRowId[] {
  return Array.from({ length: n }, () => id);
}

function pagesOf(rows: readonly { readonly pageInTicket: number }[]): readonly number[] {
  return rows.map((r) => r.pageInTicket);
}

function topsOf(rows: readonly { readonly top: number }[]): readonly number[] {
  return rows.map((r) => r.top);
}

describe('placeRows: 1 ページに収まる', () => {
  it('全行がページ 0 に連続して並び、表の下端は最後の行の下端', () => {
    // 3 ブロック(1・2・1 行)。y = 171、184.5、198、211.5。下端 = 225
    const placed = placeRows([0, 1, 1, 2], ROW, TOP, BOTTOM);
    expect(pagesOf(placed.rows)).toEqual([0, 0, 0, 0]);
    expect(topsOf(placed.rows)).toEqual([171, 184.5, 198, 211.5]);
    expect(placed.rows.map((r) => r.height)).toEqual([13.5, 13.5, 13.5, 13.5]);
    expect(placed.rows.map((r) => r.blockNo)).toEqual([0, 1, 1, 2]);
    expect(placed.rows.map((r) => r.rowIndex)).toEqual([0, 1, 2, 3]);
    expect(placed.pageBottoms).toEqual([225]);
  });

  it('行 0 件: 行なし、表ページ 1、下端は表の上端(現行の HyoBottom)', () => {
    const placed = placeRows([], ROW, TOP, BOTTOM);
    expect(placed.rows).toEqual([]);
    expect(placed.pageBottoms).toEqual([171]);
  });

  it('ちょうど 71 行は 1 ページ(下端 1129.5)、72 行目から次ページ', () => {
    const one = placeRows(
      Array.from({ length: 71 }, (_, i) => i),
      ROW,
      TOP,
      BOTTOM,
    );
    expect(one.pageBottoms).toEqual([1129.5]);
    const two = placeRows(
      Array.from({ length: 72 }, (_, i) => i),
      ROW,
      TOP,
      BOTTOM,
    );
    // 72 個の別ブロック。72 番目は y=1129.5 で 1143 > 1134.01 なので次ページの先頭 171
    expect(two.rows[71]).toMatchObject({ pageInTicket: 1, top: 171 });
    expect(two.pageBottoms).toEqual([1129.5, 184.5]);
  });
});

describe('placeRows: ブロック単位の改ページ', () => {
  it('入らないブロックは途中で切らずに次ページの先頭へ送る', () => {
    // ブロック 0 は 70 行(y 171〜1116)、ブロック 1 は 3 行。1116 + 3 × 13.5 = 1156.5 > 1134.01 → 次ページ
    const nos = [...Array.from({ length: 70 }, () => 0), 1, 1, 1];
    const placed = placeRows(nos, ROW, TOP, BOTTOM);
    expect(placed.rows.slice(70).map((r) => [r.pageInTicket, r.top])).toEqual([
      [1, 171],
      [1, 184.5],
      [1, 198],
    ]);
    expect(placed.rows[69]).toMatchObject({ pageInTicket: 0, top: 1102.5 });
    expect(placed.pageBottoms).toEqual([1116, 211.5]);
  });

  it('ブロックがちょうど残りに入る: 1116 + 1 行 = 1129.5 は送らない。許容誤差の内側も送らない', () => {
    const placed = placeRows([...Array.from({ length: 70 }, () => 0), 1], ROW, TOP, BOTTOM);
    expect(placed.rows[70]).toMatchObject({ pageInTicket: 0, top: 1116 });
    // rowHeight 20、top 100: ブロック 0 は 1 行(100〜120)、ブロック 1 は 2 行(120〜160)。
    // 下端 160 ちょうどなら入る
    const fit = placeRows([0, 1, 1], 20, 100, 160);
    expect(pagesOf(fit.rows)).toEqual([0, 0, 0]);
    // 下端 159.995: ブロック 1 の下端 160 は 159.995 + 0.01 = 160.005 以内(許容誤差)なので入る
    const tolerated = placeRows([0, 1, 1], 20, 100, 159.995);
    expect(pagesOf(tolerated.rows)).toEqual([0, 0, 0]);
    // 下端 159.98: 160 > 159.98 + 0.01 = 159.99 なので、ブロック 1 は次ページの先頭へ
    const over = placeRows([0, 1, 1], 20, 100, 159.98);
    expect(pagesOf(over.rows)).toEqual([0, 1, 1]);
    expect(topsOf(over.rows)).toEqual([100, 100, 120]);
    expect(over.pageBottoms).toEqual([120, 140]);
  });

  it('ページ先頭のブロックは、入らなくても送らない(空ページを作らない)', () => {
    // rowHeight 1000(ページに 1 行も入らない)。3 行 1 ブロック: 各行が別ページの先頭
    const placed = placeRows([0, 0, 0], 1000, TOP, BOTTOM);
    expect(pagesOf(placed.rows)).toEqual([0, 1, 2]);
    expect(topsOf(placed.rows)).toEqual([171, 171, 171]);
    expect(placed.pageBottoms).toEqual([1171, 1171, 1171]);
  });
});

describe('placeRows: 1 ページより大きいブロック', () => {
  it('先頭のブロックが 150 行: 71 行 + 71 行 + 8 行(途中で次ページへ。空ページなし)', () => {
    // 150 行: ページ 0 に 71 行(下端 1129.5)、ページ 1 に 71 行、ページ 2 に 8 行(171 + 8 × 13.5 = 279)
    const placed = placeRows(
      Array.from({ length: 150 }, () => 0),
      ROW,
      TOP,
      BOTTOM,
    );
    const counts = [0, 1, 2].map((p) => pagesOf(placed.rows).filter((x) => x === p).length);
    expect(counts).toEqual([71, 71, 8]);
    expect(placed.rows[71]).toMatchObject({ pageInTicket: 1, top: 171 });
    expect(placed.rows[142]).toMatchObject({ pageInTicket: 2, top: 171 });
    expect(placed.pageBottoms).toEqual([1129.5, 1129.5, 279]);
  });

  it('途中から始まる大きなブロック: まず次ページの先頭へ送り、そこから途中で切る', () => {
    // ブロック 0 は 5 行(下端 238.5)、ブロック 1 は 100 行(1350 > 残り)。ブロック 1 は先に次ページ先頭へ、
    // そこで 71 行、残り 29 行が次の次のページ(171 + 29 × 13.5 = 562.5)
    const nos = [...Array.from({ length: 5 }, () => 0), ...Array.from({ length: 100 }, () => 1)];
    const placed = placeRows(nos, ROW, TOP, BOTTOM);
    expect(placed.rows[4]).toMatchObject({ pageInTicket: 0, top: 225 });
    expect(placed.rows[5]).toMatchObject({ pageInTicket: 1, top: 171 });
    expect(placed.rows[75]).toMatchObject({ pageInTicket: 1, top: 1116 });
    expect(placed.rows[76]).toMatchObject({ pageInTicket: 2, top: 171 });
    expect(placed.pageBottoms).toEqual([238.5, 1129.5, 562.5]);
  });
});

describe('placeFormula: 計算式の置き場所', () => {
  // 高さ 135(22 行)。表の下端 + 8 + 135 <= 1134.01 のとき同じページ
  it('表の下端 991(下端 1134 ちょうど)は表の下に入る', () => {
    expect(placeFormula(FORMULA_COUNT, 991, 1, 141, BOTTOM)).toEqual({
      pageInTicket: 0,
      top: 999,
      height: 135,
    });
  });

  it('表の下端 991.005(1134.005 = 許容誤差 0.01 の内側)も入る', () => {
    expect(placeFormula(FORMULA_COUNT, 991.005, 1, 141, BOTTOM)?.pageInTicket).toBe(0);
  });

  it('表の下端 991.02(1134.02 = 許容誤差の外側)は次ページの列見出しの上端に置く', () => {
    expect(placeFormula(FORMULA_COUNT, 991.02, 1, 141, BOTTOM)).toEqual({
      pageInTicket: 1,
      top: 141,
      height: 135,
    });
  });

  it('表が 3 ページなら、最終表ページ(2)に入るかで決め、入らなければページ 3', () => {
    expect(placeFormula(FORMULA_COUNT, 500, 3, 141, BOTTOM)).toEqual({
      pageInTicket: 2,
      top: 508,
      height: 135,
    });
    expect(placeFormula(FORMULA_COUNT, 1100, 3, 141, BOTTOM)?.pageInTicket).toBe(3);
  });

  it('枠の高さは 14 + ceil(行数 / 2) × 11: 1 行は 25、21 行は 14 + 11 × 11 = 135、0 行は置かない', () => {
    expect(placeFormula(1, 300, 1, 141, BOTTOM)?.height).toBe(25);
    expect(placeFormula(21, 300, 1, 141, BOTTOM)?.height).toBe(135);
    expect(placeFormula(0, 300, 1, 141, BOTTOM)).toBeNull();
  });
});

describe('layoutTicket: 伝票の配置', () => {
  it('1 ページに収まる伝票: 全行ページ 0、y = 171 + i × 13.5、計算式は同じページの下', () => {
    // 3 行(別ブロック)。下端 171 + 40.5 = 211.5、計算式 top 219.5、高さ 135
    const layout = layoutTicket(tableOfIds(['c', 'd', 'e']), FORMULA_COUNT);
    expect(layout.pageCount).toBe(1);
    expect(layout.tablePageCount).toBe(1);
    expect(pagesOf(layout.rows)).toEqual([0, 0, 0]);
    expect(topsOf(layout.rows)).toEqual([171, 184.5, 198]);
    expect(layout.pageBottoms).toEqual([211.5]);
    expect(layout.rowHeight).toBe(13.5);
    expect(layout.formula).toEqual({ pageInTicket: 0, top: 219.5, height: 135 });
  });

  it('行 0 件: 表ページ 1、計算式は表の上端(171)の下 8 に置く', () => {
    const layout = layoutTicket(tableOfIds([]), FORMULA_COUNT);
    expect(layout.rows).toEqual([]);
    expect(layout.tablePageCount).toBe(1);
    expect(layout.pageBottoms).toEqual([171]);
    expect(layout.formula).toEqual({ pageInTicket: 0, top: 179, height: 135 });
    expect(layout.pageCount).toBe(1);
  });

  it('計算式 0 件(formulaCount = 0): formula は null、ページ数は表ページ数', () => {
    const layout = layoutTicket(tableOfIds(['c']), 0);
    expect(layout.formula).toBeNull();
    expect(layout.pageCount).toBe(1);
  });

  it('0.8 倍でも収まらない伝票: 境目のブロックが次ページ先頭へ。ブロックの途中では切れない', () => {
    // 100 行: c × 80、d × 10、e × 10。必要 1350 > 空き 963、963 / 1350 = 0.713 → 下限 0.8、行の高さ 10.8。
    // c の 80 行は 171 + 864 = 1035。d の 10 行は 1035 + 108 = 1143 > 1134.01 → d は次ページの先頭。
    // ページ 1: d 171〜279、e 279〜387。計算式 top 395(395 + 135 = 530 <= 1134)で同じページ
    const ids = [...repeat('c', 80), ...repeat('d', 10), ...repeat('e', 10)];
    const layout = layoutTicket(tableOfIds(ids), FORMULA_COUNT);
    expect(layout.rowHeight).toBeCloseTo(10.8, 10);
    expect(pagesOf(layout.rows.slice(0, 80))).toEqual(repeat('c', 80).map(() => 0));
    expect(pagesOf(layout.rows.slice(80))).toEqual(repeat('c', 20).map(() => 1));
    expect(layout.rows[79]!.top).toBeCloseTo(171 + 79 * 10.8, 8);
    expect(layout.rows[80]!.top).toBeCloseTo(171, 8);
    expect(layout.rows[99]!.top).toBeCloseTo(171 + 19 * 10.8, 8);
    expect(layout.tablePageCount).toBe(2);
    expect(layout.pageBottoms[0]).toBeCloseTo(1035, 8);
    expect(layout.pageBottoms[1]).toBeCloseTo(387, 8);
    expect(layout.formula?.pageInTicket).toBe(1);
    expect(layout.formula?.top).toBeCloseTo(395, 8);
    expect(layout.pageCount).toBe(2);
  });

  it('計算式が表の下に入らない伝票: 次ページの列見出しの上端(141)に置き、ページ総数 +1', () => {
    // 70 行(別ブロックにしない 1 ブロック)。必要 945 <= 963 で縮まない。下端 171 + 945 = 1116。
    // 1116 + 8 + 135 = 1259 > 1134.01 → 次ページ
    const layout = layoutTicket(tableOfIds(repeat('c', 70)), FORMULA_COUNT);
    expect(layout.tablePageCount).toBe(1);
    expect(layout.pageBottoms).toEqual([1116]);
    expect(layout.formula).toEqual({ pageInTicket: 1, top: 141, height: 135 });
    expect(layout.pageCount).toBe(2);
  });

  it('計算式が表の下に入る限界の伝票: 60 行(下端 981、981 + 143 = 1124)は同じページ', () => {
    const layout = layoutTicket(tableOfIds(repeat('c', 60)), FORMULA_COUNT);
    expect(layout.formula).toEqual({ pageInTicket: 0, top: 989, height: 135 });
    expect(layout.pageCount).toBe(1);
  });

  it('1 ページより大きいブロックで表が 2 ページ: 2 ページ目以降の表の上端は 171、ページ総数は計算式しだい', () => {
    // 100 行 1 ブロック。必要 1350 → 縮小 0.8(行の高さ 10.8)。ページ 0 は 89 行(171 + 89 × 10.8 = 1132.2。
    // 90 行目は 1132.2 + 10.8 = 1143 > 1134.01)。ページ 1 は 11 行で下端 171 + 118.8 = 289.8。
    const layout = layoutTicket(tableOfIds(repeat('c', 100)), FORMULA_COUNT);
    expect(layout.tablePageCount).toBe(2);
    expect(pagesOf(layout.rows).filter((p) => p === 0)).toHaveLength(89);
    expect(layout.rows[89]!.top).toBeCloseTo(171, 8);
    expect(layout.pageBottoms[0]).toBeCloseTo(1132.2, 8);
    expect(layout.pageBottoms[1]).toBeCloseTo(289.8, 8);
    expect(layout.formula?.pageInTicket).toBe(1);
    expect(layout.pageCount).toBe(2);
  });

  it('各種の値が computeSizing と同じ(文字の大きさ・列幅・縮小率)', () => {
    const table = tableOfIds(repeat('c', 5));
    const sizing = computeSizing(table);
    const layout = layoutTicket(table, FORMULA_COUNT);
    expect(layout.sizing).toEqual(sizing);
    expect(layout.bodyFontSize).toBe(sizing.bodyFontSize);
    expect(layout.headingFontSize).toBe(sizing.headingFontSize);
    expect(layout.columnWidth).toBe(sizing.columnWidth);
    expect(layout.rowHeight).toBe(sizing.rowHeight);
  });
});

// --- 実際の印字表(現行 PlaceRows と同じ結果になる具体例) ---------------------

const t = (text: string): DecimalText => text as DecimalText;

function sampleColumn(
  index: ColumnIndex,
  kind: ColumnResult['kind'],
  symbol: string,
): ColumnResult {
  return {
    index,
    kind,
    binNo: index + 1,
    symbol,
    keta: 1,
    planned: t('300'),
    instructed: null,
    forward: { index, f: new Decimal('1.0'), batches: {} },
    backward: { index, w: null, batches: {} },
    judge: {
      index,
      batches: {},
      setTotal: null,
      measuredTotal: null,
      a: null,
      b: null,
      diff: null,
      pass: null,
      kijun: null,
    },
  };
}

function sampleOutcome(): CalculatedOutcome {
  const result: TicketResult = {
    columns: [sampleColumn(0, 1, 'C1'), sampleColumn(3, 3, 'W1'), sampleColumn(4, 4, 'S1')],
    aggregates: [],
    warnings: [],
    verdict: 'pass',
    gosaDigits: 1,
    batches: [
      { batchNo: 1, weighTime: '08:40', volume: t('2.0') },
      { batchNo: 2, weighTime: null, volume: t('1.5') },
      { batchNo: 3, weighTime: '09:05', volume: t('2.0') },
    ],
  };
  return {
    kind: 'calculated',
    header: {
      shipDate: '2026-12-01',
      shipNo: 2,
      branchNo: 1,
      ticketSeq: 3,
      contractorName: '東京建設',
      siteName: '第一現場',
      mixNo: '24-18-20N',
      callName: 'Aスランプ',
      vehicleNo: '1234',
      departureTime: '08:30',
      producedQuantity: t('5.5'),
      volumeFactor: t('1.05'),
    },
    result,
  };
}

describe('サンプルの印字表(バッチ 3、52 行)', () => {
  it('layoutTicket: 全 52 行がページ 0、y = 171 + i × 13.5、計算式は表の下(下端 873 + 8)', () => {
    const table = buildPrintTable(sampleOutcome(), { showKijun: true });
    const layout = layoutTicket(table, FORMULA_COUNT);
    expect(layout.rows).toHaveLength(52);
    expect(pagesOf(layout.rows)).toEqual(repeat('c', 52).map(() => 0));
    expect(layout.rows[0]!.top).toBe(171);
    expect(layout.rows[29]!.top).toBe(171 + 29 * 13.5);
    expect(layout.rows[51]!.top).toBe(859.5);
    expect(layout.pageBottoms).toEqual([873]);
    expect(layout.formula).toEqual({ pageInTicket: 0, top: 881, height: 135 });
    expect(layout.pageCount).toBe(1);
  });

  it('placeRows(行の高さ 40.5): 現行の MakeGyoIchi の手計算と一致(3 ページ)', () => {
    // ブロックの大きさ(行数): 順算 c1 d1 e3 f1 g3 h3 i3 j3 k3 m3 = 24、判定 A1 n3 p1 B1 diff3 = 9、
    // 逆算 q3 r3 s3 t3 u3 v3 w1 = 19。1 ページに 23 行まで(171 + 23 × 40.5 = 1102.5)。
    // ブロック m(3 行)は 21 行目の下端 1021.5 + 121.5 = 1143 > 1134.01 → ページ 1 先頭(行 21〜23)。
    // 行 24(A)は 292.5。t(行 42〜44)は y=1021.5 + 121.5 > 1134.01 → ページ 2 先頭。
    const nos = computeSizing(buildPrintTable(sampleOutcome(), { showKijun: true })).blockNos;
    const placed = placeRows(nos, 40.5, TOP, BOTTOM);
    const expectedPages = [
      ...repeat('c', 21).map(() => 0),
      ...repeat('c', 21).map(() => 1),
      ...repeat('c', 10).map(() => 2),
    ];
    expect(pagesOf(placed.rows)).toEqual(expectedPages);
    const page0 = Array.from({ length: 21 }, (_, i) => 171 + i * 40.5);
    // ページ 1: 行 21〜41 は 171 + (i − 21) × 40.5(行 41 は 171 + 20 × 40.5 = 981)
    const page1 = Array.from({ length: 21 }, (_, i) => 171 + i * 40.5);
    // ページ 2: 行 42〜51 の 10 行
    const page2 = Array.from({ length: 10 }, (_, i) => 171 + i * 40.5);
    expect(topsOf(placed.rows)).toEqual([...page0, ...page1, ...page2]);
    expect(placed.rows[41]!.top).toBe(981);
    expect(placed.rows[51]!.top).toBe(171 + 9 * 40.5);
    expect(placed.pageBottoms).toEqual([1021.5, 1021.5, 576]);
  });
});
