import { describe, expect, it } from 'vitest';
import { assignColumns } from './columns';
import { calculateJudge } from './judge';
import type { DecimalText } from '@/domain/numeric/decimal';
import type {
  BatchInput,
  BinInfo,
  GosaDigits,
  JudgeColumn,
  JudgeResult,
  JudgeSettings,
  TicketHeader,
  TicketInput,
} from './types';

const t = (text: string): DecimalText => text as DecimalText;

// 手で作った入力だけで、設定値計・計量値計・〔A〕〔B〕・差・合否の式と丸め位置を確かめる。期待値はすべて手計算。
// 列の位置: セメント 0、混和材 1・2、水 3、細骨材 4・5・6(計 7)、粗骨材 8・9・10(計 11)、混和剤 12・13・14。

const BIN_CEMENT = 1;
const BIN_ADMIXTURE = 2;
const BIN_WATER = 3;
const BIN_FINE_A = 4;
const BIN_FINE_B = 5;
const BIN_COARSE = 6;
const BIN_AGENT = 7;

function bin(binNo: number, materialKind: number, decimals: number): BinInfo {
  return { binNo, materialKind, symbol: `B${binNo}`, decimals, isActive: true };
}

const BINS: readonly BinInfo[] = [
  bin(BIN_CEMENT, 1, 1),
  bin(BIN_ADMIXTURE, 2, 1),
  bin(BIN_WATER, 3, 1),
  bin(BIN_FINE_A, 4, 1),
  bin(BIN_FINE_B, 4, 1),
  bin(BIN_COARSE, 5, 1),
  bin(BIN_AGENT, 6, 1),
];

function header(produced: string | null, factor: string | null): TicketHeader {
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
    producedQuantity: produced === null ? null : t(produced),
    volumeFactor: factor === null ? null : t(factor),
  };
}

/** [ビン番号, 設定値, 計量値](null は空欄)。 */
type Row = readonly [number, string | null, string | null];

function batch(batchNo: number, rows: readonly Row[]): BatchInput {
  return {
    batchNo,
    weighTime: null,
    volume: t('1'),
    details: rows.map(([binNo, set, meas]) => ({
      binNo,
      setValue: set === null ? null : t(set),
      measuredValue: meas === null ? null : t(meas),
      surfaceWaterRate: null,
    })),
  };
}

function ticket(
  batches: readonly BatchInput[],
  produced: string | null = '1',
  factor: string | null = '1',
): TicketInput {
  return {
    header: header(produced, factor),
    bins: BINS,
    plannedAmounts: {},
    instructedAmounts: {},
    batches,
  };
}

function settings(
  gosaDigits: GosaDigits,
  kijun: Partial<Record<1 | 2 | 3 | 4 | 5 | 6, string>> = {},
): JudgeSettings {
  const k = (kind: 1 | 2 | 3 | 4 | 5 | 6): DecimalText => t(kijun[kind] ?? '100');
  return {
    kijunByKind: { 1: k(1), 2: k(2), 3: k(3), 4: k(4), 5: k(5), 6: k(6) },
    gosaDigits,
  };
}

function judge(input: TicketInput, s: JudgeSettings): JudgeResult {
  return calculateJudge(input, assignColumns(input), s);
}

function column(result: JudgeResult, index: number): JudgeColumn {
  const found = result.columns.find((c) => c.index === index);
  if (found === undefined) throw new Error(`列 ${index} がありません`);
  return found;
}

const text = (value: { toString(): string } | null): string | null =>
  value === null ? null : value.toString();

/** セメント 1 列だけの伝票で、設定値 set・計量値 meas(割る数 1)の差を求める。 */
function cementDiff(
  set: string,
  meas: string | null,
  s: JudgeSettings,
): { column: JudgeColumn; result: JudgeResult } {
  const result = judge(ticket([batch(1, [[BIN_CEMENT, set, meas]])]), s);
  return { column: column(result, 0), result };
}

