import { describe, expect, it } from 'vitest';
import { calculateBackward } from './backward';
import { assignColumns } from './columns';
import type { Decimal, DecimalText } from '@/domain/numeric/decimal';
import type {
  BackwardBatchCell,
  BackwardColumn,
  BackwardResult,
  BatchInput,
  BinInfo,
  TicketHeader,
  TicketInput,
} from './types';

const t = (text: string): DecimalText => text as DecimalText;

// 手で作った入力だけで、逆算(q〜w)の式・丸め位置・空欄の扱いを確かめる。期待値はすべて手計算。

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

/** ビンごとの計量値(measured)と表面水率(rates)を持つバッチ。volume が null なら練量空欄。 */
function batch(
  batchNo: number,
  volume: string | null,
  measured: Readonly<Record<number, string | null>>,
  rates: Readonly<Record<number, string>> = {},
): BatchInput {
  const binNos = new Set([...Object.keys(measured), ...Object.keys(rates)].map(Number));
  const details = [...binNos].map((binNo) => ({
    binNo,
    setValue: null,
    measuredValue:
      measured[binNo] === undefined || measured[binNo] === null ? null : t(measured[binNo]),
    surfaceWaterRate: rates[binNo] === undefined ? null : t(rates[binNo]),
  }));
  return { batchNo, weighTime: null, volume: volume === null ? null : t(volume), details };
}

function run(
  bins: readonly BinInfo[],
  batches: readonly BatchInput[],
  factor: string | null = '1.02',
): BackwardResult {
  const input: TicketInput = {
    header: header(factor),
    bins,
    // 全ビンに配合計画値を入れて「使われている列」にする(逆算の値には使わない)
    plannedAmounts: Object.fromEntries(bins.map((b) => [b.binNo, t('1')])),
    instructedAmounts: {},
    batches,
  };
  return calculateBackward(input, assignColumns(input));
}

function column(result: BackwardResult, index: number): BackwardColumn {
  const found = result.columns.find((c) => c.index === index);
  if (found === undefined) throw new Error(`列が見つからない: ${index}`);
  return found;
}

function cellOf(col: BackwardColumn, batchNo: number): BackwardBatchCell {
  const cell = col.batches[batchNo];
  if (cell === undefined) throw new Error(`バッチが見つからない: ${batchNo}`);
  return cell;
}

/** Decimal | null を文字列(null は 'null')にして比較しやすくする。 */
function s(value: Decimal | null): string {
  return value === null ? 'null' : value.toString();
}

/** 長い小数は、指定桁の文字列で比べる(null は 'null')。 */
function fx(value: Decimal | null, digits: number): string {
  return value === null ? 'null' : value.toFixed(digits);
}

function expectEmptyCell(cell: BackwardBatchCell): void {
  expect([cell.q, cell.r, cell.s, cell.t, cell.u, cell.v]).toEqual([
    null,
    null,
    null,
    null,
    null,
    null,
  ]);
}

// セメント(列 0)、水(列 3)、細骨材(列 4)、粗骨材(列 8)、混和剤(列 12・計量桁 2)
const ALL_KINDS: readonly BinInfo[] = [
  bin(1, 1, 0),
  bin(2, 3, 0),
  bin(3, 4, 0),
  bin(4, 5, 0),
  bin(5, 6, 2),
];

