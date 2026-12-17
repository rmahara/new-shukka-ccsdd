import { describe, expect, it } from 'vitest';
import { Decimal, type DecimalText } from '@/domain/numeric/decimal';
import { buildPrintTable } from '@/domain/tanniryo/print-table';
import type {
  CalculatedOutcome,
  ColumnIndex,
  ColumnResult,
  PrintBlock,
  PrintCell,
  PrintColumn,
  PrintRow,
  PrintRowId,
  PrintTable,
  TicketResult,
} from '@/domain/tanniryo/types';
import { blockNumbers, computeSizing, flattenRows } from './tanniryo-layout';

// 期待値は現行 TanniryoLayout.Keisan の式から手計算した値(実装関数は呼ばない)。
// 内側の領域は (40, 35)〜(787, 1134)。列見出しの上端 = 35 + 36 + 16×4 + 6 = 141、下端 = 141 + 30 = 171。
// 1 ページ目の空き = 1134 − 171 = 963。1 行 13.5 なので 71 行(958.5)まで縮まず、72 行(972)から縮む。
// 8pt の見積り幅: 半角 1 文字 = 0.5 × 8 / 72 × 100 = 5.5556u、全角 1 文字 = 11.1111u。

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

function cell(text: string, over: Partial<PrintCell> = {}): PrintCell {
  return { text, colSpan: 1, covered: false, failed: false, ...over };
}

function row(id: PrintRowId, texts: readonly string[] = []): PrintRow {
  return {
    id,
    title: '',
    unit: '',
    batchNo: null,
    cells: texts.map((text) => cell(text)),
  };
}

function rowOfCells(id: PrintRowId, cells: readonly PrintCell[]): PrintRow {
  return { id, title: '', unit: '', batchNo: null, cells };
}

function columns(count: number, heading = '', symbol = ''): readonly PrintColumn[] {
  return Array.from({ length: count }, (_, i) => ({
    index: i as ColumnIndex,
    kind: 1 as const,
    heading,
    symbol,
  }));
}

function tableOf(
  columnList: readonly PrintColumn[],
  rows: readonly PrintRow[],
  blocks?: readonly PrintBlock[],
): PrintTable {
  return {
    header: EMPTY_HEADER,
    columns: columnList,
    blocks: blocks ?? [{ kind: 'forward', rows }],
    warnings: [],
    verdict: 'none',
  };
}

/** 行 id が 'c' の短い行を n 行(1 ブロック)。 */
function shortRows(n: number, id: PrintRowId = 'c'): readonly PrintRow[] {
  return Array.from({ length: n }, () => row(id, ['1.0']));
}

describe('computeSizing: 列幅', () => {
  // 列の左端 = 40 + 160 + 34 + 18 = 252。右端 787。
  it('列数 0 のとき幅は上限 72、右端は列の左端', () => {
    const s = computeSizing(tableOf([], []));
    expect(s.columnLeft).toBe(252);
    expect(s.columnWidth).toBe(72);
    expect(s.tableRight).toBe(252);
    expect(s.columnCount).toBe(0);
  });

  it('列数 4: (787−252)/4 = 133.75 は上限を超えるので 72。右端 = 252 + 72×4 = 540', () => {
    const s = computeSizing(tableOf(columns(4), []));
    expect(s.columnWidth).toBe(72);
    expect(s.tableRight).toBe(540);
  });

  it('列数 7: 535/7 = 76.4 は上限を超えるので 72。右端 = 252 + 504 = 756', () => {
    const s = computeSizing(tableOf(columns(7), []));
    expect(s.columnWidth).toBe(72);
    expect(s.tableRight).toBe(756);
  });

  it('列数 8: 535/8 = 66.875 で上限を下回る', () => {
    const s = computeSizing(tableOf(columns(8), []));
    expect(s.columnWidth).toBeCloseTo(66.875, 6);
    expect(s.tableRight).toBeCloseTo(787, 6);
  });

  it('列数 13: 535/13 = 41.1538…、右端は 787', () => {
    const s = computeSizing(tableOf(columns(13), []));
    expect(s.columnWidth).toBeCloseTo(41.153846, 5);
    expect(s.tableRight).toBeCloseTo(787, 6);
  });

  it('列見出しの位置: 上端 141、下端 171', () => {
    const s = computeSizing(tableOf(columns(1), []));
    expect(s.headingTop).toBe(141);
    expect(s.headingBottom).toBe(171);
  });
});

