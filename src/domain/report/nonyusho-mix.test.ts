import { describe, expect, it } from 'vitest';
import type { DecimalText } from '@/domain/numeric/decimal';
import type {
  NonyushoBin,
  NonyushoInput,
  NonyushoMixUnitAmount,
} from '@/domain/report/nonyusho-types';
import {
  buildNonyushoBasic,
  buildNonyushoData,
  buildNonyushoMix,
} from '@/domain/report/nonyusho-data';

const dt = (text: string): DecimalText => text as DecimalText;
const amt = (binNo: number, value: string): NonyushoMixUnitAmount => ({
  binNo,
  unitAmount: dt(value),
});
const bin = (
  binNo: number,
  materialKind: number,
  decimals: number,
  symbol: string,
  isActive = true,
): NonyushoBin => ({ binNo, materialKind, symbol, decimals, isActive });

// 出典: src/server/db/seed/data-masters.ts の SEED_BINS(13 件)。区分 1 セメント、2 混和材、3 水、4 細骨材、5 粗骨材、6 混和剤。
const SEED_BINS: readonly NonyushoBin[] = [
  bin(1, 5, 0, 'G1'),
  bin(2, 5, 0, 'G2'),
  bin(3, 5, 0, 'G3'),
  bin(4, 4, 0, 'S1'),
  bin(5, 4, 0, 'S2'),
  bin(6, 4, 0, 'S3'),
  bin(7, 3, 1, 'W1'),
  bin(8, 1, 0, 'C1'),
  bin(9, 2, 0, 'F1'),
  bin(10, 2, 0, 'F2'),
  bin(11, 6, 2, 'AE1'),
  bin(12, 6, 2, 'AE2'),
  bin(13, 6, 2, 'AE3'),
];

// 出典: SEED_MIX_BIN_AMOUNTS の配合 A02418(普通 24-18-20 N)の unit_amount。
const MIX_A02418: readonly NonyushoMixUnitAmount[] = [
  amt(8, '330'),
  amt(7, '180.5'),
  amt(4, '330'),
  amt(5, '290'),
  amt(6, '200'),
  amt(1, '600'),
  amt(3, '320'),
  amt(11, '3.30'),
  amt(12, '1.65'),
];
// 出典: 配合 B02418(早強 24-12-20 H)。混和材 F1 あり、粗骨材は G2 だけ。
const MIX_B02418: readonly NonyushoMixUnitAmount[] = [
  amt(8, '380'),
  amt(9, '30'),
  amt(7, '175.0'),
  amt(4, '429'),
  amt(5, '351'),
  amt(2, '960'),
  amt(11, '3.80'),
];
// 出典: 配合 A04163。粗骨材 G1・G2、細骨材 S1〜S3。
const MIX_A04163: readonly NonyushoMixUnitAmount[] = [
  amt(8, '302'),
  amt(7, '172.0'),
  amt(4, '337'),
  amt(5, '295'),
  amt(6, '211'),
  amt(1, '541'),
  amt(2, '443'),
  amt(11, '3.02'),
  amt(12, '1.51'),
];

// 出典: 2026-12-01 出荷 001-02-02(契約 K001、配合 A02418)。
const BASE: NonyushoInput = {
  shipDate: '2026-12-01',
  shipNoText: '001-02',
  ticketSeq: 2,
  contractorName: '架空開発株式会社',
  siteName: '架空中央倉庫新築工事',
  vehicleNo: '702',
  departureTime: '09:30',
  producedQuantity: dt('3.50'),
  planTickets: [
    { ticketSeq: 1, departureTime: '09:00', producedQuantity: dt('4.00') },
    { ticketSeq: 2, departureTime: '09:30', producedQuantity: dt('3.50') },
  ],
  nominalName: '普通 24-18-20 N',
  nominalStrength: 24,
  slumpCm: 18,
  maxAggregateMm: 20,
  fineAggregateRatio: dt('47.5'),
  mixRemarks: '',
  bins: SEED_BINS,
  mixUnitAmounts: MIX_A02418,
  companyName: '架空生コンクリート株式会社',
  factoryName: '架空工場',
};

