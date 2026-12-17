import { describe, expect, it } from 'vitest';
import type { DecimalText } from '@/domain/numeric/decimal';
import type { NonyushoInput, NonyushoPlanTicket } from '@/domain/report/nonyusho-types';
import {
  buildNonyushoBasic,
  cumulativeVolume,
  formatDeliveryDate,
  formatVolume,
  joinCompanyFactory,
  NONYUSHO_REMARK_MIX_KIND,
  splitNominalName,
} from '@/domain/report/nonyusho-data';

const dt = (text: string): DecimalText => text as DecimalText;
const tk = (seq: number, time: string, qty: string | null): NonyushoPlanTicket => ({
  ticketSeq: seq,
  departureTime: time,
  producedQuantity: qty === null ? null : dt(qty),
});

// 出典: src/server/db/seed の 2026-12-01 出荷 001-02(契約 K001、配合 A02418)の伝票 3 件。
const PLAN_1201_001_02: readonly NonyushoPlanTicket[] = [
  tk(1, '09:00', '4.00'),
  tk(2, '09:30', '3.50'),
  tk(3, '10:00', '2.00'),
];

// 出典: 2026-12-01 出荷 001-02-02(車番 702、製造量 3.50、発 09:30)。契約 K001、配合 A02418。
// 会社名・工場名は設定の既定値(架空生コンクリート株式会社 / 架空工場)。備考は seed が空なのでテスト用の値。
const BASE: NonyushoInput = {
  shipDate: '2026-12-01',
  shipNoText: '001-02',
  ticketSeq: 2,
  contractorName: '架空開発株式会社',
  siteName: '架空中央倉庫新築工事',
  vehicleNo: '702',
  departureTime: '09:30',
  producedQuantity: dt('3.50'),
  planTickets: PLAN_1201_001_02,
  nominalName: '普通 24-18-20 N',
  nominalStrength: 24,
  slumpCm: 18,
  maxAggregateMm: 20,
  fineAggregateRatio: dt('47.5'),
  mixRemarks: '冬期配合',
  bins: [],
  mixUnitAmounts: [],
  companyName: '架空生コンクリート株式会社',
  factoryName: '架空工場',
};

const withInput = (patch: Partial<NonyushoInput>): NonyushoInput => ({ ...BASE, ...patch });

describe('cumulativeVolume (累計 7.8, 7.9)', () => {
  it('同じ予定の先頭から当該伝票までの製造量を合計する', () => {
    // 4.00 + 3.50 = 7.50、4.00 + 3.50 + 2.00 = 9.50
    expect(cumulativeVolume(PLAN_1201_001_02, 2)).toBe('7.50');
    expect(cumulativeVolume(PLAN_1201_001_02, 3)).toBe('9.50');
  });

  it('1 件だけの予定は自分の製造量になる', () => {
    // 出典: 2026-12-07 出荷 001-01 は 001-01-01(3.00)と 001-01-02 の 2 件だが、ここは 1 件だけの入力で確認
    expect(cumulativeVolume([tk(1, '08:30', '3.00')], 1)).toBe('3.00');
  });

  it('伝票が見つからなければ空欄', () => {
    expect(cumulativeVolume(PLAN_1201_001_02, 9)).toBe('');
    expect(cumulativeVolume([], 1)).toBe('');
  });

  it('発時刻の順に並べる(入力の順に依存しない)', () => {
    // 出典: 2026-12-02 出荷 001-01 は seq3 が 09:22、seq2 が 08:30、seq1 が 08:00(4.00、3.75、3.50)
    const shuffled = [tk(3, '09:22', '3.50'), tk(1, '08:00', '4.00'), tk(2, '08:30', '3.75')];
    expect(cumulativeVolume(shuffled, 2)).toBe('7.75');
    expect(cumulativeVolume(shuffled, 3)).toBe('11.25');
  });

  it('発時刻が同じときは伝票No の順', () => {
    const same = [tk(2, '09:00', '3.00'), tk(1, '09:00', '4.00')];
    expect(cumulativeVolume(same, 1)).toBe('4.00');
    expect(cumulativeVolume(same, 2)).toBe('7.00');
  });

  it('発時刻が空の伝票は文字列の序数比較で先頭に並ぶ', () => {
    const blank = [tk(1, '08:00', '4.00'), tk(2, '', '3.00')];
    expect(cumulativeVolume(blank, 1)).toBe('7.00');
    expect(cumulativeVolume(blank, 2)).toBe('3.00');
  });

  it('製造量が null の伝票は 0 として足す', () => {
    const nullQty = [tk(1, '08:00', null), tk(2, '09:00', '3.00')];
    expect(cumulativeVolume(nullQty, 2)).toBe('3.00');
    expect(cumulativeVolume(nullQty, 1)).toBe('0.00');
  });

  it('小数 2 桁に 0 から遠ざかる方向で丸める', () => {
    expect(cumulativeVolume([tk(1, '08:00', '1.005')], 1)).toBe('1.01');
  });

  it('入力の並びを変更しない', () => {
    const input = Object.freeze([
      Object.freeze(tk(2, '09:30', '3.50')),
      Object.freeze(tk(1, '09:00', '4.00')),
    ]);
    expect(cumulativeVolume(input, 2)).toBe('7.50');
    expect(input.map((t) => t.ticketSeq)).toEqual([2, 1]);
  });
});