describe('calculateBackward: 各材料の式', () => {
  // 容積割増 w0 = 1.02、練量 n = 2、1 バッチ。
  const result = run(ALL_KINDS, [
    batch(1, '2', { 1: '612', 2: '340', 3: '1681', 4: '2071', 5: '6.12' }, { 3: '3', 4: '1.5' }),
  ]);

  it('使われている列だけをインデックスの昇順で返す(計の列は含めない)', () => {
    expect(result.columns.map((c) => c.index)).toEqual([0, 3, 4, 8, 12]);
  });

  it('セメントは補正なし(r・s は空欄)', () => {
    // q = 612 ÷ 2 = 306、t = Round(306, 0) = 306、u = 306 ÷ 1.02 = 300、v = 300、w = 300
    const col = column(result, 0);
    const cell = cellOf(col, 1);
    expect([s(cell.q), s(cell.r), s(cell.s)]).toEqual(['306', 'null', 'null']);
    expect([s(cell.t), s(cell.u), s(cell.v), s(col.w)]).toEqual(['306', '300', '300', '300']);
  });

  it('細骨材は q ÷ (1 + g/100)', () => {
    // q = 1681 ÷ 2 = 840.5、g = 3 → s = 840.5 ÷ 1.03 = 816.019417475…(1.03 × 816 = 840.48、余り 0.02 ÷ 1.03 = 0.0194…)
    // r = s − q = 816.0194… − 840.5 = −24.480582524…、t = Round(s, 0) = 816(s を丸める。q ではない)
    // u = 816 ÷ 1.02 = 800、v = 800、w = 800
    const col = column(result, 4);
    const cell = cellOf(col, 1);
    expect(s(cell.q)).toBe('840.5');
    expect(fx(cell.s, 6)).toBe('816.019417');
    expect(fx(cell.r, 6)).toBe('-24.480583');
    expect([s(cell.t), s(cell.u), s(cell.v), s(col.w)]).toEqual(['816', '800', '800', '800']);
  });

  it('粗骨材は q ÷ (1 + g/100)', () => {
    // q = 2071 ÷ 2 = 1035.5、g = 1.5 → s = 1035.5 ÷ 1.015 = 1020.197044…(1.015 × 1020 = 1035.3、余り 0.2 ÷ 1.015 = 0.19704…)
    // r = 1020.197044… − 1035.5 = −15.302955665…、t = 1020、u = 1020 ÷ 1.02 = 1000、v = 1000、w = 1000
    const col = column(result, 8);
    const cell = cellOf(col, 1);
    expect(s(cell.q)).toBe('1035.5');
    expect(fx(cell.s, 6)).toBe('1020.197044');
    expect(fx(cell.r, 6)).toBe('-15.302956');
    expect([s(cell.t), s(cell.u), s(cell.v), s(col.w)]).toEqual(['1020', '1000', '1000', '1000']);
  });

  it('水は q + 骨材の (q − s) の合計', () => {
    // q = 340 ÷ 2 = 170
    // 骨材の (q − s): 細骨材 24.480582524… + 粗骨材 15.302955665… = 39.783538189…
    // s = 170 + 39.783538189… = 209.783538189…、r = s − q = 39.783538189…
    // t = Round(209.78…, 0) = 210、u = 210 ÷ 1.02 = 205.88235294…、v = Round(u, 0) = 206、w = 206
    const col = column(result, 3);
    const cell = cellOf(col, 1);
    expect(s(cell.q)).toBe('170');
    expect(fx(cell.s, 6)).toBe('209.783538');
    expect(fx(cell.r, 6)).toBe('39.783538');
    expect([s(cell.t), fx(cell.u, 8), s(cell.v), s(col.w)]).toEqual([
      '210',
      '205.88235294',
      '206',
      '206',
    ]);
  });

  it('混和剤は計量桁 2 で丸める', () => {
    // q = 6.12 ÷ 2 = 3.06、t = Round(3.06, 2) = 3.06、u = 3.06 ÷ 1.02 = 3、v = Round(3, 2) = 3、w = 3
    const col = column(result, 12);
    const cell = cellOf(col, 1);
    expect([s(cell.q), s(cell.r), s(cell.s)]).toEqual(['3.06', 'null', 'null']);
    expect([s(cell.t), s(cell.u), s(cell.v), s(col.w)]).toEqual(['3.06', '3', '3', '3']);
  });
});

