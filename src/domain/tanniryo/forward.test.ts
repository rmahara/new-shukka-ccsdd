import { describe, expect, it } from 'vitest';
import { calculateForward } from './forward';
import { assignColumns } from './columns';
import type { Decimal, DecimalText } from '@/domain/numeric/decimal';
import type {
  BatchDetailInput,
  BatchInput,
  BinInfo,
  ForwardBatchCell,
  ForwardColumn,
  ForwardResult,
  TicketHeader,
  TicketInput,
} from './types';

const t = (text: string): DecimalText => text as DecimalText;

// 手で作った入力だけで、順算(e〜m)の式・丸め位置・空欄の扱いを確かめる。期待値はすべて手計算。

function bin(binNo: number, materialKind: number, decimals: number): BinInfo {
  return { binNo, materialKind, symbol: `B${binNo}`, decimals, isActive: true };
}

function header(volumeFactor: string | null): TicketHeader {
  return {
    shipDate: '2026-12-01',
    shipNo: 1,
    branchNo: 1,
    ticketSeq: 1,
    contractorName: '',
    siteName: '',
    mixNo: null,
    callName: '',
    vehicleNo: '',
    departureTime: null,
    producedQuantity: t('1'),
    volumeFactor: volumeFactor === null ? null : t(volumeFactor),
  };
}

/** 表面水率(ビン番号 → %)つきのバッチ。volume が null なら練量空欄。 */
function batch(
  batchNo: number,
  volume: string | null,
  rates: Readonly<Record<number, string>> = {},
): BatchInput {
  const details: BatchDetailInput[] = Object.entries(rates).map(([binNo, rate]) => ({
    binNo: Number(binNo),
    setValue: null,
    measuredValue: null,
    surfaceWaterRate: t(rate),
  }));
  return { batchNo, weighTime: null, volume: volume === null ? null : t(volume), details };
}

interface Setup {
  readonly bins: readonly BinInfo[];
  readonly planned?: Record<number, string>;
  readonly instructed?: Record<number, string>;
  readonly batches: readonly BatchInput[];
  readonly factor?: string | null;
}

function run(setup: Setup): ForwardResult {
  const toTexts = (src: Record<number, string> | undefined): Record<number, DecimalText> =>
    Object.fromEntries(Object.entries(src ?? {}).map(([k, v]) => [Number(k), t(v)]));
  const input: TicketInput = {
    header: header(setup.factor === undefined ? '1.02' : setup.factor),
    bins: setup.bins,
    plannedAmounts: toTexts(setup.planned),
    instructedAmounts: toTexts(setup.instructed),
    batches: setup.batches,
  };
  return calculateForward(input, assignColumns(input));
}

function column(result: ForwardResult, binNo: number, bins: readonly BinInfo[]): ForwardColumn {
  const kindOf = bins.find((b) => b.binNo === binNo)?.materialKind;
  const found = result.columns.find(
    (c) => c.index === ({ 1: 0, 3: 3, 4: 4, 5: 8, 6: 12 } as Record<number, number>)[kindOf ?? 0],
  );
  if (found === undefined) throw new Error(`列が見つからない: ${binNo}`);
  return found;
}

function cellOf(col: ForwardColumn, batchNo: number): ForwardBatchCell {
  const cell = col.batches[batchNo];
  if (cell === undefined) throw new Error(`バッチが見つからない: ${batchNo}`);
  return cell;
}

/** Decimal | null を文字列(null は 'null')にして比較しやすくする。 */
function s(value: Decimal | null): string {
  return value === null ? 'null' : value.toString();
}

const ALL_KINDS: readonly BinInfo[] = [
  bin(1, 1, 0), // セメント(列 0)
  bin(2, 3, 0), // 水(列 3)
  bin(3, 4, 0), // 細骨材(列 4)
  bin(4, 5, 0), // 粗骨材(列 8)
  bin(5, 6, 2), // 混和剤(列 12)
];

