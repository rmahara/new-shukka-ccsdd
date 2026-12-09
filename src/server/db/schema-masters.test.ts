import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');
const MASTER_TABLES = ['contracts', 'mixes', 'bins', 'mix_bin_amounts', 'settings'] as const;

/** 小数を保存する列(型は TEXT でなければならない)。 */
const DECIMAL_COLUMNS: readonly (readonly [string, string])[] = [
  ['mixes', 'volume_factor'],
  ['mixes', 'fine_aggregate_ratio'],
  ['mix_bin_amounts', 'input_amount'],
  ['mix_bin_amounts', 'unit_amount'],
  ['mix_bin_amounts', 'blend_ratio'],
];

interface ColumnInfo {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}

describe('マスタ系スキーマ(初回マイグレーション)', () => {
  let dir: string;
  let db: Db;

  const columns = (table: string): ColumnInfo[] =>
    db.prepare(`PRAGMA table_info(${table})`).all() as ColumnInfo[];
  const insertMix = (no: string): void => {
    db.prepare('INSERT INTO mixes (mix_no, nominal_name) VALUES (?, ?)').run(no, '普通 21-15-20 N');
  };
  const insertBin = (no: number): void => {
    db.prepare('INSERT INTO bins (bin_no, material_kind) VALUES (?, ?)').run(no, 4);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-schema-masters-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('マスタ系 5 テーブルが STRICT で作成される', () => {
    const rows = db.prepare('PRAGMA table_list').all() as { name: string; strict: number }[];
    for (const table of MASTER_TABLES) {
      const row = rows.find((r) => r.name === table);
      expect(row, `${table} が存在する`).toBeDefined();
      expect(row?.strict, `${table} は STRICT`).toBe(1);
    }
  });

  it('各テーブルに主キーがある', () => {
    const pkColumns = (table: string): string[] =>
      columns(table)
        .filter((c) => c.pk > 0)
        .sort((a, b) => a.pk - b.pk)
        .map((c) => c.name);
    expect(pkColumns('contracts')).toEqual(['contract_code']);
    expect(pkColumns('mixes')).toEqual(['mix_no']);
    expect(pkColumns('bins')).toEqual(['bin_no']);
    expect(pkColumns('mix_bin_amounts')).toEqual(['mix_no', 'bin_no']);
    expect(pkColumns('settings')).toEqual(['setting_key']);
  });

  it('主キーの重複を拒否する', () => {
    db.prepare('INSERT INTO contracts (contract_code) VALUES (?)').run('K-001');
    expect(() =>
      db.prepare('INSERT INTO contracts (contract_code) VALUES (?)').run('K-001'),
    ).toThrow(/UNIQUE|PRIMARYKEY/);
    insertMix('M1');
    expect(() => insertMix('M1')).toThrow(/UNIQUE|PRIMARYKEY/);
    insertBin(1);
    expect(() => insertBin(1)).toThrow(/UNIQUE|PRIMARYKEY/);
    db.prepare('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)').run('A', '1');
    expect(() =>
      db.prepare('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)').run('A', '2'),
    ).toThrow(/UNIQUE|PRIMARYKEY/);
    db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no, input_amount) VALUES (?, ?, ?)').run(
      'M1',
      1,
      '10',
    );
    expect(() =>
      db
        .prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no, input_amount) VALUES (?, ?, ?)')
        .run('M1', 1, '11'),
    ).toThrow(/UNIQUE|PRIMARYKEY/);
  });

  it('存在しない親を参照する配合表単位量を拒否する', () => {
    const insert = db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no) VALUES (?, ?)');
    insertMix('M1');
    insertBin(1);
    expect(() => insert.run('NONE', 1)).toThrow(/FOREIGN KEY/);
    expect(() => insert.run('M1', 99)).toThrow(/FOREIGN KEY/);
    expect(() => insert.run('M1', 1)).not.toThrow();
  });

  it('子がある間は親の削除を拒否し、カスケードしない', () => {
    insertMix('M1');
    insertBin(1);
    db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no) VALUES (?, ?)').run('M1', 1);

    expect(() => db.prepare('DELETE FROM mixes WHERE mix_no = ?').run('M1')).toThrow(/FOREIGN KEY/);
    expect(() => db.prepare('DELETE FROM bins WHERE bin_no = ?').run(1)).toThrow(/FOREIGN KEY/);
    expect(db.prepare('SELECT COUNT(*) AS c FROM mix_bin_amounts').get()).toEqual({ c: 1 });

    db.prepare('DELETE FROM mix_bin_amounts WHERE mix_no = ?').run('M1');
    expect(() => db.prepare('DELETE FROM mixes WHERE mix_no = ?').run('M1')).not.toThrow();
    expect(() => db.prepare('DELETE FROM bins WHERE bin_no = ?').run(1)).not.toThrow();
  });

  it('小数列はすべて TEXT 型である', () => {
    for (const [table, column] of DECIMAL_COLUMNS) {
      const info = columns(table).find((c) => c.name === column);
      expect(info?.type, `${table}.${column}`).toBe('TEXT');
    }
  });

  it('3.30 を保存して取り出しても 3.30 のまま', () => {
    insertMix('M1');
    insertBin(1);
    db.prepare('UPDATE mixes SET volume_factor = ?, fine_aggregate_ratio = ? WHERE mix_no = ?').run(
      '1.030',
      '45.0',
      'M1',
    );
    db.prepare(
      'INSERT INTO mix_bin_amounts (mix_no, bin_no, input_amount, unit_amount, blend_ratio) VALUES (?, ?, ?, ?, ?)',
    ).run('M1', 1, '3.30', '3.30', '50.0');

    expect(
      db.prepare('SELECT input_amount, unit_amount, blend_ratio FROM mix_bin_amounts').get(),
    ).toEqual({ input_amount: '3.30', unit_amount: '3.30', blend_ratio: '50.0' });
    expect(db.prepare('SELECT volume_factor, fine_aggregate_ratio FROM mixes').get()).toEqual({
      volume_factor: '1.030',
      fine_aggregate_ratio: '45.0',
    });
  });

  it('bins の使用フラグと計量桁は既定値を持つ', () => {
    insertBin(1);
    expect(db.prepare('SELECT weigh_decimals, is_active FROM bins').get()).toEqual({
      weigh_decimals: 0,
      is_active: 1,
    });
  });

  it('再実行しても結果が変わらない', () => {
    const before = db.prepare('SELECT id, checksum FROM schema_migrations ORDER BY id').all();
    const result = applyMigrations(db, MIGRATIONS_DIR);
    expect(result.applied).toEqual([]);
    expect(db.prepare('SELECT id, checksum FROM schema_migrations ORDER BY id').all()).toEqual(
      before,
    );
  });
});