describe('calculateBackward: 水の補正と表面水率', () => {
  it('骨材がなくても水の補正は行い、s = q・r = 0 になる', () => {
    // q = 340 ÷ 2 = 170、骨材の補正の合計 0 → s = 170、r = 0、t = 170、u = 170 ÷ 1.02 = 166.666…、v = 167
    const col = column(run([bin(2, 3, 0)], [batch(1, '2', { 2: '340' })]), 3);
    const cell = cellOf(col, 1);
    expect([s(cell.q), s(cell.s), s(cell.r), s(cell.t)]).toEqual(['170', '170', '0', '170']);
    expect([fx(cell.u, 6), s(cell.v), s(col.w)]).toEqual(['166.666667', '167', '167']);
  });

  it('表面水率が空欄の骨材は 0% として扱う(s = q、r = 0)', () => {
    // 表面水率なし。q = 100 ÷ 1 = 100、s = 100 ÷ (1 + 0) = 100、r = 0、t = 100、係数 1 で u = v = 100
    const col = column(run([bin(3, 4, 0)], [batch(1, '1', { 3: '100' })], '1'), 4);
    const cell = cellOf(col, 1);
    expect([s(cell.q), s(cell.s), s(cell.r), s(cell.t), s(cell.v), s(col.w)]).toEqual([
      '100',
      '100',
      '0',
      '100',
      '100',
      '100',
    ]);
  });

  it('水の補正には計量値のない骨材を含めない', () => {
    // 細骨材: 計量値あり q = 103、g = 3 → s = 100、q − s = 3
    // 粗骨材: 計量値なし(補正に含めない)
    // 水: q = 50 → s = 50 + 3 = 53、r = 3
    const bins = [bin(2, 3, 0), bin(3, 4, 0), bin(4, 5, 0)];
    const result = run(
      bins,
      [batch(1, '1', { 2: '50', 3: '103', 4: null }, { 3: '3', 4: '10' })],
      '1',
    );
    const water = cellOf(column(result, 3), 1);
    expect([s(water.s), s(water.r)]).toEqual(['53', '3']);
    expectEmptyCell(cellOf(column(result, 8), 1));
  });

  it('補正の水は同じバッチの骨材だけを使う(バッチごとに別の表面水率)', () => {
    // バッチ 1: g = 3 → 骨材 q = 103、s = 100、補正 3 → 水 q = 50 → s = 53
    // バッチ 2: g = 0 → 骨材 q = 103、s = 103、補正 0 → 水 q = 50 → s = 50
    const bins = [bin(2, 3, 0), bin(3, 4, 0)];
    const result = run(
      bins,
      [
        batch(1, '1', { 2: '50', 3: '103' }, { 3: '3' }),
        batch(2, '1', { 2: '50', 3: '103' }, { 3: '0' }),
      ],
      '1',
    );
    const water = column(result, 3);
    expect([s(cellOf(water, 1).s), s(cellOf(water, 2).s)]).toEqual(['53', '50']);
  });
});

describe('calculateBackward: 丸め', () => {
  it('t の x.5 は 0 から遠ざかる方向に丸める(正・負)', () => {
    // 係数 1、練量 1。q = 0.5 → t = 1、q = −0.5 → t = −1
    const bins = [bin(1, 1, 0)];
    const col = column(
      run(bins, [batch(1, '1', { 1: '0.5' }), batch(2, '1', { 1: '-0.5' })], '1'),
      0,
    );
    expect([s(cellOf(col, 1).t), s(cellOf(col, 2).t)]).toEqual(['1', '-1']);
  });

  it('v の x.5 は 0 から遠ざかる方向に丸める', () => {
    // 係数 2、練量 1、計量値 3 → q = 3、t = 3、u = 3 ÷ 2 = 1.5、v = 2、w = 2
    const col = column(run([bin(1, 1, 0)], [batch(1, '1', { 1: '3' })], '2'), 0);
    const cell = cellOf(col, 1);
    expect([s(cell.u), s(cell.v), s(col.w)]).toEqual(['1.5', '2', '2']);
  });

  it('途中の値 q は丸めない', () => {
    // q = 1 ÷ 3 = 0.3333…(28 桁)。t = Round(q, 0) = 0、u = 0、v = 0
    const col = column(run([bin(1, 1, 0)], [batch(1, '3', { 1: '1' })], '1'), 0);
    const cell = cellOf(col, 1);
    expect(s(cell.q)).toBe('0.3333333333333333333333333333');
    expect([s(cell.t), s(cell.u), s(cell.v)]).toEqual(['0', '0', '0']);
  });
});

describe('calculateBackward: 複数バッチの w', () => {
  it('練量で重み付けした平均を計量桁に丸める', () => {
    // 係数 1、セメント(計量桁 0)
    // バッチ 1: n = 1、計量値 10 → q = 10、v = 10
    // バッチ 2: n = 3、計量値 9 → q = 3、v = 3
    // w = Round((10 × 1 + 3 × 3) ÷ (1 + 3), 0) = Round(19 ÷ 4 = 4.75, 0) = 5(単純平均なら 6.5 → 7)
    const col = column(
      run([bin(1, 1, 0)], [batch(1, '1', { 1: '10' }), batch(2, '3', { 1: '9' })], '1'),
      0,
    );
    expect(s(col.w)).toBe('5');
  });

  it('w の平均は丸めた v を使う', () => {
    // 係数 1、計量桁 0。バッチ 1: n = 1、計量値 0.5 → q = 0.5、t = 1、v = 1
    // バッチ 2: n = 1、計量値 2 → v = 2。w = Round((1 + 2) ÷ 2 = 1.5, 0) = 2
    // (丸め前の 0.5 を使うと (0.5 + 2) ÷ 2 = 1.25 → 1)
    const col = column(
      run([bin(1, 1, 0)], [batch(1, '1', { 1: '0.5' }), batch(2, '1', { 1: '2' })], '1'),
      0,
    );
    expect(s(col.w)).toBe('2');
  });
});