const withMix = (
  mixUnitAmounts: readonly NonyushoMixUnitAmount[],
  bins: readonly NonyushoBin[] = SEED_BINS,
): NonyushoInput => ({ ...BASE, mixUnitAmounts, bins });

const HEADINGS = [
  'セメント',
  '混和材①',
  '混和材②',
  '水',
  '細骨材①',
  '細骨材②',
  '細骨材③',
  '粗骨材①',
  '粗骨材②',
  '粗骨材③',
  '混和剤①',
  '混和剤②',
  '混和剤③',
];

const values = (input: NonyushoInput): readonly string[] =>
  buildNonyushoMix(input).mixColumns.map((c) => c.value);

describe('配合表 13 列 (7.14, 7.15)', () => {
  it('配合 A02418: 見出しは列名の 13 列、値はビンの桁で整形、ビンのない列は空欄', () => {
    const { mixColumns } = buildNonyushoMix(BASE);
    expect(mixColumns.map((c) => c.heading)).toEqual(HEADINGS);
    // セメント 330(桁 0)、混和材なし、水 180.5(桁 1)、細骨材 S1〜S3 = 330/290/200、
    // 粗骨材 G1=600・G3=320(③は空)、混和剤 AE1=3.30・AE2=1.65(桁 2)、③は空
    expect(values(BASE)).toEqual([
      '330',
      '',
      '',
      '180.5',
      '330',
      '290',
      '200',
      '600',
      '320',
      '',
      '3.30',
      '1.65',
      '',
    ]);
  });

  it('配合 B02418: 混和材が列 1 に入り、粗骨材は 1 本だけ', () => {
    expect(values(withMix(MIX_B02418))).toEqual([
      '380',
      '30',
      '',
      '175.0',
      '429',
      '351',
      '',
      '960',
      '',
      '',
      '3.80',
      '',
      '',
    ]);
  });

  it('桁はビンの計量桁で決まる(水は 1 桁、混和剤は 2 桁、そのほかは 0 桁)', () => {
    const input = withMix([amt(7, '180.55'), amt(8, '330.5'), amt(11, '3.305')]);
    // 0 から遠ざかる方向の丸め: 180.55→180.6、330.5→331、3.305→3.31
    expect(values(input)).toEqual(['331', '', '', '180.6', '', '', '', '', '', '', '3.31', '', '']);
  });

  it('桁が 0 でも少ない桁の値は 0 埋めする', () => {
    expect(values(withMix([amt(11, '3')]))[10]).toBe('3.00');
  });

  it('配合表単位量が無ければ全列が空欄で、見出しは 13 列のまま', () => {
    const { mixColumns } = buildNonyushoMix(withMix([]));
    expect(mixColumns).toHaveLength(13);
    expect(mixColumns.every((c) => c.value === '')).toBe(true);
    expect(mixColumns.map((c) => c.heading)).toEqual(HEADINGS);
  });

  it('使用外のビンは列に載せず、後ろのビンが詰める', () => {
    const bins = SEED_BINS.map((b) => (b.binNo === 4 ? { ...b, isActive: false } : b));
    // S1(4)が使用外なので細骨材①は S2=290、細骨材②は S3=200、③は空
    expect(values(withMix(MIX_A02418, bins)).slice(4, 7)).toEqual(['290', '200', '']);
  });

  it('区分の列数を超えるビンは載せない(細骨材 4 本目)', () => {
    const bins = [...SEED_BINS, bin(14, 4, 0, 'S4')];
    const input = withMix([...MIX_A02418, amt(14, '999')], bins);
    expect(values(input)).toEqual(values(BASE));
  });

  it('ビン番号の昇順で詰める(入力の順に依存しない)', () => {
    const shuffled = [...MIX_A02418].reverse();
    expect(values(withMix(shuffled))).toEqual(values(BASE));
  });

  it('ビン番号が一致しないビン(マスタに無い)は載せない', () => {
    expect(values(withMix([amt(99, '123')]))).toEqual(Array(13).fill(''));
  });
});

