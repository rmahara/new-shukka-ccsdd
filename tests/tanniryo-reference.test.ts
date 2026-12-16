/*
 * 単位量計算の別実装(tanniryo-reference)のテスト。
 * 期待値はすべて手計算した値を直書きしている(計算ロジックを再利用して作らない)。
 */
import { describe, expect, it } from 'vitest';
import type {
  BatchInput,
  BinInfo,
  JudgeSettings,
  TicketHeader,
  TicketInput,
} from '@/domain/tanniryo/types';
import { calculateReference, type ReferenceResult } from './tanniryo-reference';

type DecimalText = NonNullable<TicketHeader['volumeFactor']>;
const dt = (text: string): DecimalText => text as DecimalText;
const dtOrNull = (text: string | null): DecimalText | null => (text === null ? null : dt(text));

function bin(binNo: number, materialKind: number, decimals: number, isActive = true): BinInfo {
  return { binNo, materialKind, symbol: null, decimals, isActive };
}

type DetailSeed = readonly [
  binNo: number,
  set: string | null,
  measured: string | null,
  rate?: string,
];

function batch(batchNo: number, volume: string | null, seeds: readonly DetailSeed[]): BatchInput {
  return {
    batchNo,
    weighTime: null,
    volume: dtOrNull(volume),
    details: seeds.map(([binNo, set, measured, rate]) => ({
      binNo,
      setValue: dtOrNull(set),
      measuredValue: dtOrNull(measured),
      surfaceWaterRate: dtOrNull(rate ?? null),
    })),
  };
}

function toRecord(values: Readonly<Record<number, string>>): Record<number, DecimalText> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [Number(k), dt(v)]));
}

interface TicketSeed {
  readonly produced: string | null;
  readonly factor: string | null;
  readonly bins: readonly BinInfo[];
  readonly planned: Readonly<Record<number, string>>;
  readonly instructed?: Readonly<Record<number, string>>;
  readonly batches: readonly BatchInput[];
}

function ticket(seed: TicketSeed): TicketInput {
  return {
    header: {
      shipDate: '2026-01-01',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 1,
      contractorName: '施工者',
      siteName: '現場',
      mixNo: 'M1',
      callName: '呼び方',
      vehicleNo: '1',
      departureTime: null,
      producedQuantity: dtOrNull(seed.produced),
      volumeFactor: dtOrNull(seed.factor),
    },
    bins: seed.bins,
    plannedAmounts: toRecord(seed.planned),
    instructedAmounts: toRecord(seed.instructed ?? {}),
    batches: seed.batches,
  };
}

function settings(
  kijun: readonly [string, string, string, string, string, string],
  gosaDigits: 0 | 1 | 2,
): JudgeSettings {
  return {
    kijunByKind: {
      1: dt(kijun[0]),
      2: dt(kijun[1]),
      3: dt(kijun[2]),
      4: dt(kijun[3]),
      5: dt(kijun[4]),
      6: dt(kijun[5]),
    },
    gosaDigits,
  };
}

/** 列ごとの期待値。文字列は列単位の行、配列はバッチ順の行(空文字は空欄)。 */
type ColumnSpec = Readonly<Record<string, string | readonly string[]>>;

function expectedCells(
  spec: Readonly<Record<number, ColumnSpec>>,
  batchNos: readonly number[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [col, rows] of Object.entries(spec)) {
    for (const [rowId, value] of Object.entries(rows)) {
      if (typeof value === 'string') {
        if (value !== '') out[`${rowId}|-|${col}`] = value;
        continue;
      }
      value.forEach((text, i) => {
        if (text !== '') out[`${rowId}|${batchNos[i]}|${col}`] = text;
      });
    }
  }
  return out;
}

const actualCells = (result: ReferenceResult): Record<string, string> =>
  Object.fromEntries(result.cells);