describe('calculateJudge: 設定値計・計量値計・〔A〕〔B〕(9.1、9.2、6.9)', () => {
  it('バッチをまたいで合計し、割る数で割って計量桁+1 桁に丸める', () => {
    // 設定値計 = 100.0 + 200.0 = 300.0、計量値計 = 99.5 + 201.0 = 300.5。割る数 = 2 × 1 = 2
    // A = 300.0 ÷ 2 = 150(計量桁 1 +1 = 2 桁)、B = 300.5 ÷ 2 = 150.25
    const input = ticket(
      [batch(1, [[BIN_CEMENT, '100.0', '99.5']]), batch(2, [[BIN_CEMENT, '200.0', '201.0']])],
      '2',
      '1',
    );
    const col = column(judge(input, settings(1)), 0);
    expect(text(col.setTotal)).toBe('300');
    expect(text(col.measuredTotal)).toBe('300.5');
    expect(text(col.a)).toBe('150');
    expect(text(col.b)).toBe('150.25');
    expect(col.kijun).toBe('100');
  });

  it('割る数は製造量 × 容積割増。割り切れないときは計量桁+1 桁へ丸める', () => {
    // 設定値計 10.0、計量値計 10.0。割る数 = 3 × 1.5 = 4.5。10 ÷ 4.5 = 2.2222... → 2.22
    const input = ticket([batch(1, [[BIN_CEMENT, '10.0', '10.0']])], '3', '1.5');
    const col = column(judge(input, settings(1)), 0);
    expect(text(col.a)).toBe('2.22');
    expect(text(col.b)).toBe('2.22');
  });

  it('〔A〕〔B〕の丸めは 0 から遠ざかる(x.5 を切り上げる)', () => {
    // 設定値計 0.125 ÷ 1 = 0.125 → 2 桁で 0.13。計量値計 -0.125 → -0.13
    const col = cementDiff('0.125', '-0.125', settings(1)).column;
    expect(text(col.a)).toBe('0.13');
    expect(text(col.b)).toBe('-0.13');
  });

  it('練量が使えないバッチの値も合計に含める(練量の条件は掛けない)', () => {
    // 練量が空のバッチ 2 の 50.0 / 49.0 も足す。設定値計 = 100.0 + 50.0 = 150.0、計量値計 = 100.0 + 49.0 = 149.0
    const noVolume: BatchInput = {
      ...batch(2, [[BIN_CEMENT, '50.0', '49.0']]),
      volume: null,
    };
    const input = ticket([batch(1, [[BIN_CEMENT, '100.0', '100.0']]), noVolume]);
    const col = column(judge(input, settings(1)), 0);
    expect(text(col.setTotal)).toBe('150');
    expect(text(col.measuredTotal)).toBe('149');
  });

  it('値のあるバッチだけを合計し、バッチごとの計量値を持つ', () => {
    // バッチ 1 は計量値なし、バッチ 2 だけ 8.0。計量値計 = 8.0。設定値計 = 10.0 + 10.0 = 20.0
    const input = ticket([
      batch(1, [[BIN_CEMENT, '10.0', null]]),
      batch(2, [[BIN_CEMENT, '10.0', '8.0']]),
    ]);
    const col = column(judge(input, settings(1)), 0);
    expect(text(col.setTotal)).toBe('20');
    expect(text(col.measuredTotal)).toBe('8');
    expect(col.batches[1]?.n).toBeNull();
    expect(text(col.batches[2]?.n ?? null)).toBe('8');
  });

  it('どのバッチにも計量値がない列は、計量値計・〔B〕・差・合否が空', () => {
    const { column: col, result } = cementDiff('10.0', null, settings(1));
    expect(text(col.setTotal)).toBe('10');
    expect(col.measuredTotal).toBeNull();
    expect(text(col.a)).toBe('10');
    expect(col.b).toBeNull();
    expect(col.diff).toBeNull();
    expect(col.pass).toBeNull();
    expect(result.verdict).toBe('none');
  });

  it('どのバッチにも設定値がない列は、設定値計・〔A〕・差・合否が空', () => {
    const { column: col } = cementDiff('', '5.0', settings(1));
    expect(col.setTotal).toBeNull();
    expect(col.a).toBeNull();
    expect(text(col.b)).toBe('5');
    expect(col.diff).toBeNull();
    expect(col.pass).toBeNull();
  });

  it('割る数が空(製造量なし)なら〔A〕〔B〕・差・合否が空。設定値計・計量値計は出す(6.4)', () => {
    const input = ticket([batch(1, [[BIN_CEMENT, '10.0', '10.0']])], null, '1');
    const result = judge(input, settings(1));
    const col = column(result, 0);
    expect(text(col.setTotal)).toBe('10');
    expect(col.a).toBeNull();
    expect(col.b).toBeNull();
    expect(col.diff).toBeNull();
    expect(col.pass).toBeNull();
    expect(result.verdict).toBe('none');
  });

  it('割る数が 0 以下(容積割増 0)でも〔A〕〔B〕は空', () => {
    const input = ticket([batch(1, [[BIN_CEMENT, '10.0', '10.0']])], '1', '0');
    const col = column(judge(input, settings(1)), 0);
    expect(col.a).toBeNull();
    expect(col.b).toBeNull();
  });
});

