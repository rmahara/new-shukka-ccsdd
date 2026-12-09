import type { Db } from '@/server/db/connection';
import { runInTransaction } from '@/server/db/transaction';
import {
  SEED_BINS,
  SEED_CONTRACTS,
  SEED_MIXES,
  SEED_MIX_BIN_AMOUNTS,
  SEED_SETTINGS,
} from '@/server/db/seed/data-masters';
import {
  SEED_PLAN_INSTRUCTED_AMOUNTS,
  SEED_SHIPMENT_PLANS,
  SEED_SHIPMENT_TICKETS,
} from '@/server/db/seed/data-shipment';
import { SEED_BATCH_RECORDS } from '@/server/db/seed/data-shipment-batches';

export type SeedResult =
  | { readonly status: 'seeded'; readonly counts: Readonly<Record<string, number>> }
  | {
      readonly status: 'skipped';
      readonly reason: 'not_empty';
      readonly nonEmptyTables: readonly string[];
    };

/** 1 テーブル分の投入定義。table と columns は固定の定数だけ(外部入力は入れない)。 */
interface TableSeed {
  readonly table: string;
  readonly columns: readonly string[];
  readonly rows: readonly object[];
}

/** 依存順(参照される側が先)。空判定の並び順も同じ。schema_migrations は含めない。 */
const TABLE_SEEDS: readonly TableSeed[] = [
  {
    table: 'settings',
    columns: ['setting_key', 'setting_value', 'remarks'],
    rows: SEED_SETTINGS,
  },
  {
    table: 'bins',
    columns: [
      'bin_no',
      'material_kind',
      'material_name',
      'weigh_decimals',
      'is_active',
      'bin_symbol',
    ],
    rows: SEED_BINS,
  },
  {
    table: 'contracts',
    columns: ['contract_code', 'contractor_name', 'site_name', 'site_address', 'phone', 'remarks'],
    rows: SEED_CONTRACTS,
  },
  {
    table: 'mixes',
    columns: [
      'mix_no',
      'nominal_name',
      'nominal_strength',
      'slump_cm',
      'max_aggregate_mm',
      'cement_type',
      'volume_factor',
      'remarks',
      'fine_aggregate_ratio',
    ],
    rows: SEED_MIXES,
  },
  {
    table: 'mix_bin_amounts',
    columns: ['mix_no', 'bin_no', 'input_amount', 'unit_amount', 'blend_ratio'],
    rows: SEED_MIX_BIN_AMOUNTS,
  },
  {
    table: 'shipment_plans',
    columns: [
      'ship_date',
      'ship_no',
      'branch_no',
      'contract_code',
      'mix_no',
      'planned_quantity',
      'start_time',
      'remarks',
    ],
    rows: SEED_SHIPMENT_PLANS,
  },
  {
    table: 'plan_instructed_amounts',
    columns: ['ship_date', 'ship_no', 'branch_no', 'bin_no', 'instructed_amount'],
    rows: SEED_PLAN_INSTRUCTED_AMOUNTS,
  },
  {
    table: 'shipment_tickets',
    columns: [
      'ship_date',
      'ship_no',
      'branch_no',
      'ticket_seq',
      'contract_code',
      'mix_no',
      'vehicle_no',
      'produced_quantity',
      'departure_time',
      'daily_ticket_seq',
    ],
    rows: SEED_SHIPMENT_TICKETS,
  },
  {
    table: 'batch_records',
    columns: [
      'ship_date',
      'ship_no',
      'branch_no',
      'ticket_seq',
      'batch_no',
      'bin_no',
      'daily_batch_seq',
      'weigh_time',
      'batch_volume',
      'set_value',
      'measured_value',
      'surface_water_rate',
    ],
    rows: SEED_BATCH_RECORDS,
  },
];

function hasRows(db: Db, table: string): boolean {
  return db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get() !== undefined;
}

function insertAll(db: Db, seed: TableSeed): number {
  const names = seed.columns.join(', ');
  const placeholders = seed.columns.map((column) => `@${column}`).join(', ');
  const statement = db.prepare(`INSERT INTO ${seed.table} (${names}) VALUES (${placeholders})`);
  for (const row of seed.rows) statement.run(row);
  return seed.rows.length;
}

/**
 * 全業務テーブルが空のときだけ、サンプルを 1 トランザクションで投入する。
 * 空判定も同じトランザクション(書き込みロック取得後)の中で行うため、並行する投入が二重に入らない。
 * 途中で失敗したら全体が取り消され、例外はそのまま投げる。起動時には呼ばず、`npm run db:seed` で明示実行する。
 */
export function seedSampleData(db: Db): SeedResult {
  return runInTransaction(db, (tx): SeedResult => {
    const nonEmptyTables = TABLE_SEEDS.filter((seed) => hasRows(tx, seed.table)).map(
      (seed) => seed.table,
    );
    if (nonEmptyTables.length > 0)
      return { status: 'skipped', reason: 'not_empty', nonEmptyTables };

    const counts: Record<string, number> = {};
    for (const seed of TABLE_SEEDS) counts[seed.table] = insertAll(tx, seed);
    return { status: 'seeded', counts };
  });
}