describe('tanniryo-reference: 標準的な伝票(2 バッチ・骨材の表面水補正あり)', () => {
  /*
   * 製造量 2.00、容積割増 1.050(w)、割る数 w0 = 2.00 × 1.050 = 2.1。差の桁 1。
   * ビン: 1 セメント(桁 0)→列 0、2 水(桁 0)→列 3、3 細骨材(桁 0)→列 4、4 粗骨材(桁 0)→列 8、5 混和剤(桁 2)→列 12。
   * 配合計画値 c: 300 / 160 / 800 / 1000 / 3.00。出荷指示値 d: セメント 310、細骨材 790(ほかは c)。
   * バッチ 1 は練量 1.20(表面水率 細骨材 3.0・粗骨材 1.0)、バッチ 2 は練量 0.80(細骨材 4.0・粗骨材 空欄=0)。
   *
   * 【順算】e = d × 1.05、f = Round(e, 桁)
   *  セメント e=325.5 → f=326(0.5 は切り上げ)、水 e=168.0 f=168、細骨材 e=829.5 f=830、粗骨材 e=1050 f=1050、混和剤 e=3.15 f=3.15
   *  バッチ 1(n=1.2):
   *   セメント j=326×1.2=391.2 k=391 m=391/1.2/1.05=391/1.26=310.317→310.3
   *   細骨材 i=830×1.03=854.9 h=24.9 j=854.9×1.2=1025.88 k=1026 m=1026/1.26=814.2857→814.3
   *   粗骨材 i=1050×1.01=1060.5 h=10.5 j=1272.6 k=1273 m=1273/1.26=1010.317→1010.3
   *   水 補正=830×0.03+1050×0.01=24.9+10.5=35.4 i=168−35.4=132.6 h=−35.4 j=132.6×1.2=159.12 k=159 m=159/1.26=126.19→126.2
   *   混和剤 j=3.15×1.2=3.78 k=3.78 m=3.78/1.26=3.000
   *  バッチ 2(n=0.8、割る数 0.84):
   *   セメント j=326×0.8=260.8 k=261 m=261/0.84=310.714→310.7
   *   細骨材 i=830×1.04=863.2 h=33.2 j=690.56 k=691 m=691/0.84=822.619→822.6
   *   粗骨材 i=1050 h=0 j=840 k=840 m=1000.0
   *   水 補正=830×0.04=33.2 i=168−33.2=134.8 h=−33.2 j=134.8×0.8=107.84 k=108 m=108/0.84=128.571→128.6
   *   混和剤 j=3.15×0.8=2.52 k=2.52 m=3.000
   *
   * 【判定】設定値計(バッチ合計)/計量値計
   *  セメント 設定 391+261=652、計量 394+260=654。A=652/2.1=310.476→310.5、B=654/2.1=311.43→311.4、差=0.9/310.5×100=0.2899→+0.3%
   *  水 設定 159+108=267、計量 160+108=268。A=127.14→127.1、B=127.62→127.6、差=0.5/127.1×100=0.393→+0.4%(基準 0.50 → 合格)
   *  細骨材 設定 1026+691=1717、計量 1020+690=1710。A=817.62→817.6、B=814.29→814.3
   *  粗骨材 設定 1273+840=2113、計量 1270+840=2110。A=1006.19→1006.2、B=1004.76→1004.8
   *  細骨材計(個別 A の合計)A=817.6 B=814.3 差=−3.3/817.6×100=−0.4036→−0.4%(基準 1.5)
   *  粗骨材計 A=1006.2 B=1004.8 差=−1.4/1006.2×100=−0.1391→−0.1%(基準 2.5)
   *  混和剤 設定 3.78+2.52=6.30、計量 3.80+2.50=6.30。A=B=6.30/2.1=3.000、差 0(桁 1 → 0.0%)
   *
   * 【逆算】q=計量値/n、骨材 s=q/(1+g/100)、水 s=q+Σ骨材(q−s)、t=Round(s か q, 桁)、u=t/1.05、v=Round(u, 桁)
   *  セメント q=394/1.2=328.3333 t=328 u=312.3810 v=312 / q=260/0.8=325 t=325 u=309.5238 v=310
   *   w=Round((312×1.2+310×0.8)/2, 0)=Round(622.4/2)=Round(311.2)=311
   *  細骨材 q=1020/1.2=850 s=850/1.03=825.2427 r=−24.7573 t=825 u=785.7143 v=786
   *         q=690/0.8=862.5 s=862.5/1.04=829.3269 r=−33.1731 t=829 u=789.5238 v=790
   *   w=Round((786×1.2+790×0.8)/2)=Round(1575.2/2)=Round(787.6)=788
   *  粗骨材 q=1270/1.2=1058.3333 s=1058.3333/1.01=1047.8548 r=−10.4785 t=1048 u=998.0952 v=998
   *         q=840/0.8=1050 s=1050 r=0 t=1050 u=1000 v=1000   w=Round((998×1.2+1000×0.8)/2)=Round(998.8)=999
   *  水 b1: q=160/1.2=133.3333 Σ(q−s)=24.7573+10.4785=35.2358 s=168.5692 r=35.2358 t=169 u=160.9524 v=161
   *     b2: q=108/0.8=135 Σ(q−s)=33.1731 s=168.1731 r=33.1731 t=168 u=160.0000 v=160
   *   w=Round((161×1.2+160×0.8)/2)=Round(321.2/2)=Round(160.6)=161
   *  混和剤 q=3.80/1.2=3.1667 t=3.17 u=3.0190 v=3.02 / q=2.50/0.8=3.125 t=3.13(0.005 は切り上げ) u=2.9810 v=2.98
   *   w=Round((3.02×1.2+2.98×0.8)/2, 2)=Round(6.008/2)=Round(3.004)=3.00
   */
  const input = ticket({
    produced: '2.00',
    factor: '1.050',
    bins: [bin(1, 1, 0), bin(2, 3, 0), bin(3, 4, 0), bin(4, 5, 0), bin(5, 6, 2)],
    planned: { 1: '300', 2: '160', 3: '800', 4: '1000', 5: '3.00' },
    instructed: { 1: '310', 3: '790' },
    batches: [
      batch(1, '1.20', [
        [1, '391', '394'],
        [2, '159', '160'],
        [3, '1026', '1020', '3.0'],
        [4, '1273', '1270', '1.0'],
        [5, '3.78', '3.80'],
      ]),
      batch(2, '0.80', [
        [1, '261', '260'],
        [2, '108', '108'],
        [3, '691', '690', '4.0'],
        [4, '840', '840'],
        [5, '2.52', '2.50'],
      ]),
    ],
  });
  const config = settings(['1', '1', '0.50', '1.5', '2.50', '3.0'], 1);

  it('順算・逆算・〔A〕〔B〕・差・合否・骨材の計・伝票の合否が手計算と一致する', () => {
    const result = calculateReference(input, config);

    const expected = expectedCells(
      {
        0: {
          c: '300',
          d: '310',
          f: '326',
          e: ['325.5000', '325.5000'],
          j: ['391.2000', '260.8000'],
          k: ['391', '261'],
          m: ['310.3', '310.7'],
          A: '310.5',
          n: ['394', '260'],
          p: '654',
          B: '311.4',
          diff: '+0.3%',
          kijun: '±1%',
          verdict: '合格',
          q: ['328.3333', '325.0000'],
          t: ['328', '325'],
          u: ['312.3810', '309.5238'],
          v: ['312', '310'],
          w: '311',
        },
        3: {
          c: '160',
          d: '160',
          f: '168',
          e: ['168.0000', '168.0000'],
          h: ['-35.4000', '-33.2000'],
          i: ['132.6000', '134.8000'],
          j: ['159.1200', '107.8400'],
          k: ['159', '108'],
          m: ['126.2', '128.6'],
          A: '127.1',
          n: ['160', '108'],
          p: '268',
          B: '127.6',
          diff: '+0.4%',
          kijun: '±0.5%',
          verdict: '合格',
          q: ['133.3333', '135.0000'],
          r: ['35.2358', '33.1731'],
          s: ['168.5692', '168.1731'],
          t: ['169', '168'],
          u: ['160.9524', '160.0000'],
          v: ['161', '160'],
          w: '161',
        },
        4: {
          c: '800',
          d: '790',
          f: '830',
          e: ['829.5000', '829.5000'],
          g: ['3.0', '4.0'],
          h: ['24.9000', '33.2000'],
          i: ['854.9000', '863.2000'],
          j: ['1025.8800', '690.5600'],
          k: ['1026', '691'],
          m: ['814.3', '822.6'],
          n: ['1020', '690'],
          p: '1710',
          q: ['850.0000', '862.5000'],
          r: ['-24.7573', '-33.1731'],
          s: ['825.2427', '829.3269'],
          t: ['825', '829'],
          u: ['785.7143', '789.5238'],
          v: ['786', '790'],
          w: '788',
        },
        7: { A: '817.6', B: '814.3', diff: '-0.4%', kijun: '±1.5%', verdict: '合格' },
        8: {
          c: '1000',
          d: '1000',
          f: '1050',
          e: ['1050.0000', '1050.0000'],
          g: ['1.0', '0.0'],
          h: ['10.5000', '0.0000'],
          i: ['1060.5000', '1050.0000'],
          j: ['1272.6000', '840.0000'],
          k: ['1273', '840'],
          m: ['1010.3', '1000.0'],
          n: ['1270', '840'],
          p: '2110',
          q: ['1058.3333', '1050.0000'],
          r: ['-10.4785', '0.0000'],
          s: ['1047.8548', '1050.0000'],
          t: ['1048', '1050'],
          u: ['998.0952', '1000.0000'],
          v: ['998', '1000'],
          w: '999',
        },
        11: { A: '1006.2', B: '1004.8', diff: '-0.1%', kijun: '±2.5%', verdict: '合格' },
        12: {
          c: '3.00',
          d: '3.00',
          f: '3.15',
          e: ['3.1500', '3.1500'],
          j: ['3.7800', '2.5200'],
          k: ['3.78', '2.52'],
          m: ['3.000', '3.000'],
          A: '3.000',
          n: ['3.80', '2.50'],
          p: '6.30',
          B: '3.000',
          diff: '0.0%',
          kijun: '±3%',
          verdict: '合格',
          q: ['3.1667', '3.1250'],
          t: ['3.17', '3.13'],
          u: ['3.0190', '2.9810'],
          v: ['3.02', '2.98'],
          w: '3.00',
        },
      },
      [1, 2],
    );

    expect(actualCells(result)).toEqual(expected);
    expect(result.warnings).toEqual([]);
    expect(result.verdict).toBe('pass');
  });
});