describe('calculateBackward: 除外と空欄', () => {
  const bins = [bin(1, 1, 0)];

  it('練量が 0 以下・空のバッチは行が空欄で、w の平均から除く', () => {
    // 係数 1。バッチ 1: n = 2、計量値 20 → q = 10、v = 10
    // バッチ 2: n = 0、バッチ 3: n 空、バッチ 4: n = −1(計量値はすべて 999)→ 行は空欄
    // w = Round(10 × 2 ÷ 2, 0) = 10
    const col = column(
      run(
        bins,
        [
          batch(1, '2', { 1: '20' }),
          batch(2, '0', { 1: '999' }),
          batch(3, null, { 1: '999' }),
          batch(4, '-1', { 1: '999' }),
        ],
        '1',
      ),
      0,
    );
    expect(s(cellOf(col, 1).v)).toBe('10');
    for (const no of [2, 3, 4]) expectEmptyCell(cellOf(col, no));
    expect(s(col.w)).toBe('10');
  });

  it('計量値が空(空文字・空白だけを含む)のバッチは行が空欄で、w の平均から除く', () => {
    // 係数 1。バッチ 1: n = 1、計量値 8 → v = 8。バッチ 2: 計量値なし、バッチ 3: 空白だけ、バッチ 4: 明細なし
    // w = 8
    const col = column(
      run(
        bins,
        [
          batch(1, '1', { 1: '8' }),
          batch(2, '1', { 1: null }),
          batch(3, '1', { 1: '  ' }),
          batch(4, '1', {}),
        ],
        '1',
      ),
      0,
    );
    for (const no of [2, 3, 4]) expectEmptyCell(cellOf(col, no));
    expect(s(col.w)).toBe('8');
  });

  it('計量値が 0 のバッチは値のあるバッチとして扱う', () => {
    // 係数 1。バッチ 1: n = 1、計量値 0 → q = 0、v = 0。バッチ 2: n = 1、計量値 4 → v = 4
    // w = Round((0 + 4) ÷ 2, 0) = 2
    const col = column(run(bins, [batch(1, '1', { 1: '0' }), batch(2, '1', { 1: '4' })], '1'), 0);
    expect(s(cellOf(col, 1).v)).toBe('0');
    expect(s(col.w)).toBe('2');
  });

  it('値のあるバッチが 0 件なら w は空欄', () => {
    const col = column(run(bins, [batch(1, '1', { 1: null }), batch(2, '0', { 1: '5' })], '1'), 0);
    expect(col.w).toBeNull();
    expectEmptyCell(cellOf(col, 1));
    expectEmptyCell(cellOf(col, 2));
  });

  it('バッチが 0 件なら batches は空で w は空欄', () => {
    const col = column(run(bins, [], '1'), 0);
    expect(col.batches).toEqual({});
    expect(col.w).toBeNull();
  });

  it.each([
    ['空', null],
    ['0', '0'],
    ['負', '-1'],
  ])('容積割増が %s のときは全列が空欄になる', (_label, factor) => {
    const result = run(
      [bin(1, 1, 0), bin(2, 3, 0), bin(3, 4, 0)],
      [batch(1, '1', { 1: '10', 2: '10', 3: '10' })],
      factor,
    );
    expect(result.columns.map((c) => c.index)).toEqual([0, 3, 4]);
    for (const col of result.columns) {
      expect(col.w).toBeNull();
      expectEmptyCell(cellOf(col, 1));
    }
  });
});

describe('calculateBackward: 不正な値', () => {
  it('数値として読めない計量値は例外を投げる(握りつぶさない)', () => {
    expect(() => run([bin(1, 1, 0)], [batch(1, '1', { 1: 'abc' })], '1')).toThrow();
  });
});
