import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import {
  applyMigrationFile,
  applyMigrations,
  computeChecksum,
  getSchemaVersion,
  readMigrationFiles,
} from '@/server/db/migrate';

const CREATE_A =
  'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;\nINSERT INTO a (id) VALUES (1);\n';
const CREATE_B = 'CREATE TABLE b (id INTEGER PRIMARY KEY) STRICT;\n';

describe('マイグレーション', () => {
  let dir: string;
  let migrationsDir: string;
  let db: Db;

  const write = (name: string, sql: string): void =>
    writeFileSync(join(migrationsDir, name), sql, 'utf8');
  const recorded = (): string[] =>
    (db.prepare('SELECT id FROM schema_migrations ORDER BY id').all() as { id: string }[]).map(
      (r) => r.id,
    );
  const tableExists = (name: string): boolean =>
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !==
    undefined;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-migrate-'));
    migrationsDir = join(dir, 'migrations');
    mkdirSync(migrationsDir);
    db = openDatabase(join(dir, 'app.db'));
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('空の保存先に複数ファイルを辞書順で適用し、schema_migrations に記録する', () => {
    write('202612090002_second.sql', 'INSERT INTO a (id) VALUES (2);');
    write('202612090001_first.sql', CREATE_A);
    write('202612090003_third.sql', CREATE_B);

    const result = applyMigrations(db, migrationsDir);

    expect(result.applied).toEqual([
      '202612090001_first.sql',
      '202612090002_second.sql',
      '202612090003_third.sql',
    ]);
    expect(recorded()).toEqual(['202612090001_first', '202612090002_second', '202612090003_third']);
    expect(db.prepare('SELECT COUNT(*) AS c FROM a').get()).toEqual({ c: 2 });
    expect(result.version).toBe('202612090003_third');
  });

  it('1 ファイルに複数の SQL 文を書ける', () => {
    write('202612090001_multi.sql', CREATE_A + CREATE_B);
    applyMigrations(db, migrationsDir);
    expect(tableExists('a')).toBe(true);
    expect(tableExists('b')).toBe(true);
  });

  it('再実行しても再適用されず結果が変わらない', () => {
    write('202612090001_first.sql', CREATE_A);
    applyMigrations(db, migrationsDir);

    const again = applyMigrations(db, migrationsDir);

    expect(again.applied).toEqual([]);
    expect(again.version).toBe('202612090001_first');
    expect(db.prepare('SELECT COUNT(*) AS c FROM a').get()).toEqual({ c: 1 });
    expect(recorded()).toHaveLength(1);
  });

  it('適用済みファイルの書き換えを検出して中止し、ファイル名を示す', () => {
    write('202612090001_first.sql', CREATE_A);
    applyMigrations(db, migrationsDir);
    write('202612090001_first.sql', CREATE_A + '-- changed\n');
    write('202612090002_second.sql', CREATE_B);

    expect(() => applyMigrations(db, migrationsDir)).toThrow(/202612090001_first\.sql/);
    expect(tableExists('b')).toBe(false);
  });

  it('失敗するファイルは取り消され、先に適用したファイルは残る', () => {
    write('202612090001_first.sql', CREATE_A);
    write('202612090002_broken.sql', 'CREATE TABLE c (id INTEGER) STRICT;\nSELECT * FROM missing;');
    write('202612090003_after.sql', CREATE_B);

    expect(() => applyMigrations(db, migrationsDir)).toThrow(/202612090002_broken\.sql/);

    expect(tableExists('a')).toBe(true);
    expect(tableExists('c')).toBe(false);
    expect(tableExists('b')).toBe(false);
    expect(recorded()).toEqual(['202612090001_first']);
  });

  it('最新バージョンを取得できる(未適用は null)', () => {
    expect(getSchemaVersion(db)).toBeNull();
    write('202612090001_first.sql', CREATE_A);
    write('202612090002_second.sql', CREATE_B);
    applyMigrations(db, migrationsDir);
    expect(getSchemaVersion(db)).toBe('202612090002_second');
  });

  it('ファイルが無いディレクトリでも 0 件適用で成功する', () => {
    const result = applyMigrations(db, migrationsDir);
    expect(result).toEqual({ applied: [], version: null });
  });

  it('後から追加された新しいファイルだけを適用する', () => {
    write('202612090001_first.sql', CREATE_A);
    applyMigrations(db, migrationsDir);
    write('202612100001_next.sql', CREATE_B);

    const result = applyMigrations(db, migrationsDir);

    expect(result.applied).toEqual(['202612100001_next.sql']);
    expect(getSchemaVersion(db)).toBe('202612100001_next');
  });

  it('改行が CRLF でも LF でもチェックサムが同じで、書き換え扱いにならない', () => {
    expect(computeChecksum('a\r\nb\r\n')).toBe(computeChecksum('a\nb\n'));
    expect(computeChecksum('a\nb\n')).not.toBe(computeChecksum('a\nc\n'));

    write('202612090001_first.sql', CREATE_A);
    applyMigrations(db, migrationsDir);
    write('202612090001_first.sql', CREATE_A.replace(/\n/g, '\r\n'));
    expect(applyMigrations(db, migrationsDir).applied).toEqual([]);
  });

  it('規則に合わないファイル名はエラーにする(.gitkeep などの隠しファイルは除く)', () => {
    write('.gitkeep', '');
    write('202612090001_first.sql', CREATE_A);
    write('notes.sql', 'SELECT 1;');

    expect(() => applyMigrations(db, migrationsDir)).toThrow(/notes\.sql/);
    expect(tableExists('a')).toBe(false);
  });

  it('隠しファイルだけなら成功する', () => {
    write('.gitkeep', '');
    expect(applyMigrations(db, migrationsDir).applied).toEqual([]);
  });

  describe('並行起動', () => {
    let other: Db;
    beforeEach(() => {
      other = openDatabase(join(dir, 'app.db'));
    });
    afterEach(() => {
      if (other.open) other.close();
    });

    it('別接続が先に適用したファイルは、後発が適用済みと確認してスキップする(二重適用もエラーも無い)', () => {
      write('202612090001_first.sql', CREATE_A);
      const [file] = readMigrationFiles(migrationsDir);
      applyMigrations(other, migrationsDir);

      // こちらの接続は「未適用」と判断した後で、別接続に先を越された状況
      expect(applyMigrationFile(db, file!)).toBe(false);

      expect(recorded()).toEqual(['202612090001_first']);
      expect(db.prepare('SELECT COUNT(*) AS c FROM a').get()).toEqual({ c: 1 });
    });

    it('別接続が適用した記録とチェックサムが違えば、書き換えとしてファイル名つきでエラーにする', () => {
      write('202612090001_first.sql', CREATE_A);
      applyMigrations(other, migrationsDir);
      write('202612090001_first.sql', CREATE_A + '-- changed\n');
      const [file] = readMigrationFiles(migrationsDir);

      expect(() => applyMigrationFile(db, file!)).toThrow(/202612090001_first\.sql/);
      expect(db.prepare('SELECT COUNT(*) AS c FROM a').get()).toEqual({ c: 1 });
    });

    it('未適用のファイルは適用して true を返す', () => {
      write('202612090001_first.sql', CREATE_A);
      const [file] = readMigrationFiles(migrationsDir);
      other.exec(
        'CREATE TABLE IF NOT EXISTS schema_migrations (id TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT',
      );
      expect(applyMigrationFile(db, file!)).toBe(true);
      expect(tableExists('a')).toBe(true);
    });
  });

  it('先頭の BOM があってもチェックサムと実行結果が変わらない', () => {
    expect(computeChecksum('\uFEFFa\n')).toBe(computeChecksum('a\n'));

    write('202612090001_first.sql', '\uFEFF' + CREATE_A);
    expect(applyMigrations(db, migrationsDir).applied).toEqual(['202612090001_first.sql']);
    expect(tableExists('a')).toBe(true);

    write('202612090001_first.sql', CREATE_A);
    expect(applyMigrations(db, migrationsDir).applied).toEqual([]);
  });
});
