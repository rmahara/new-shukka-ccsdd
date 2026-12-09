// 出荷系のサンプルデータ(すべて架空)のうち、動荷重(66 バッチ)。現行のサンプル(DbInitSample)の内容を移植している。
// 800 行以内に収めるため、データは出荷日で 2 ファイルに分け、ここで出荷日の順に結合する。
import { SEED_BATCH_RECORDS_1201_TO_1203 } from '@/server/db/seed/data-shipment-batches-a';
import { SEED_BATCH_RECORDS_1204_TO_1207 } from '@/server/db/seed/data-shipment-batches-b';
import type { SeedBatchRecord } from '@/server/db/seed/data-shipment-batch-builder';

export type { SeedBatchRecord };

/** 動荷重(66 バッチ。行は 1 バッチ x 1 ビン)。出荷日 12/01〜12/04、12/07 の順。 */
export const SEED_BATCH_RECORDS: readonly SeedBatchRecord[] = [
  ...SEED_BATCH_RECORDS_1201_TO_1203,
  ...SEED_BATCH_RECORDS_1204_TO_1207,
];