describe('水セメント比・水結合材比 (7.16, 7.17, 7.21)', () => {
  it('配合 A02418: 水 180.5 ÷ セメント 330 × 100 = 54.697… → 54.7、混和材なしで水結合材比は空欄', () => {
    const mix = buildNonyushoMix(BASE);
    expect(mix.waterCementRatio).toBe('54.7');
    expect(mix.waterBinderRatio).toBe('');
  });

  it('配合 B02418: 水 175.0 ÷ 380 = 46.05… → 46.1、水 ÷(380 + 30)= 42.68… → 42.7', () => {
    const mix = buildNonyushoMix(withMix(MIX_B02418));
    expect(mix.waterCementRatio).toBe('46.1');
    expect(mix.waterBinderRatio).toBe('42.7');
  });

  it('配合 A04163: 172.0 ÷ 302 × 100 = 56.95… → 57.0(小数 1 桁を保つ)', () => {
    expect(buildNonyushoMix(withMix(MIX_A04163)).waterCementRatio).toBe('57.0');
  });

  it('分子と分母を取り違えると別の値になる(水 ÷ セメント であって セメント ÷ 水 ではない)', () => {
    const mix = buildNonyushoMix(withMix([amt(7, '150.0'), amt(8, '300')]));
    expect(mix.waterCementRatio).toBe('50.0');
    expect(mix.waterCementRatio).not.toBe('200.0');
  });

  it('混和材 2 つの合計を割る数に足す(水 200.0 ÷(400 + 60 + 40)= 40.0)', () => {
    const mix = buildNonyushoMix(
      withMix([amt(7, '200.0'), amt(8, '400'), amt(9, '60'), amt(10, '40')]),
    );
    expect(mix.waterCementRatio).toBe('50.0');
    expect(mix.waterBinderRatio).toBe('40.0');
  });

  it('x.x5 は 0 から遠ざかる方向(切り上げ)に丸める', () => {
    // 249 ÷ 2000 × 100 = 12.45 → 12.5(偶数丸めなら 12.4)
    const ratio = buildNonyushoMix(withMix([amt(7, '249.0'), amt(8, '2000')])).waterCementRatio;
    expect(ratio).toBe('12.5');
    // 水結合材比: 249 ÷(1500 + 500)× 100 = 12.45 → 12.5
    const binder = buildNonyushoMix(
      withMix([amt(7, '249.0'), amt(8, '1500'), amt(9, '500')]),
    ).waterBinderRatio;
    expect(binder).toBe('12.5');
    // 12.449… は切り捨て側
    expect(buildNonyushoMix(withMix([amt(7, '248.9'), amt(8, '2000')])).waterCementRatio).toBe(
      '12.4',
    );
  });

  it('2 進浮動小数の誤差が出る値でも 10 進のまま丸める', () => {
    // 水 0.3 ÷ セメント 100 × 100 = 0.3。2 進だと 0.30000000000000004 になる計算
    expect(buildNonyushoMix(withMix([amt(7, '0.3'), amt(8, '100')])).waterCementRatio).toBe('0.3');
    // 水 1.005 ÷ セメント 100 × 100 = 1.005 → 1.0(第 2 位は 0 なので切り捨て)
    expect(buildNonyushoMix(withMix([amt(7, '1.005'), amt(8, '100')])).waterCementRatio).toBe(
      '1.0',
    );
    // 水 0.15 ÷ セメント 100 × 100 = 0.15 → 0.2
    expect(buildNonyushoMix(withMix([amt(7, '0.15'), amt(8, '100')])).waterCementRatio).toBe('0.2');
  });

  it('水が 0 なら比は 0.0(負のゼロにならない)', () => {
    const mix = buildNonyushoMix(withMix([amt(7, '0'), amt(8, '300'), amt(9, '30')]));
    expect(mix.waterCementRatio).toBe('0.0');
    expect(mix.waterBinderRatio).toBe('0.0');
  });

  describe('空欄になる境界', () => {
    it('水が空欄(ビンなし)なら両方空欄', () => {
      const mix = buildNonyushoMix(withMix([amt(8, '300'), amt(9, '30')]));
      expect(mix.waterCementRatio).toBe('');
      expect(mix.waterBinderRatio).toBe('');
    });

    it('セメントが 0 なら水セメント比は空欄(水結合材比は混和材があれば出る)', () => {
      const mix = buildNonyushoMix(withMix([amt(7, '150.0'), amt(8, '0'), amt(9, '50')]));
      expect(mix.waterCementRatio).toBe('');
      // 150 ÷(0 + 50)× 100 = 300.0
      expect(mix.waterBinderRatio).toBe('300.0');
    });

    it('セメントのビンが無ければ水セメント比は空欄(結合材は混和材だけ)', () => {
      const mix = buildNonyushoMix(withMix([amt(7, '100.0'), amt(9, '25')]));
      expect(mix.waterCementRatio).toBe('');
      expect(mix.waterBinderRatio).toBe('400.0');
    });

    it('混和材なし(結合材はセメントだけ)なら水結合材比は空欄', () => {
      const mix = buildNonyushoMix(withMix([amt(7, '150.0'), amt(8, '300')]));
      expect(mix.waterCementRatio).toBe('50.0');
      expect(mix.waterBinderRatio).toBe('');
    });

    it('混和材の合計が 0 なら水結合材比は空欄', () => {
      const mix = buildNonyushoMix(
        withMix([amt(7, '150.0'), amt(8, '300'), amt(9, '0'), amt(10, '0')]),
      );
      expect(mix.waterCementRatio).toBe('50.0');
      expect(mix.waterBinderRatio).toBe('');
    });

    it('セメントも混和材もなければ両方空欄', () => {
      const mix = buildNonyushoMix(withMix([amt(7, '150.0')]));
      expect(mix.waterCementRatio).toBe('');
      expect(mix.waterBinderRatio).toBe('');
    });
  });
});