describe('splitNominalName (呼び方 7.10〜7.13)', () => {
  it('3 語は最初の語が記号、最後の語がセメント記号', () => {
    // 出典: 配合 A04163 の呼び方「普通 21-15-20 N」
    expect(splitNominalName('普通 21-15-20 N')).toEqual({ symbol: '普通', cementSymbol: 'N' });
  });

  it('早強の 3 語', () => {
    // 出典: 配合 B02418「早強 24-12-20 H」
    expect(splitNominalName('早強 24-12-20 H')).toEqual({ symbol: '早強', cementSymbol: 'H' });
  });

  it('2 語はセメント記号が空', () => {
    expect(splitNominalName('普通 21-15-20')).toEqual({ symbol: '普通', cementSymbol: '' });
  });

  it('1 語はセメント記号が空', () => {
    expect(splitNominalName('普通')).toEqual({ symbol: '普通', cementSymbol: '' });
  });

  it('空・区切りだけは両方空', () => {
    expect(splitNominalName('')).toEqual({ symbol: '', cementSymbol: '' });
    expect(splitNominalName(' 　\t')).toEqual({ symbol: '', cementSymbol: '' });
  });

  it('全角空白区切り', () => {
    expect(splitNominalName('普通　21-15-20　N')).toEqual({ symbol: '普通', cementSymbol: 'N' });
  });

  it('タブ区切り', () => {
    expect(splitNominalName('普通\t21-15-20\tN')).toEqual({ symbol: '普通', cementSymbol: 'N' });
  });

  it('連続した区切りと前後の区切りは空の語を作らない', () => {
    expect(splitNominalName('  普通 　\t 21-15-20   N  ')).toEqual({
      symbol: '普通',
      cementSymbol: 'N',
    });
    // 空の語を数えると 3 語になってしまう例: 2 語 + 連続区切り
    expect(splitNominalName('普通  　21-15-20')).toEqual({ symbol: '普通', cementSymbol: '' });
  });

  it('4 語は最後の語', () => {
    expect(splitNominalName('普通 24 18-20 N')).toEqual({ symbol: '普通', cementSymbol: 'N' });
  });
});

describe('formatDeliveryDate (7.2)', () => {
  it('月日の先頭の 0 を付けない', () => {
    expect(formatDeliveryDate('2026-12-01')).toBe('2026年12月1日');
    expect(formatDeliveryDate('2026-01-09')).toBe('2026年1月9日');
    expect(formatDeliveryDate('2026-12-07')).toBe('2026年12月7日');
  });

  it('日付の形でなければそのまま返す(現行どおり)', () => {
    expect(formatDeliveryDate('')).toBe('');
    expect(formatDeliveryDate('2026/12/01')).toBe('2026/12/01');
    expect(formatDeliveryDate('2026-13-01')).toBe('2026-13-01');
    expect(formatDeliveryDate('2026-02-30')).toBe('2026-02-30');
  });
});

describe('joinCompanyFactory (7.4)', () => {
  it('両方あれば全角空白でつなぐ', () => {
    expect(joinCompanyFactory('架空生コンクリート株式会社', '架空工場')).toBe(
      '架空生コンクリート株式会社　架空工場',
    );
  });

  it('片方だけならその名前だけ', () => {
    expect(joinCompanyFactory('架空生コンクリート株式会社', '')).toBe('架空生コンクリート株式会社');
    expect(joinCompanyFactory('', '架空工場')).toBe('架空工場');
  });

  it('両方空なら空欄', () => {
    expect(joinCompanyFactory('', '')).toBe('');
  });
});

