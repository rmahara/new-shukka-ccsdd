import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { seedSampleData } from '@/server/db/seed';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');
const BIN_SYMBOL_INDEX = 'ux_bins_bin_symbol_nocase';

describe('ビン記号の大文字小文字を区別しない一意制約', () => {
  let dir: string;
  let db: Db;

  const insertBin = (binNo: number, symbol: string | null): void => {
    db.prepare('INSERT INTO bins (bin_no, material_kind, bin_symbol) VALUES (?, ?, ?)').run(
      binNo,
      4,
      symbol,
    );
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-schema-bins-symbol-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('小文字化した値の一意インデックスが作成される', () => {
    const row = db
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = ?")
      .get(BIN_SYMBOL_INDEX) as { sql: string } | undefined;
    expect(row, 'インデックスが存在する').toBeDefined();
    expect(row?.sql).toMatch(/UNIQUE/i);
  });

  it('大文字小文字だけが違うビン記号の挿入は一意制約で拒否される', () => {
    insertBin(1, 'G1');
    expect(() => insertBin(2, 'g1')).toThrow(/UNIQUE/);
    expect(() => insertBin(3, 'G1')).toThrow(/UNIQUE/);
  });

  it('別のビン記号は登録できる', () => {
    insertBin(1, 'G1');
    insertBin(2, 'G2');
    expect(db.prepare('SELECT COUNT(*) AS n FROM bins').get()).toEqual({ n: 2 });
  });

  it('NULL のビン記号は複数登録できる', () => {
    insertBin(1, null);
    insertBin(2, null);
    insertBin(3, 'G1');
    expect(db.prepare('SELECT COUNT(*) AS n FROM bins WHERE bin_symbol IS NULL').get()).toEqual({
      n: 2,
    });
  });

  it('適用後の保存先にシードを投入できる', () => {
    const result = seedSampleData(db);
    expect(result.status).toBe('seeded');
    expect(db.prepare('SELECT COUNT(*) AS n FROM bins').get()).toEqual({ n: 13 });
  });
});