describe('buildNonyushoData (7.14〜7.17, 9.1)', () => {
  it('3.2 の基本項目と、配合表・比を 1 つにまとめる', () => {
    const data = buildNonyushoData(BASE);
    expect(data).toEqual({
      ...buildNonyushoBasic(BASE),
      ...buildNonyushoMix(BASE),
    });
    expect(data.no).toBe('2');
    expect(data.cumulative).toBe('7.50');
    expect(data.mixColumns).toHaveLength(13);
    expect(data.mixColumns[3]).toEqual({ heading: '水', value: '180.5' });
    expect(data.waterCementRatio).toBe('54.7');
    expect(data.waterBinderRatio).toBe('');
    expect(data.fineAggregateRatio).toBe('47.5');
  });

  it('入力を変更しない(凍結した入力で確認)', () => {
    const frozen = Object.freeze({
      ...BASE,
      planTickets: Object.freeze(BASE.planTickets.map((t) => Object.freeze({ ...t }))),
      bins: Object.freeze(SEED_BINS.map((b) => Object.freeze({ ...b }))),
      mixUnitAmounts: Object.freeze(MIX_B02418.map((a) => Object.freeze({ ...a }))),
    }) as NonyushoInput;
    const before = JSON.stringify(frozen);
    expect(() => buildNonyushoData(frozen)).not.toThrow();
    expect(JSON.stringify(frozen)).toBe(before);
  });

  it('同じ入力から同じ結果(純粋)', () => {
    expect(buildNonyushoData(BASE)).toEqual(buildNonyushoData(BASE));
  });
});
