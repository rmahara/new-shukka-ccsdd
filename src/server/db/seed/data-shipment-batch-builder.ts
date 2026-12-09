// 出荷系のサンプルデータ(すべて架空)のうち、動荷重(66 バッチ)。現行のサンプル(DbInitSample)の内容を移植している。
// 列名は migrations/202612090002_init_shipment.sql の batch_records に合わせる。1 バッチ x 1 ビン = 1 行。
// 小数は文字列で持ち、現行の桁を保つ。乱数は使わず、毎回同じデータになる。
// 設定値は、丸め(出荷指示配合値 x 容積割増 1.015)に骨材は表面水の分を足し、水は骨材の表面水の合計を引き、練量を掛けて丸めた値。
// 計量値は設定値から少しずらしてある。不合格・境界値のケースは各バッチの前のコメントに書いている。
import { SEED_SHIPMENT_TICKETS, parseTicketKey } from '@/server/db/seed/data-shipment';

export interface SeedBatchRecord {
  readonly ship_date: string;
  readonly ship_no: number;
  readonly branch_no: number;
  readonly ticket_seq: number;
  readonly batch_no: number;
  readonly bin_no: number;
  readonly daily_batch_seq: number;
  readonly weigh_time: string;
  readonly batch_volume: string;
  readonly set_value: string;
  readonly measured_value: string;
  readonly surface_water_rate: string | null;
}

/** 配合ごとの動荷重のビンの並び(その配合で使うビンだけ)。 */
const BINS_BY_MIX: Readonly<Record<string, readonly number[]>> = {
  A04163: [8, 7, 4, 5, 6, 1, 2, 11, 12],
  A05301: [8, 7, 4, 6, 1, 11, 12],
  B02418: [8, 9, 7, 4, 5, 2, 11],
  A02418: [8, 7, 4, 5, 6, 1, 3, 11, 12],
  A01808: [8, 7, 5, 6, 2, 3, 11],
};

const NULL_TOKEN = '-';

const split = (text: string, expected: number, label: string): string[] => {
  const values = text.split(' ');
  if (values.length !== expected) throw new Error(`${label} の個数が違います: ${text}`);
  return values;
};

/**
 * 1 バッチ分(ビンの数だけの行)を作る。ビンの並びは伝票の配合から決める。
 * settings / measured / water は空白区切りの小数文字列(表面水率なしは '-')。
 */
export const batch = (
  ship_date: string,
  ticketKey: string,
  batch_no: number,
  daily_batch_seq: number,
  weigh_time: string,
  batch_volume: string,
  settings: string,
  measured: string,
  water: string,
): readonly SeedBatchRecord[] => {
  const k = parseTicketKey(ticketKey);
  const owner = SEED_SHIPMENT_TICKETS.find(
    (t) =>
      t.ship_date === ship_date &&
      t.ship_no === k.ship_no &&
      t.branch_no === k.branch_no &&
      t.ticket_seq === k.ticket_seq,
  );
  if (owner === undefined) throw new Error(`動荷重の伝票がありません: ${ship_date} ${ticketKey}`);
  const bins = BINS_BY_MIX[owner.mix_no];
  if (bins === undefined) throw new Error(`ビンの並びがない配合です: ${owner.mix_no}`);
  const setValues = split(settings, bins.length, '設定値');
  const measuredValues = split(measured, bins.length, '計量値');
  const waterValues = split(water, bins.length, '表面水率');
  return bins.map((bin_no, i) => ({
    ship_date,
    ...k,
    batch_no,
    bin_no,
    daily_batch_seq,
    weigh_time,
    batch_volume,
    set_value: setValues[i] ?? '',
    measured_value: measuredValues[i] ?? '',
    surface_water_rate: waterValues[i] === NULL_TOKEN ? null : (waterValues[i] ?? null),
  }));
};