describe('calculateJudge: 差の丸めと空欄(9.4、9.5)', () => {
  it('差 = (B−A)÷A×100 を差の桁へ丸める(桁 0・1・2)', () => {
    // A = 300.0 ÷ 2 = 150、B = 300.5 ÷ 2 = 150.25。差 = 0.25 ÷ 150 × 100 = 0.16666...
    const input = ticket([batch(1, [[BIN_CEMENT, '300.0', '300.5']])], '2', '1');
    expect(text(column(judge(input, settings(0)), 0).diff)).toBe('0');
    expect(text(column(judge(input, settings(1)), 0).diff)).toBe('0.2');
    expect(text(column(judge(input, settings(2)), 0).diff)).toBe('0.17');
  });

  it('x.5 は 0 から遠ざかる(正は上へ、負は下へ)', () => {
    // A = 200、B = 201 → 差 0.5 → 桁 0 で 1。B = 199 → -0.5 → -1
    expect(text(cementDiff('200', '201', settings(0)).column.diff)).toBe('1');
    expect(text(cementDiff('200', '199', settings(0)).column.diff)).toBe('-1');
    // B = 200.01 → 0.005 → 桁 2 で 0.01。B = 199.99 → -0.005 → -0.01
    expect(text(cementDiff('200', '200.01', settings(2)).column.diff)).toBe('0.01');
    expect(text(cementDiff('200', '199.99', settings(2)).column.diff)).toBe('-0.01');
  });

  it('丸めた後の A・B から差を求める(丸め前の値では差が変わる)', () => {
    // 設定値計 100.004 → A = 100(2 桁)、計量値計 100.006 → B = 100.01(2 桁)。差 = 0.01 ÷ 100 × 100 = 0.01
    // 丸め前の値なら (100.006 − 100.004) ÷ 100.004 × 100 = 0.002 → 桁 2 で 0
    expect(text(cementDiff('100.004', '100.006', settings(2)).column.diff)).toBe('0.01');
  });

  it('丸めて 0 になる負の差は -0 ではなく 0', () => {
    // A = 200、B = 199.99 → -0.005。桁 1 で丸めると -0.0 → 0(符号なし)
    const diff = cementDiff('200', '199.99', settings(1)).column.diff;
    expect(text(diff)).toBe('0');
    expect(diff?.isNegative()).toBe(false);
  });

  it('A が 0 のときは差を計算しない', () => {
    const { column: col, result } = cementDiff('0', '5.0', settings(1));
    expect(text(col.a)).toBe('0');
    expect(text(col.b)).toBe('5');
    expect(col.diff).toBeNull();
    expect(col.pass).toBeNull();
    expect(result.verdict).toBe('none');
  });

  it('A が丸めて 0 になるときも差を計算しない', () => {
    // 設定値計 0.004 → A = 0.00(2 桁)。丸めた後の A が 0
    const col = cementDiff('0.004', '5.0', settings(1)).column;
    expect(text(col.a)).toBe('0');
    expect(col.diff).toBeNull();
  });
});

