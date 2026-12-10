import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { expect, test } from '@playwright/test';

const DATABASE_PATH = join('test-results', 'e2e-data', 'shukka.db');
const MIGRATIONS_DIR = 'migrations';
const MIGRATION_ID_PATTERN = /^\d{12}_[a-z0-9_]+$/;
const BUSINESS_TABLES = [
  'contracts',
  'mixes',
  'bins',
  'mix_bin_amounts',
  'settings',
  'shipment_plans',
  'plan_instructed_amounts',
  'shipment_tickets',
  'batch_records',
] as const;

function migrationIds(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => name.slice(0, -'.sql'.length))
    .sort();
}

/** 稼働中のサーバーとは別接続で、読み取り専用に開いて確認する。 */
function withReadonlyDb<T>(fn: (db: Database.Database) => T): T {
  const db = new Database(DATABASE_PATH, { readonly: true, fileMustExist: true });
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

test.describe('正常起動', () => {
  test('ヘルスチェックが 200 で最新のスキーマ版を返し、キャッシュされない', async ({ request }) => {
    const response = await request.get('/api/health');
    const ids = migrationIds();
    const latest = ids[ids.length - 1];

    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toBe('no-store');
    const body = (await response.json()) as { status: string; schemaVersion: string };
    expect(body.status).toBe('ok');
    expect(body.schemaVersion).toMatch(MIGRATION_ID_PATTERN);
    expect(body.schemaVersion).toBe(latest);
  });

  test('スキーマが作成され、全マイグレーションが記録されている', () => {
    const { applied, tables } = withReadonlyDb((db) => ({
      applied: db.prepare('SELECT id FROM schema_migrations ORDER BY id').pluck().all(),
      tables: db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all(),
    }));

    expect(applied).toEqual(migrationIds());
    expect(tables).toEqual(expect.arrayContaining([...BUSINESS_TABLES]));
  });

  test('サンプルデータは投入されていない', () => {
    const counts = withReadonlyDb((db) =>
      BUSINESS_TABLES.map((table) => ({
        table,
        count: db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get(),
      })),
    );

    expect(counts.filter(({ count }) => count !== 0)).toEqual([]);
  });

  test('存在しないパスは 404 になる', async ({ request }) => {
    const response = await request.get('/no-such-page');

    expect(response.status()).toBe(404);
  });
});