describe('tanniryo-reference: 判定の境界', () => {
  /*
   * 製造量 1.00 × 容積割増 1.000 → 割る数 1.0。練量 1.00 の 1 バッチ。差の桁 0。桁はすべて 0。
   *  セメント(列 0)設定 300 / 計量 303: A=300.0 B=303.0 差=3/300×100=+1% 基準 1 → ちょうど基準なので合格
   *  混和材(列 1)設定 1000 / 計量 999: A=1000.0 B=999.0 差=−1/1000×100=−0.1 → 桁 0 で −0 → 0%。基準 0 でも判定し合格
   *  水(列 3)設定 160 / 計量 164: A=160.0 B=164.0 差=4/160×100=2.5 → 3(四捨五入)→ +3%、基準 2 を超えるので不合格
   * 伝票全体は 1 つでも不合格があれば fail。
   */
  const input = ticket({
    produced: '1.00',
    factor: '1.000',
    bins: [bin(1, 1, 0), bin(2, 2, 0), bin(3, 3, 0)],
    planned: { 1: '300', 2: '1000', 3: '160' },
    batches: [
      batch(1, '1.00', [
        [1, '300', '303'],
        [2, '1000', '999'],
        [3, '160', '164'],
      ]),
    ],
  });
  const config = settings(['1', '0', '2', '1', '1', '1'], 0);

  it('差が基準ちょうどは合格、基準を超えると不合格、-0 は 0 で基準 0 でも判定する', () => {
    const result = calculateReference(input, config);
    const judgeRows = (col: number): ColumnSpec => {
      const out: Record<string, string> = {};
      for (const id of ['A', 'B', 'diff', 'kijun', 'verdict'] as const) {
        out[id] = result.cells.get(`${id}|-|${col}`) ?? '';
      }
      return out;
    };

    expect(judgeRows(0)).toEqual({
      A: '300.0',
      B: '303.0',
      diff: '+1%',
      kijun: '±1%',
      verdict: '合格',
    });
    expect(judgeRows(1)).toEqual({
      A: '1000.0',
      B: '999.0',
      diff: '0%',
      kijun: '±0%',
      verdict: '合格',
    });
    expect(judgeRows(3)).toEqual({
      A: '160.0',
      B: '164.0',
      diff: '+3%',
      kijun: '±2%',
      verdict: '不合格',
    });
    expect(result.verdict).toBe('fail');
  });
});