describe('calculateJudge: 合否(9.7、9.8、9.9)', () => {
  it('基準ちょうどは合格(上側・下側)', () => {
    // 基準 1。A = 100、B = 101 → +1 合格、B = 99 → -1 合格
    const s = settings(0, { 1: '1' });
    const upper = cementDiff('100', '101', s);
    expect(text(upper.column.diff)).toBe('1');
    expect(upper.column.pass).toBe(true);
    expect(cementDiff('100', '99', s).column.pass).toBe(true);
  });

  it('基準を超えると不合格(上側・下側)', () => {
    // 基準 1、桁 1。B = 101.5 → +1.5、B = 98.5 → -1.5
    const s = settings(1, { 1: '1' });
    const upper = cementDiff('100', '101.5', s);
    expect(text(upper.column.diff)).toBe('1.5');
    expect(upper.column.pass).toBe(false);
    expect(cementDiff('100', '98.5', s).column.pass).toBe(false);
  });

  it('合否は丸めた後の差で判定する(丸め前なら不合格になる差が、丸めて基準内になる)', () => {
    // 基準 1、差の桁 0、A = 200、B = 202.9。丸め前の差 = 2.9 ÷ 200 × 100 = 1.45 → 丸めて 1 → 合格
    // (丸め前の 1.45 で判定すると基準 1 を超えて不合格になる)
    const s = settings(0, { 1: '1' });
    const rounded = cementDiff('200', '202.9', s).column;
    expect(text(rounded.diff)).toBe('1');
    expect(rounded.pass).toBe(true);
  });

  it('合否は丸めた後の差で判定する(丸め前なら合格になる差が、丸めて基準を超える)', () => {
    // 基準 1.6、差の桁 0、A = 200、B = 203.1。丸め前の差 = 3.1 ÷ 200 × 100 = 1.55 → 丸めて 2 → 不合格
    // (丸め前の 1.55 で判定すると基準 1.6 以内で合格になる)
    const up = cementDiff('200', '203.1', settings(0, { 1: '1.6' })).column;
    expect(text(up.diff)).toBe('2');
    expect(up.pass).toBe(false);
    // 基準 1.5、B = 203.1 は丸め前(1.55)でも丸め後(2)でも不合格
    expect(cementDiff('200', '203.1', settings(0, { 1: '1.5' })).column.pass).toBe(false);
  });

  it('骨材の計の合否も丸めた後の差で判定する', () => {
    // 細骨材 2 列とも A = 100、B = 101.45。計の A = 200、B = 202.9。差 = 1.45 → 桁 0 で 1
    // 基準 1 → 合格(丸め前の 1.45 なら不合格)。B = 101.55(計 203.1、丸め前 1.55 → 2)、基準 1.6 → 不合格(丸め前なら合格)
    const fine = (meas: string): TicketInput =>
      ticket([
        batch(1, [
          [BIN_FINE_A, '100', meas],
          [BIN_FINE_B, '100', meas],
        ]),
      ]);
    const down = judge(fine('101.45'), settings(0, { 4: '1' })).aggregates[0];
    expect(text(down?.diff ?? null)).toBe('1');
    expect(down?.pass).toBe(true);
    const up = judge(fine('101.55'), settings(0, { 4: '1.6' })).aggregates[0];
    expect(text(up?.diff ?? null)).toBe('2');
    expect(up?.pass).toBe(false);
  });

  it('基準 0 でも判定する(差が 0 なら合格、0 でなければ不合格)', () => {
    const s = settings(2, { 1: '0' });
    expect(cementDiff('100', '100', s).column.pass).toBe(true);
    expect(cementDiff('100', '100.01', s).column.pass).toBe(false);
  });

  it('差が空欄なら合否は空', () => {
    expect(cementDiff('100', null, settings(1)).column.pass).toBeNull();
  });

  it('基準は材料区分から引く(混和材 2・水 3・混和剤 6)', () => {
    // 3 列とも A = 100、B = 101.5(差 1.5)。基準: 混和材 2 → 不合格、水 3 → 合格(基準 2)、混和剤 6 → 不合格(基準 1)
    const input = ticket([
      batch(1, [
        [BIN_ADMIXTURE, '100', '101.5'],
        [BIN_WATER, '100', '101.5'],
        [BIN_AGENT, '100', '101.5'],
      ]),
    ]);
    const result = judge(input, settings(1, { 1: '9', 2: '1', 3: '2', 6: '1' }));
    expect(column(result, 1).pass).toBe(false);
    expect(column(result, 1).kijun).toBe('1');
    expect(column(result, 3).pass).toBe(true);
    expect(column(result, 3).kijun).toBe('2');
    expect(column(result, 12).pass).toBe(false);
    expect(column(result, 12).kijun).toBe('1');
  });
});

