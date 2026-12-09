import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { seedSampleData } from '@/server/db/seed';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../../migrations');

const BUSINESS_TABLES = [
  'settings',
  'bins',
  'contracts',
  'mixes',
  'mix_bin_amounts',
  'shipment_plans',
  'plan_instructed_amounts',
  'shipment_tickets',
  'batch_records',
] as const;

const EXPECTED_COUNTS = {
  settings: 9,
  bins: 13,
  contracts: 6,
  mixes: 5,
  mix_bin_amounts: 39,
  shipment_plans: 15,
  plan_instructed_amounts: 2,
  shipment_tickets: 36,
  batch_records: 536,
};

const countOf = (db: Db, table: string): number =>
  (db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

const allCounts = (db: Db): Record<string, number> =>
  Object.fromEntries(BUSINESS_TABLES.map((t) => [t, countOf(db, t)]));

const EMPTY_COUNTS = Object.fromEntries(BUSINESS_TABLES.map((t) => [t, 0]));

describe('seedSampleData', () => {
  let dir: string;
  let dbPath: string;
  let db: Db;
  const extra: Db[] = [];

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'seed-test-'));
    dbPath = join(dir, 'x.db');
    db = openDatabase(dbPath);
    applyMigrations(db, MIGRATIONS_DIR);
  });

  afterEach(() => {
    for (const d of extra.splice(0)) d.close();
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });

  it('空の保存先に件数どおり投入する(schema_migrations が記録済みでも投入できる)', () => {
    expect(countOf(db, 'schema_migrations')).toBeGreaterThan(0);

    const result = seedSampleData(db);

    expect(result).toEqual({ status: 'seeded', counts: EXPECTED_COUNTS });
    expect(allCounts(db)).toEqual(EXPECTED_COUNTS);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('2 回目は投入せず、全 9 テーブルを空でないテーブルとして返す', () => {
    seedSampleData(db);

    const second = seedSampleData(db);

    expect(second).toEqual({
      status: 'skipped',
      reason: 'not_empty',
      nonEmptyTables: BUSINESS_TABLES,
    });
    expect(allCounts(db)).toEqual(EXPECTED_COUNTS);
  });

  it('1 テーブルだけにデータがあっても投入せず、そのテーブル名だけを返す', () => {
    db.prepare("INSERT INTO settings (setting_key, setting_value) VALUES ('k', 'v')").run();

    const result = seedSampleData(db);

    expect(result).toEqual({
      status: 'skipped',
      reason: 'not_empty',
      nonEmptyTables: ['settings'],
    });
    expect(allCounts(db)).toEqual({ ...EMPTY_COUNTS, settings: 1 });
  });

  it('途中で失敗したら投入前の状態に戻る', () => {
    db.exec(
      `CREATE TRIGGER fail_batch BEFORE INSERT ON batch_records
       BEGIN SELECT RAISE(ABORT, 'forced failure'); END`,
    );

    expect(() => seedSampleData(db)).toThrow(/forced failure/);

    expect(allCounts(db)).toEqual(EMPTY_COUNTS);
  });

  it('別の接続が先に投入していたら、空判定は最新の状態を見て投入しない', () => {
    const other = openDatabase(dbPath);
    extra.push(other);

    expect(seedSampleData(other).status).toBe('seeded');
    const result = seedSampleData(db);

    expect(result).toEqual({
      status: 'skipped',
      reason: 'not_empty',
      nonEmptyTables: BUSINESS_TABLES,
    });
    expect(allCounts(db)).toEqual(EXPECTED_COUNTS);
  });
});