describe('tanniryo-reference: 空欄・対象外・あふれ', () => {
  /*
   * 製造量が空、容積割増 1.000(正)。ビン: 1 セメント / 2 セメント(あふれ) / 3 水(使用外) / 4 細骨材(配合になし・動荷重のみ)
   * / 6 区分 9(不正)/ 99(マスタにない)。配合計画値: 1=300, 2=250, 3=160, 6=50, 99=5。
   * バッチ 1: 練量 2.00、バッチ 2: 練量 0.00(使えない)、バッチ 3: 練量 空(使えない)。
   *
   * 警告(ビン番号順): 2 あふれ(区分 1)、3 対象外(使用外)、6 対象外(区分不正)、99 対象外(マスタなし)
   * 製造量が空なので〔A〕〔B〕・差・合否は空欄。使える差が無いので伝票全体は none。
   * 順算(容積割増は正なので計算する)セメント d=300 w=1.000: e=300 f=300、バッチ 1: j=300×2=600 k=600 m=600/2/1=300.0
   *  バッチ 2・3 は行が空欄。
   * 逆算 セメント バッチ 1: q=598/2=299 t=299 u=299/1=299 v=299。w=Round(299×2/2)=299(バッチ 2・3 は平均から除く)
   * 設定値計・計量値計は練量が使えないバッチの値も含める: 設定 600+10=610、計量 598+12=610 → p=610
   * 細骨材(指示値も計画値もない): 順算は空欄。逆算は計量値だけで計算: q=100/2=50(表面水率 空=0%)s=50 r=0 t=50 u=50 v=50 w=50
   *  計の列(7)は〔A〕〔B〕が空欄、基準は 1.5 と表示する。
   */
  const input = ticket({
    produced: null,
    factor: '1.000',
    bins: [bin(1, 1, 0), bin(2, 1, 0), bin(3, 3, 0, false), bin(4, 4, 0), bin(6, 9, 0)],
    planned: { 1: '300', 2: '250', 3: '160', 6: '50', 99: '5' },
    batches: [
      batch(1, '2.00', [
        [1, '600', '598'],
        [4, '90', '100'],
      ]),
      batch(2, '0.00', [[1, '10', '12']]),
      batch(3, null, [[1, null, null]]),
    ],
  });
  const config = settings(['1', '1', '1', '1.5', '1', '1'], 1);

  it('警告・空欄・使えないバッチの扱いが仕様の境界どおりになる', () => {
    const result = calculateReference(input, config);

    const expected = expectedCells(
      {
        0: {
          c: '300',
          d: '300',
          f: '300',
          e: ['300.0000', '', ''],
          j: ['600.0000', '', ''],
          k: ['600', '', ''],
          m: ['300.0', '', ''],
          n: ['598', '12', ''],
          p: '610',
          kijun: '±1%',
          q: ['299.0000', '', ''],
          t: ['299', '', ''],
          u: ['299.0000', '', ''],
          v: ['299', '', ''],
          w: '299',
        },
        4: {
          n: ['100', '', ''],
          p: '100',
          q: ['50.0000', '', ''],
          r: ['0.0000', '', ''],
          s: ['50.0000', '', ''],
          t: ['50', '', ''],
          u: ['50.0000', '', ''],
          v: ['50', '', ''],
          w: '50',
        },
        7: { kijun: '±1.5%' },
      },
      [1, 2, 3],
    );

    expect(actualCells(result)).toEqual(expected);
    expect(result.warnings).toEqual([
      { kind: 'overflow', binNo: 2, materialKind: 1 },
      { kind: 'excluded', binNo: 3, reason: 'inactive' },
      { kind: 'excluded', binNo: 6, reason: 'invalidKind' },
      { kind: 'excluded', binNo: 99, reason: 'unknown' },
    ]);
    expect(result.verdict).toBe('none');
  });
});

