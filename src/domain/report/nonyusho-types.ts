import type { DecimalText } from '@/domain/numeric/decimal';

// 納入書の入力(元データ)と出力(表示用の文字列)の型。ロジックは持たない。
// 納入書は登録済みの配合表単位量を使うので、入力に出荷指示配合値は持たない(要件 7.15)。

/** 同じ予定(出荷日・出荷No・枝番)の伝票。累計の計算に使う。 */
export interface NonyushoPlanTicket {
  readonly ticketSeq: number;
  readonly departureTime: string; // 'HH:mm' または ''
  readonly producedQuantity: DecimalText | null;
}

export interface NonyushoBin {
  readonly binNo: number;
  readonly materialKind: number; // マスタの値。1〜6 以外は区分不正
  readonly symbol: string | null;
  readonly decimals: number; // 計量桁
  readonly isActive: boolean;
}

export interface NonyushoMixUnitAmount {
  readonly binNo: number;
  readonly unitAmount: DecimalText;
}

export interface NonyushoInput {
  readonly shipDate: string; // yyyy-MM-dd
  readonly shipNoText: string; // 出荷No-枝番(例 001-01)
  readonly ticketSeq: number; // 伝票No(累計台数の数字)
  readonly contractorName: string;
  readonly siteName: string;
  readonly vehicleNo: string;
  readonly departureTime: string;
  readonly producedQuantity: DecimalText | null;
  readonly planTickets: readonly NonyushoPlanTicket[];
  readonly nominalName: string; // 呼び方
  readonly nominalStrength: number | null;
  readonly slumpCm: number | null;
  readonly maxAggregateMm: number | null;
  readonly fineAggregateRatio: DecimalText | null;
  readonly mixRemarks: string;
  readonly bins: readonly NonyushoBin[];
  readonly mixUnitAmounts: readonly NonyushoMixUnitAmount[];
  readonly companyName: string;
  readonly factoryName: string;
}

export interface NonyushoMixColumn {
  readonly heading: string;
  readonly value: string;
}

export interface NonyushoNominal {
  readonly symbol: string;
  readonly strength: string;
  readonly slump: string;
  readonly maxAggregate: string;
  readonly cementSymbol: string;
}

/** 納入書の全項目。値はすべて表示用の文字列(空欄は '')。 */
export interface NonyushoData {
  readonly no: string;
  readonly deliveryDate: string;
  readonly addressee: string;
  readonly makerName: string;
  readonly place: string;
  readonly vehicleNo: string;
  readonly departureTime: string;
  readonly arrivalTime: ''; // 常に空欄
  readonly volume: string;
  readonly cumulative: string;
  readonly nominal: NonyushoNominal;
  readonly mixColumns: readonly NonyushoMixColumn[]; // 13
  readonly waterCementRatio: string;
  readonly waterBinderRatio: string;
  readonly fineAggregateRatio: string;
  readonly sludgeRatio: ''; // 常に空欄
  readonly remarks: readonly [string, string]; // [固定文言, 配合の備考]
}
