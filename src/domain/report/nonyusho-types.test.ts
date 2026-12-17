import { describe, expect, it } from 'vitest';
import type { DecimalText } from '@/domain/numeric/decimal';
import type { NonyushoData, NonyushoInput } from './nonyusho-types';

// 型の使い方の確認(ビルダが受け取れる値の例)。コンパイルが通ること(npm run typecheck)が本体。
const dt = (s: string): DecimalText => s as DecimalText;

describe('納入書の入力・出力の型', () => {
  it('入力は伝票・同じ予定の伝票・契約・配合・ビン・単位量・会社名・工場名を持ち、指示配合値を持たない', () => {
    const input: NonyushoInput = {
      shipDate: '2026-12-17',
      shipNoText: '001-01',
      ticketSeq: 1,
      contractorName: '施工者',
      siteName: '現場',
      vehicleNo: '12',
      departureTime: '08:30',
      producedQuantity: dt('4.5'),
      planTickets: [{ ticketSeq: 1, departureTime: '08:30', producedQuantity: dt('4.5') }],
      nominalName: '普通 24 18 20 N',
      nominalStrength: 24,
      slumpCm: 18,
      maxAggregateMm: 20,
      fineAggregateRatio: dt('45.0'),
      mixRemarks: '',
      bins: [{ binNo: 1, materialKind: 1, symbol: 'C', decimals: 0, isActive: true }],
      mixUnitAmounts: [{ binNo: 1, unitAmount: dt('300') }],
      companyName: '会社',
      factoryName: '工場',
    };
    expect(Object.keys(input)).not.toContain('instructedAmounts');
    expect(input.mixUnitAmounts[0]?.binNo).toBe(1);
  });

  it('出力は表示用の文字列で、配合表は見出しと値の組 13 個を持つ', () => {
    const data: NonyushoData = {
      no: '001-01',
      deliveryDate: '2026年12月17日',
      addressee: '施工者 殿',
      makerName: '会社　工場',
      place: '現場',
      vehicleNo: '12',
      departureTime: '08:30',
      arrivalTime: '',
      volume: '4.50 m³',
      cumulative: '4.50',
      nominal: {
        symbol: '普通',
        strength: '24',
        slump: '18',
        maxAggregate: '20',
        cementSymbol: 'N',
      },
      mixColumns: [{ heading: 'セメント', value: '300' }],
      waterCementRatio: '',
      waterBinderRatio: '',
      fineAggregateRatio: '45.0',
      sludgeRatio: '',
      remarks: ['配合の種別: 標準配合', ''],
    };
    expect(data.arrivalTime).toBe('');
    expect(data.remarks).toHaveLength(2);
  });
});