describe('calculateJudge: 骨材の計の列(9.3、9.6)', () => {
  const twoFine = (set: string, meas: string, produced = '3'): TicketInput =>
    ticket(
      [
        batch(1, [
          [BIN_FINE_A, set, meas],
          [BIN_FINE_B, set, meas],
        ]),
      ],
      produced,
      '1',
    );

  it('計の〔A〕〔B〕は、個別列の丸めた後の値の合計(丸め前の合計ではない)', () => {
    // 各列: 設定値計 300.1 ÷ 3 = 100.0333... → 100.03、計量値計 300.2 ÷ 3 = 100.0666... → 100.07
    // 丸めた後の合計: A = 100.03 + 100.03 = 200.06、B = 100.07 + 100.07 = 200.14
    // (丸め前の合計なら A = 200.0666... → 200.07、B = 200.1333... → 200.13 で食い違う)
    const result = judge(twoFine('300.1', '300.2'), settings(2));
    expect(text(column(result, 4).a)).toBe('100.03');
    expect(text(column(result, 4).b)).toBe('100.07');
    const aggregate = result.aggregates[0];
    expect(aggregate?.kind).toBe(4);
    expect(text(aggregate?.a ?? null)).toBe('200.06');
    expect(text(aggregate?.b ?? null)).toBe('200.14');
    // 差 = (200.14 − 200.06) ÷ 200.06 × 100 = 0.039988... → 桁 2 で 0.04
    expect(text(aggregate?.diff ?? null)).toBe('0.04');
  });

  it('個別の骨材列は〔A〕〔B〕を持つが、差・合否・基準は持たない', () => {
    const result = judge(twoFine('300.1', '300.2'), settings(2));
    for (const index of [4, 5]) {
      const col = column(result, index);
      expect(col.a).not.toBeNull();
      expect(col.diff).toBeNull();
      expect(col.pass).toBeNull();
      expect(col.kijun).toBeNull();
    }
  });

  it('計の基準は骨材の区分(細骨材 4、粗骨材 5)から引き、幅は使われている個別列の数', () => {
    const input = ticket([
      batch(1, [
        [BIN_FINE_A, '100', '100'],
        [BIN_FINE_B, '100', '100'],
        [BIN_COARSE, '100', '100'],
      ]),
    ]);
    const result = judge(input, settings(1, { 4: '3', 5: '5' }));
    expect(result.aggregates.map((a) => [a.kind, a.kijun, a.width])).toEqual([
      [4, '3', 2],
      [5, '5', 1],
    ]);
  });

  it('使われていない骨材区分は計に出さない', () => {
    const result = judge(ticket([batch(1, [[BIN_CEMENT, '100', '100']])]), settings(1));
    expect(result.aggregates).toEqual([]);
  });

  it('値のない個別列は合計から除き、すべて値がなければ計は空', () => {
    // 細骨材 2 列のうち B 列は計量値なし。B の計 = A 列の B だけ。両方なしなら計の B は空
    const partial = ticket([
      batch(1, [
        [BIN_FINE_A, '100', '100'],
        [BIN_FINE_B, '100', null],
      ]),
    ]);
    const a = judge(partial, settings(1)).aggregates[0];
    expect(text(a?.a ?? null)).toBe('200');
    expect(text(a?.b ?? null)).toBe('100');

    const none = ticket([
      batch(1, [
        [BIN_FINE_A, '100', null],
        [BIN_FINE_B, '100', null],
      ]),
    ]);
    const empty = judge(none, settings(1)).aggregates[0];
    expect(text(empty?.a ?? null)).toBe('200');
    expect(empty?.b).toBeNull();
    expect(empty?.diff).toBeNull();
    expect(empty?.pass).toBeNull();
  });

  it('計の差は丸めた後の計の〔A〕〔B〕で求め、基準ちょうどは合格・超えると不合格', () => {
    // 2 列とも A = 100、B = 101(割る数 1)。計の A = 200、B = 202。差 = 1% 。基準 1 → 合格、0.5 → 不合格
    const input = twoFine('100', '101', '1');
    const ok = judge(input, settings(1, { 4: '1' })).aggregates[0];
    expect(text(ok?.diff ?? null)).toBe('1');
    expect(ok?.pass).toBe(true);
    const ng = judge(input, settings(1, { 4: '0.5' })).aggregates[0];
    expect(ng?.pass).toBe(false);
  });

  it('割る数が空なら計の〔A〕〔B〕・差・合否も空', () => {
    const input = ticket(
      [
        batch(1, [
          [BIN_FINE_A, '100', '100'],
          [BIN_FINE_B, '100', '100'],
        ]),
      ],
      null,
      '1',
    );
    const a = judge(input, settings(1)).aggregates[0];
    expect(a?.a).toBeNull();
    expect(a?.b).toBeNull();
    expect(a?.diff).toBeNull();
    expect(a?.pass).toBeNull();
  });
});