describe('computeSizing: 縦の縮小率', () => {
  it('行数 0 のとき縮まない', () => {
    const s = computeSizing(tableOf(columns(1), []));
    expect(s.rowCount).toBe(0);
    expect(s.verticalScale).toBe(1);
    expect(s.rowHeight).toBe(13.5);
    expect(s.blockNos).toEqual([]);
  });

  it('行が少ない表は縮まない(10 行: 135 <= 963)', () => {
    const s = computeSizing(tableOf(columns(2), shortRows(10)));
    expect(s.verticalScale).toBe(1);
    expect(s.rowHeight).toBe(13.5);
    expect(s.bodyFontSize).toBe(8);
  });

  it('71 行(958.5 <= 963)は縮まない', () => {
    const s = computeSizing(tableOf(columns(2), shortRows(71)));
    expect(s.verticalScale).toBe(1);
    expect(s.rowHeight).toBe(13.5);
  });

  it('72 行(972 > 963)は 963/972 = 0.990740… に縮む', () => {
    const s = computeSizing(tableOf(columns(2), shortRows(72)));
    expect(s.verticalScale).toBeCloseTo(0.99074074, 7);
    expect(s.rowHeight).toBeCloseTo(13.375, 6); // 13.5 × 963/972 = 963/72
    expect(s.bodyFontSize).toBeCloseTo(7.925926, 5); // 8 × 0.990740…
  });

  it('80 行(1080)は 963/1080 = 0.891666…', () => {
    const s = computeSizing(tableOf(columns(2), shortRows(80)));
    expect(s.verticalScale).toBeCloseTo(0.8916667, 6);
  });

  it('89 行(1201.5)は 963/1201.5 = 0.80150… で下限に届かない', () => {
    const s = computeSizing(tableOf(columns(2), shortRows(89)));
    expect(s.verticalScale).toBeCloseTo(0.8015, 4);
  });

  it('90 行(1215)は 963/1215 = 0.7926 < 0.8 なので 0.8 で止まる(行の高さ 10.8、文字 6.4pt)', () => {
    const s = computeSizing(tableOf(columns(2), shortRows(90)));
    expect(s.verticalScale).toBe(0.8);
    expect(s.rowHeight).toBeCloseTo(10.8, 6);
    expect(s.bodyFontSize).toBeCloseTo(6.4, 6);
  });

  it('200 行でも 0.8 のまま', () => {
    expect(computeSizing(tableOf(columns(2), shortRows(200))).verticalScale).toBe(0.8);
  });
});

describe('computeSizing: 基準を印字しない(要件 5.10)', () => {
  it('基準の行がある表とない表で、行数・縮小率・行の高さが変わる', () => {
    // 基準を除いた表は 71 行(縮まない)。基準の行が 1 行あると 72 行(縮む)。
    const body = shortRows(71, 'B');
    const withKijun = tableOf(columns(2), [...body, row('kijun', ['0.5'])]);
    const withoutKijun = tableOf(columns(2), body);
    const a = computeSizing(withKijun);
    const b = computeSizing(withoutKijun);
    expect(a.rowCount).toBe(72);
    expect(b.rowCount).toBe(71);
    expect(a.verticalScale).toBeCloseTo(0.99074074, 7);
    expect(b.verticalScale).toBe(1);
    expect(a.rowHeight).toBeLessThan(b.rowHeight);
  });
});