describe('tanniryo-reference: 負のゼロを表示しない', () => {
  /*
   * 製造量 1.00 × 容積割増 1.000、練量 1.00 の 1 バッチ。細骨材(桁 4)だけ。計量値 0.0010、表面水率 1.0。
   *  q=0.0010/1.00=0.0010
   *  s=q/(1+1.0/100)=0.0010/1.01=0.00099009…  → 小数 4 桁で 0.0010
   *  r=s−q=0.00099009…−0.0010=−0.0000099…   → 小数 4 桁に丸めると 0 になるので「0.0000」(「-0.0000」にしない)
   *  t=Round(s, 4)=0.0010  u=t/1.000=0.0010  v=Round(u, 4)=0.0010  w=Round(0.0010×1.00/1.00, 4)=0.0010
   */
  const input = ticket({
    produced: '1.00',
    factor: '1.000',
    bins: [bin(3, 4, 4)],
    planned: {},
    batches: [batch(1, '1.00', [[3, '0.0010', '0.0010', '1.0']])],
  });

  it('丸めて 0 になった負の値は符号なしの 0.0000 で表示する', () => {
    const result = calculateReference(input, settings(['1', '1', '1', '1', '1', '1'], 0));

    expect(result.cells.get('r|1|4')).toBe('0.0000');
    expect(result.cells.get('q|1|4')).toBe('0.0010');
    expect(result.cells.get('s|1|4')).toBe('0.0010');
    expect(result.cells.get('t|1|4')).toBe('0.0010');
    expect(result.cells.get('u|1|4')).toBe('0.0010');
    expect(result.cells.get('v|1|4')).toBe('0.0010');
    expect(result.cells.get('w|-|4')).toBe('0.0010');
    expect(
      [...result.cells.values()].some((text) => text.startsWith('-0') && !/[1-9]/.test(text)),
    ).toBe(false);
  });
});