describe('calculateForward: 各材料の式', () => {
  // 容積割増 w = 1.02、練量 n = 2、1 バッチ。
  const bins = ALL_KINDS;
  const result = run({
    bins,
    planned: { 1: '300', 2: '170', 3: '800', 4: '1000', 5: '3.00' },
    batches: [batch(1, '2', { 3: '3', 4: '1.5' })],
  });

  it('セメントは補正なし(h・i・g は空欄)', () => {
    // e = 300 × 1.02 = 306、f = 306、j = 306 × 2 = 612、k = 612
    // m = 612 ÷ 2 ÷ 1.02 = 300 → 小数 1 桁 300
    const col = column(result, 1, bins);
    const cell = cellOf(col, 1);
    expect(s(col.f)).toBe('306');
    expect([s(cell.e), s(cell.g), s(cell.h), s(cell.i)]).toEqual(['306', 'null', 'null', 'null']);
    expect([s(cell.j), s(cell.k), s(cell.m)]).toEqual(['612', '612', '300']);
  });

  it('細骨材は f × (1 + g/100)', () => {
    // e = 800 × 1.02 = 816、f = 816、g = 3
    // i = 816 × 1.03 = 840.48、h = 840.48 − 816 = 24.48
    // j = 840.48 × 2 = 1680.96、k = 1681、m = 1681 ÷ 2 ÷ 1.02 = 824.019… → 824
    const col = column(result, 3, bins);
    const cell = cellOf(col, 1);
    expect(s(col.f)).toBe('816');
    expect([s(cell.e), s(cell.g), s(cell.h), s(cell.i)]).toEqual(['816', '3', '24.48', '840.48']);
    expect([s(cell.j), s(cell.k), s(cell.m)]).toEqual(['1680.96', '1681', '824']);
  });

  it('粗骨材は f × (1 + g/100)', () => {
    // e = 1000 × 1.02 = 1020、g = 1.5
    // i = 1020 × 1.015 = 1035.3、h = 15.3、j = 2070.6、k = 2071
    // m = 2071 ÷ 2.04 = 1015.196… → 小数 1 桁 1015.2
    const cell = cellOf(column(result, 4, bins), 1);
    expect([s(cell.h), s(cell.i), s(cell.j), s(cell.k), s(cell.m)]).toEqual([
      '15.3',
      '1035.3',
      '2070.6',
      '2071',
      '1015.2',
    ]);
  });

  it('水は f − 骨材の f × g/100 の合計', () => {
    // e = 170 × 1.02 = 173.4、f = 173(桁 0)
    // 補正 = 816 × 3/100 + 1020 × 1.5/100 = 24.48 + 15.3 = 39.78
    // i = 173 − 39.78 = 133.22、h = −39.78、j = 266.44、k = 266
    // m = 266 ÷ 2.04 = 130.392… → 130.4
    const col = column(result, 2, bins);
    const cell = cellOf(col, 1);
    expect(s(col.f)).toBe('173');
    expect([s(cell.e), s(cell.g), s(cell.h), s(cell.i)]).toEqual([
      '173.4',
      'null',
      '-39.78',
      '133.22',
    ]);
    expect([s(cell.j), s(cell.k), s(cell.m)]).toEqual(['266.44', '266', '130.4']);
  });

  it('混和剤は補正なしで、計量桁 2 のとき m は 3 桁', () => {
    // e = 3.00 × 1.02 = 3.06、f = 3.06、j = 6.12、k = 6.12
    // m = 6.12 ÷ 2 ÷ 1.02 = 3 → 小数 3 桁 3
    const col = column(result, 5, bins);
    const cell = cellOf(col, 1);
    expect(s(col.f)).toBe('3.06');
    expect([s(cell.h), s(cell.i)]).toEqual(['null', 'null']);
    expect([s(cell.j), s(cell.k), s(cell.m)]).toEqual(['6.12', '6.12', '3']);
  });

  it('結果には計の列(7・11)を含めず、使われている列だけを昇順で返す', () => {
    expect(result.columns.map((c) => c.index)).toEqual([0, 3, 4, 8, 12]);
  });
});

describe('calculateForward: 丸め', () => {
  it('x.5 は 0 から遠ざかる方向に丸める(f と k)', () => {
    // セメント 桁 0、d = 5、w = 1.1: e = 5.5 → f = 6、j = 6 × 1 = 6、k = 6
    const bins = [bin(1, 1, 0), bin(3, 4, 0)];
    const result = run({
      bins,
      planned: { 1: '5', 3: '10' },
      batches: [batch(1, '1', { 3: '5' })],
      factor: '1.1',
    });
    expect(s(column(result, 1, bins).f)).toBe('6');
    // 骨材: e = 10 × 1.1 = 11、f = 11、g = 5、i = 11 × 1.05 = 11.55、j = 11.55、k = 12(11.55 → 12)
    const cell = cellOf(column(result, 3, bins), 1);
    expect([s(cell.i), s(cell.j), s(cell.k)]).toEqual(['11.55', '11.55', '12']);
  });

  it('k がちょうど x.5 のとき 0 から遠ざかる(10.5 → 11)', () => {
    // 骨材 桁 0、d = 10、w = 1、g = 5: i = 10 × 1.05 = 10.5、h = 0.5、j = 10.5、k = 11
    // m = 11 ÷ 1 ÷ 1 = 11 → 11
    const bins = [bin(3, 4, 0)];
    const result = run({
      bins,
      planned: { 3: '10' },
      batches: [batch(1, '1', { 3: '5' })],
      factor: '1',
    });
    const cell = cellOf(column(result, 3, bins), 1);
    expect([s(cell.h), s(cell.i), s(cell.j), s(cell.k), s(cell.m)]).toEqual([
      '0.5',
      '10.5',
      '10.5',
      '11',
      '11',
    ]);
  });

  it('f が 0.5 のとき 1 になる(桁 0)', () => {
    // d = 0.5、w = 1: e = 0.5、f = 1
    const bins = [bin(1, 1, 0)];
    const result = run({ bins, planned: { 1: '0.5' }, batches: [batch(1, '1')], factor: '1' });
    expect(s(column(result, 1, bins).f)).toBe('1');
  });
});