describe('computeSizing: 横の縮小率と文字の大きさ', () => {
  // 列幅 72 → セルの幅 72 − 6 = 66。全角 5 文字 = 55.56 は収まり、全角 6 文字 = 66.67 は収まらない。
  it('全角 5 文字は収まる(横 1)', () => {
    const s = computeSizing(tableOf(columns(2), [row('c', ['あいうえお'])]));
    expect(s.horizontalScale).toBe(1);
    expect(s.bodyFontSize).toBe(8);
  });

  it('全角 6 文字(66.667u)は 66/66.667 = 0.99 に縮む。文字は 8 × 0.99 = 7.92pt', () => {
    const s = computeSizing(tableOf(columns(2), [row('c', ['あいうえおか'])]));
    expect(s.horizontalScale).toBeCloseTo(0.99, 10);
    expect(s.bodyFontSize).toBeCloseTo(7.92, 10);
  });

  it('半角 13 文字(72.222u)は 66/72.222 = 0.913846…', () => {
    const s = computeSizing(tableOf(columns(2), [row('c', ['1234567890123'])]));
    expect(s.horizontalScale).toBeCloseTo(0.9138462, 6);
  });

  it('半角 12 文字(66.667u)は 66 を超えるので縮む。半角 11 文字(61.1u)は収まる', () => {
    expect(
      computeSizing(tableOf(columns(2), [row('c', ['123456789012'])])).horizontalScale,
    ).toBeCloseTo(0.99, 10);
    expect(computeSizing(tableOf(columns(2), [row('c', ['12345678901'])])).horizontalScale).toBe(1);
  });

  it('全セルの最大幅で決める(短いセルは影響しない)', () => {
    const s = computeSizing(
      tableOf(columns(2), [row('c', ['1', 'あいうえおか']), row('d', ['12'])]),
    );
    expect(s.horizontalScale).toBeCloseTo(0.99, 10);
  });

  it('空文字だけの表は縮まない', () => {
    expect(computeSizing(tableOf(columns(2), [row('c', ['', ''])])).horizontalScale).toBe(1);
  });

  it('本文の文字は縦横の小さい方に合わせる(縦 0.8 と横 0.99 なら 6.4pt)', () => {
    const rows = [...shortRows(89), row('c', ['あいうえおか'])]; // 90 行 → 縦 0.8
    const s = computeSizing(tableOf(columns(2), rows));
    expect(s.verticalScale).toBe(0.8);
    expect(s.horizontalScale).toBeCloseTo(0.99, 10);
    expect(s.bodyFontSize).toBeCloseTo(6.4, 6);
  });

  it('本文の文字は 5pt を下回らない(列 13: セル幅 35.1538、全角 12 文字 133.33u → 0.2637 でも 5pt)', () => {
    const s = computeSizing(tableOf(columns(13), [row('c', ['あいうえおかきくけこさし'])]));
    // 35.153846 / 133.3333 = 0.263654
    expect(s.horizontalScale).toBeCloseTo(0.263654, 5);
    expect(s.bodyFontSize).toBe(5);
  });

  it('列見出し: 全角 6 文字の材料名は 8 × 0.99 = 7.92pt', () => {
    const s = computeSizing(tableOf(columns(2, 'あいうえおか', ''), []));
    expect(s.headingFontSize).toBeCloseTo(7.92, 10);
  });

  it('列見出し: ビン記号が長いときも縮む(半角 13 文字 → 8 × 0.913846 = 7.3108)', () => {
    const s = computeSizing(tableOf(columns(2, '水', '1234567890123'), []));
    expect(s.headingFontSize).toBeCloseTo(7.310769, 5);
  });

  it('列見出しの文字に下限はない(列 13、全角 12 文字 → 8 × 0.263654 = 2.1092pt)', () => {
    const s = computeSizing(tableOf(columns(13, 'あいうえおかきくけこさし', ''), []));
    expect(s.headingFontSize).toBeCloseTo(2.109231, 5);
    expect(s.headingFontSize).toBeLessThan(5);
  });

  it('見出しが収まるときは 8pt。本文が縮んでも見出しは本文の縮小に引きずられない', () => {
    const s = computeSizing(tableOf(columns(2, '水', 'W'), [row('c', ['あいうえおか'])]));
    expect(s.horizontalScale).toBeCloseTo(0.99, 10);
    expect(s.headingFontSize).toBe(8);
  });
});

describe('computeSizing: 結合セルと covered', () => {
  it('結合セルは 1 列の幅(66)で測る(結合範囲の幅 3×72−6 = 210 では測らない)', () => {
    // 全角 6 文字 = 66.667u。1 列の幅なら 0.99 に縮み、結合範囲の幅なら収まって 1 になる。
    const merged = rowOfCells('A', [
      cell('あいうえおか', { colSpan: 3 }),
      cell('', { covered: true }),
      cell('', { covered: true }),
    ]);
    const s = computeSizing(tableOf(columns(3), [merged]));
    expect(s.horizontalScale).toBeCloseTo(0.99, 10);
  });

  it('covered のセルは幅の判定に含めない(文字列が入っていても無視)', () => {
    const r = rowOfCells('A', [cell('1'), cell('あいうえおかきくけこ', { covered: true })]);
    const s = computeSizing(tableOf(columns(2), [r]));
    expect(s.horizontalScale).toBe(1);
  });
});