describe('formatVolume (7.7)', () => {
  it('小数 2 桁に " m³" を付ける', () => {
    expect(formatVolume(dt('3.5'))).toBe('3.50 m³');
    expect(formatVolume(dt('4'))).toBe('4.00 m³');
    expect(formatVolume(dt('11.25'))).toBe('11.25 m³');
  });

  it('値が無ければ空欄(単位も付けない)', () => {
    expect(formatVolume(null)).toBe('');
  });
});

describe('buildNonyushoBasic', () => {
  it('seed の伝票 001-02-02 の基本項目を組み立てる', () => {
    const basic = buildNonyushoBasic(BASE);
    expect(basic).toEqual({
      no: '2',
      deliveryDate: '2026年12月1日',
      addressee: '架空開発株式会社 殿',
      makerName: '架空生コンクリート株式会社　架空工場',
      place: '架空中央倉庫新築工事',
      vehicleNo: '702',
      departureTime: '09:30',
      arrivalTime: '',
      volume: '3.50 m³',
      cumulative: '7.50',
      nominal: {
        symbol: '普通',
        strength: '24',
        slump: '18',
        maxAggregate: '20',
        cementSymbol: 'N',
      },
      fineAggregateRatio: '47.5',
      sludgeRatio: '',
      remarks: ['配合の種別: 標準配合', '冬期配合'],
    });
  });

  it('備考 1 行目は固定文言、2 行目は配合の備考(空もそのまま)', () => {
    expect(NONYUSHO_REMARK_MIX_KIND).toBe('配合の種別: 標準配合');
    expect(buildNonyushoBasic(withInput({ mixRemarks: '' })).remarks).toEqual([
      '配合の種別: 標準配合',
      '',
    ]);
  });

  it('宛先は施工者名 + 半角空白 + 殿(施工者名が空でも現行どおり空白 + 殿)', () => {
    expect(buildNonyushoBasic(withInput({ contractorName: '見本工務店' })).addressee).toBe(
      '見本工務店 殿',
    );
    expect(buildNonyushoBasic(withInput({ contractorName: '' })).addressee).toBe(' 殿');
  });

  it('着時刻・スラッジ固形分率は常に空欄', () => {
    const basic = buildNonyushoBasic(withInput({ departureTime: '', producedQuantity: null }));
    expect(basic.arrivalTime).toBe('');
    expect(basic.sludgeRatio).toBe('');
    expect(basic.departureTime).toBe('');
    expect(basic.volume).toBe('');
  });

  it('呼び方が空なら記号・セメント記号は空欄(呼び強度などは配合の値)', () => {
    const basic = buildNonyushoBasic(withInput({ nominalName: '' }));
    expect(basic.nominal.symbol).toBe('');
    expect(basic.nominal.cementSymbol).toBe('');
    expect(basic.nominal.strength).toBe('24');
  });

  it('配合の値が無ければ空欄、細骨材率は小数 1 桁', () => {
    const basic = buildNonyushoBasic(
      withInput({
        nominalStrength: null,
        slumpCm: null,
        maxAggregateMm: null,
        fineAggregateRatio: dt('44.55'),
      }),
    );
    expect(basic.nominal).toEqual({
      symbol: '普通',
      strength: '',
      slump: '',
      maxAggregate: '',
      cementSymbol: 'N',
    });
    expect(basic.fineAggregateRatio).toBe('44.6');
    expect(buildNonyushoBasic(withInput({ fineAggregateRatio: null })).fineAggregateRatio).toBe('');
    expect(buildNonyushoBasic(withInput({ fineAggregateRatio: dt('46') })).fineAggregateRatio).toBe(
      '46.0',
    );
  });

  it('累計が見つからなければ空欄', () => {
    expect(buildNonyushoBasic(withInput({ ticketSeq: 9 })).cumulative).toBe('');
  });

  it('入力を変更しない(凍結した入力で確認)', () => {
    const frozen = Object.freeze({
      ...BASE,
      planTickets: Object.freeze(PLAN_1201_001_02.map((t) => Object.freeze({ ...t }))),
      bins: Object.freeze([]),
      mixUnitAmounts: Object.freeze([]),
    }) as NonyushoInput;
    const before = JSON.stringify(frozen);
    expect(() => buildNonyushoBasic(frozen)).not.toThrow();
    expect(JSON.stringify(frozen)).toBe(before);
  });
});