describe('calculateForward: 空欄の扱い', () => {
  it('練量が空・0 のバッチは、e も含めて全項目が空欄になる', () => {
    // セメント d = 100、w = 1、桁 1: f = 100。n = 2 → j = 200、n = 0.5 → j = 50
    // m = 200 ÷ 2 ÷ 1 = 100 → 100、50 ÷ 0.5 = 100 → 100
    const bins = [bin(1, 1, 1)];
    const result = run({
      bins,
      planned: { 1: '100' },
      batches: [batch(1, '2'), batch(2, '0.5'), batch(3, '0'), batch(4, null), batch(5, '-1')],
      factor: '1',
    });
    const col = column(result, 1, bins);
    expect(s(col.f)).toBe('100');
    expect([s(cellOf(col, 1).j), s(cellOf(col, 1).m)]).toEqual(['200', '100']);
    expect([s(cellOf(col, 2).j), s(cellOf(col, 2).m)]).toEqual(['50', '100']);
    for (const no of [3, 4, 5]) {
      const cell = cellOf(col, no);
      expect(Object.values(cell).map((v) => s(v as Decimal | null))).toEqual(Array(7).fill('null'));
    }
  });

  it('表面水率が空欄の骨材は 0% として扱う', () => {
    // 骨材 d = 50、w = 1、桁 1、g なし → g = 0、i = 50、h = 0、j = 50 × 1 = 50
    // 水 d = 30: 補正 0 → i = 30、h = 0
    const bins = [bin(2, 3, 1), bin(3, 4, 1)];
    const result = run({
      bins,
      planned: { 2: '30', 3: '50' },
      batches: [batch(1, '1')],
      factor: '1',
    });
    const agg = cellOf(column(result, 3, bins), 1);
    expect([s(agg.g), s(agg.h), s(agg.i), s(agg.j)]).toEqual(['0', '0', '50', '50']);
    const water = cellOf(column(result, 2, bins), 1);
    expect([s(water.h), s(water.i)]).toEqual(['0', '30']);
  });

  it('容積割増が空・0・負のとき、全列・全バッチが空欄になる', () => {
    const bins = [bin(1, 1, 1)];
    for (const factor of [null, '0', '-1', '']) {
      const result = run({ bins, planned: { 1: '100' }, batches: [batch(1, '1')], factor });
      const col = column(result, 1, bins);
      expect(col.f).toBeNull();
      expect(Object.values(cellOf(col, 1)).every((v) => v === null)).toBe(true);
    }
  });

  it('指示値も配合計画値も空の列(動荷重だけの列)は順算を空欄にする', () => {
    // ビン 3 は計画にないが、動荷重に設定値があるので列に割り当たる → 順算は空欄
    const bins = [bin(1, 1, 1), bin(3, 4, 1)];
    const input: TicketInput = {
      header: header('1'),
      bins,
      plannedAmounts: { 1: t('100') },
      instructedAmounts: {},
      batches: [
        {
          batchNo: 1,
          weighTime: null,
          volume: t('1'),
          details: [{ binNo: 3, setValue: t('9'), measuredValue: null, surfaceWaterRate: null }],
        },
      ],
    };
    const result = calculateForward(input, assignColumns(input));
    const col = result.columns.find((c) => c.index === 4);
    expect(col?.f).toBeNull();
    expect(Object.values(col?.batches[1] ?? {}).every((v) => v === null)).toBe(true);
  });

  it('骨材の f が空のとき、水の補正では 0 として足す', () => {
    // 細骨材は動荷重だけ(f 空)、粗骨材 d = 100、w = 1、g = 2 → 補正 = 100 × 2/100 = 2
    // 水 d = 30、桁 1: i = 30 − (0 + 2) = 28、h = −2
    const bins = [bin(2, 3, 1), bin(3, 4, 1), bin(4, 5, 1)];
    const input: TicketInput = {
      header: header('1'),
      bins,
      plannedAmounts: { 2: t('30'), 4: t('100') },
      instructedAmounts: {},
      batches: [
        {
          batchNo: 1,
          weighTime: null,
          volume: t('1'),
          details: [
            { binNo: 3, setValue: t('9'), measuredValue: null, surfaceWaterRate: t('5') },
            { binNo: 4, setValue: null, measuredValue: null, surfaceWaterRate: t('2') },
          ],
        },
      ],
    };
    const result = calculateForward(input, assignColumns(input));
    const water = result.columns.find((c) => c.index === 3)?.batches[1];
    expect([s(water?.h ?? null), s(water?.i ?? null)]).toEqual(['-2', '28']);
  });

  it('バッチが 0 件でも、f は求めて、バッチごとの値は持たない', () => {
    // d = 100、w = 1.02: e = 102、f = 102
    const bins = [bin(1, 1, 0)];
    const result = run({ bins, planned: { 1: '100' }, batches: [] });
    const col = column(result, 1, bins);
    expect(s(col.f)).toBe('102');
    expect(col.batches).toEqual({});
  });
});

