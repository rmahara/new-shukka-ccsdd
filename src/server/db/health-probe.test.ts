import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import { probeDatabase } from '@/server/db/health-probe';
import { applyMigrations, getSchemaVersion } from '@/server/db/migrate';

const MIGRATIONS_DIR = resolve(process.cwd(), 'migrations');

describe('probeDatabase(実際の接続の確認)', () => {
  let dir: string;
  let db: Db;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'health-probe-'));
    db = openDatabase(join(dir, 'app.db'));
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('マイグレーション済みの DB で ok と適用済みの最新バージョンを返す', () => {
    applyMigrations(db, MIGRATIONS_DIR);
    const version = getSchemaVersion(db);
    expect(version).not.toBeNull();
    expect(probeDatabase(db)).toEqual({ status: 'ok', schemaVersion: version });
  });

  it('スキーマが 1 つも適用されていない DB では例外にする', () => {
    expect(() => probeDatabase(db)).toThrow();
  });

  it('閉じた接続では例外にする', () => {
    applyMigrations(db, MIGRATIONS_DIR);
    db.close();
    expect(() => probeDatabase(db)).toThrow();
  });
});