describe('blockNumbers / flattenRows', () => {
  it('行がなければ空', () => {
    expect(blockNumbers([])).toEqual([]);
  });

  it('連続する同じ行 ID は同じブロック(バッチごとの行)', () => {
    const rows = [row('e'), row('e'), row('e'), row('f'), row('g'), row('g')];
    expect(blockNumbers(rows)).toEqual([0, 0, 0, 1, 2, 2]);
  });

  it('diff・kijun・verdict は 1 つのブロック', () => {
    const rows = [row('B'), row('diff'), row('kijun'), row('verdict'), row('q')];
    expect(blockNumbers(rows)).toEqual([0, 1, 1, 1, 2]);
  });

  it('基準を印字しない(kijun なし)でも diff・verdict は同じブロック', () => {
    const rows = [row('B'), row('diff'), row('verdict'), row('q')];
    expect(blockNumbers(rows)).toEqual([0, 1, 1, 2]);
  });

  it('離れた同じ ID は別のブロック', () => {
    expect(blockNumbers([row('e'), row('f'), row('e')])).toEqual([0, 1, 2]);
  });

  it('flattenRows は blocks の行を上から順に平らにする', () => {
    const t = tableOf(
      columns(1),
      [],
      [
        { kind: 'forward', rows: [row('c'), row('d')] },
        { kind: 'judge', rows: [row('A')] },
        { kind: 'backward', rows: [] },
      ],
    );
    expect(flattenRows(t).map((r) => r.id)).toEqual(['c', 'd', 'A']);
  });

  it('computeSizing の blockNos は行の並びと同じ長さ', () => {
    const t = tableOf(
      columns(1),
      [],
      [
        { kind: 'forward', rows: [row('c'), row('d')] },
        { kind: 'judge', rows: [row('diff'), row('verdict')] },
      ],
    );
    const s = computeSizing(t);
    expect(s.blockNos).toEqual([0, 1, 2, 2]);
    expect(s.rowCount).toBe(4);
  });
});

// --- 実際の印字行(buildPrintTable)でブロック番号を固定する ---------------------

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

// バッチ 3 つの印字行(c d e×3 f g×3 h×3 i×3 j×3 k×3 m×3 | A n×3 p B diff kijun verdict | q×3 r×3 s×3 t×3 u×3 v×3 w)。
// 順算 24 行、判定 9 行(基準なしは 8 行)、逆算 19 行。ブロックは行の種類ごと:
// c=0 d=1 e=2 f=3 g=4 h=5 i=6 j=7 k=8 m=9 / A=10 n=11 p=12 B=13 diff・kijun・verdict=14 / q=15 r=16 s=17 t=18 u=19 v=20 w=21
const EXPECTED_BLOCK_NOS_WITH_KIJUN: readonly number[] = [
  0, 1, 2, 2, 2, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8, 9, 9, 9, 10, 11, 11, 11, 12, 13,
  14, 14, 14, 15, 15, 15, 16, 16, 16, 17, 17, 17, 18, 18, 18, 19, 19, 19, 20, 20, 20, 21,
];

describe('実際の印字行のブロック番号', () => {
  it('基準を印字する表: 22 ブロック(判定の差・基準・合否は 1 ブロック)', () => {
    const table = buildPrintTable(sampleOutcome(), { showKijun: true });
    const s = computeSizing(table);
    expect(s.rowCount).toBe(52);
    expect(s.blockNos).toEqual(EXPECTED_BLOCK_NOS_WITH_KIJUN);
    expect(s.verticalScale).toBe(1);
    expect(s.columnCount).toBe(3);
  });

  it('基準を印字しない表: 行が 1 つ減り、diff・verdict は同じブロックのまま', () => {
    const table = buildPrintTable(sampleOutcome(), { showKijun: false });
    const s = computeSizing(table);
    expect(s.rowCount).toBe(51);
    // 添字 30〜32(diff・kijun・verdict)の 3 行が diff・verdict の 2 行になり、前後の番号は同じ
    const expected = [
      ...EXPECTED_BLOCK_NOS_WITH_KIJUN.slice(0, 30),
      14,
      14,
      ...EXPECTED_BLOCK_NOS_WITH_KIJUN.slice(33),
    ];
    expect(expected.length).toBe(51);
    expect(s.blockNos).toEqual(expected);
  });

  it('PrintBlock の 3 区分(forward/judge/backward)より細かい: 区分の境界はブロックの境界でもある', () => {
    const table = buildPrintTable(sampleOutcome(), { showKijun: true });
    const nos = computeSizing(table).blockNos;
    // forward の最後の行(m の 3 行目)と judge の最初の行(A)は別ブロック、judge の verdict と backward の q も別
    expect(nos[23]).toBe(9);
    expect(nos[24]).toBe(10);
    expect(nos[32]).toBe(14);
    expect(nos[33]).toBe(15);
  });
});