describe('calculateJudge: 伝票全体の合否(11.2)', () => {
  it('すべて合格なら pass', () => {
    const input = ticket([
      batch(1, [
        [BIN_CEMENT, '100', '100'],
        [BIN_WATER, '100', '100'],
      ]),
    ]);
    expect(judge(input, settings(1)).verdict).toBe('pass');
  });

  it('1 列でも不合格なら fail', () => {
    const input = ticket([
      batch(1, [
        [BIN_CEMENT, '100', '100'],
        [BIN_WATER, '100', '150'],
      ]),
    ]);
    expect(judge(input, settings(1, { 3: '5' })).verdict).toBe('fail');
  });

  it('計の列だけが不合格でも fail', () => {
    // セメントは合格。細骨材 2 列は差 1% で、計の基準 0.5 を超える
    const input = ticket([
      batch(1, [
        [BIN_CEMENT, '100', '100'],
        [BIN_FINE_A, '100', '101'],
        [BIN_FINE_B, '100', '101'],
      ]),
    ]);
    const result = judge(input, settings(1, { 4: '0.5' }));
    expect(column(result, 0).pass).toBe(true);
    expect(result.verdict).toBe('fail');
  });

  it('骨材の個別列だけでは判定がなく none(計の列が判定する)', () => {
    // 割る数が空のとき、判定のある列は 0 件
    const input = ticket([batch(1, [[BIN_FINE_A, '100', '100']])], null, '1');
    expect(judge(input, settings(1)).verdict).toBe('none');
  });

  it('使われている列が 0 件なら none', () => {
    const result = judge(ticket([]), settings(1));
    expect(result.columns).toEqual([]);
    expect(result.aggregates).toEqual([]);
    expect(result.verdict).toBe('none');
  });

  it('判定のある列が 1 つでも差が空の列は判定に数えない(他が合格なら pass)', () => {
    const input = ticket([
      batch(1, [
        [BIN_CEMENT, '100', '100'],
        [BIN_WATER, '100', null],
      ]),
    ]);
    expect(judge(input, settings(1)).verdict).toBe('pass');
  });
});

describe('calculateJudge: 入力の検証', () => {
  it('数値として読めない計量値は例外にする(呼び出し側が伝票単位で捕まえる)', () => {
    const input = ticket([batch(1, [[BIN_CEMENT, '100', 'abc']])]);
    expect(() => judge(input, settings(1))).toThrow();
  });
});