describe('calculateForward: 指示値', () => {
  it('出荷指示配合値があれば配合計画値より優先する', () => {
    // 計画 300、指示 310、w = 1.02: e = 310 × 1.02 = 316.2、f = 316
    const bins = [bin(1, 1, 0)];
    const result = run({
      bins,
      planned: { 1: '300' },
      instructed: { 1: '310' },
      batches: [batch(1, '1')],
    });
    const col = column(result, 1, bins);
    expect(s(col.f)).toBe('316');
    expect(s(cellOf(col, 1).e)).toBe('316.2');
  });

  it('指示値がなければ配合計画値を使う', () => {
    // 計画 300、w = 1.02: e = 306
    const bins = [bin(1, 1, 0)];
    const result = run({ bins, planned: { 1: '300' }, batches: [batch(1, '1')] });
    expect(s(cellOf(column(result, 1, bins), 1).e)).toBe('306');
  });
});

describe('calculateForward: 複数バッチ', () => {
  it('バッチごとの表面水率で補正し、f は列で共通', () => {
    // w = 1、桁 1。細骨材 d = 50、水 d = 30。バッチ 1: n = 2、g = 2、バッチ 2: n = 0.5、g = 4
    // 細骨材: i1 = 50 × 1.02 = 51、i2 = 50 × 1.04 = 52
    //   j1 = 51 × 2 = 102、j2 = 52 × 0.5 = 26、m1 = 102 ÷ 2 = 51、m2 = 26 ÷ 0.5 = 52
    // 水: 補正1 = 50 × 2/100 = 1 → i1 = 29、補正2 = 50 × 4/100 = 2 → i2 = 28
    //   j1 = 29 × 2 = 58、j2 = 28 × 0.5 = 14、m1 = 29、m2 = 28
    const bins = [bin(2, 3, 1), bin(3, 4, 1)];
    const result = run({
      bins,
      planned: { 2: '30', 3: '50' },
      batches: [batch(1, '2', { 3: '2' }), batch(2, '0.5', { 3: '4' })],
      factor: '1',
    });
    const agg = column(result, 3, bins);
    expect([s(cellOf(agg, 1).i), s(cellOf(agg, 2).i)]).toEqual(['51', '52']);
    expect([s(cellOf(agg, 1).j), s(cellOf(agg, 2).j)]).toEqual(['102', '26']);
    expect([s(cellOf(agg, 1).m), s(cellOf(agg, 2).m)]).toEqual(['51', '52']);
    const water = column(result, 2, bins);
    expect([s(cellOf(water, 1).i), s(cellOf(water, 2).i)]).toEqual(['29', '28']);
    expect([s(cellOf(water, 1).j), s(cellOf(water, 2).j)]).toEqual(['58', '14']);
    expect([s(cellOf(water, 1).m), s(cellOf(water, 2).m)]).toEqual(['29', '28']);
  });

  it('練量が使えないバッチの骨材は、水の補正に含めない(その行が空欄)', () => {
    // バッチ 2 は練量 0 → 水の行も全項目が空欄
    const bins = [bin(2, 3, 1), bin(3, 4, 1)];
    const result = run({
      bins,
      planned: { 2: '30', 3: '50' },
      batches: [batch(1, '1', { 3: '2' }), batch(2, '0', { 3: '2' })],
      factor: '1',
    });
    const water = column(result, 2, bins);
    expect(s(cellOf(water, 1).i)).toBe('29');
    expect(s(cellOf(water, 2).i)).toBe('null');
  });
});
