import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertWalMode, closeDb, getDb, openDatabase, type Db } from '@/server/db/connection';

describe('DB 接続', () => {
  let dir: string;
  const opened: Db[] = [];
  const open = (path: string, busyTimeoutMs?: number): Db => {
    const db = openDatabase(path, busyTimeoutMs === undefined ? undefined : { busyTimeoutMs });
    opened.push(db);
    return db;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-conn-'));
  });
  afterEach(() => {
    closeDb();
    vi.unstubAllEnvs();
    for (const db of opened.splice(0)) {
      if (db.open) db.close();
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('存在しないディレクトリ配下の保存先を開ける', () => {
    const path = join(dir, 'a', 'b', 'app.db');
    const db = open(path);
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY) STRICT');
    expect(existsSync(path)).toBe(true);
  });

  it('WAL・待ち時間(既定 5000 ms)・外部キーが有効になる', () => {
    const db = open(join(dir, 'app.db'));
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('busy_timeout', { simple: true })).toBe(5000);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it('待ち時間は引数で変えられる', () => {
    const db = open(join(dir, 'app.db'), 250);
    expect(db.pragma('busy_timeout', { simple: true })).toBe(250);
  });

  it('メモリ DB(:memory:)を開けて、ディレクトリは作らない', () => {
    const db = open(':memory:');
    expect(db.open).toBe(true);
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(existsSync(':memory:')).toBe(false);
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    '待ち時間が不正な値(%s)なら分かりやすい例外にする',
    (value) => {
      expect(() => openDatabase(join(dir, 'bad.db'), { busyTimeoutMs: value })).toThrow(
        /busyTimeoutMs/,
      );
      expect(existsSync(join(dir, 'bad.db'))).toBe(false);
    },
  );

  it('待ち時間 0 は許可する', () => {
    const db = open(join(dir, 'zero.db'), 0);
    expect(db.pragma('busy_timeout', { simple: true })).toBe(0);
  });

  it('getDb は繰り返し呼んでも同じ接続を返し、closeDb 後は開き直す', () => {
    vi.stubEnv('DATABASE_PATH', join(dir, 'x', 'app.db'));
    const first = getDb();
    expect(getDb()).toBe(first);
    expect(first.pragma('foreign_keys', { simple: true })).toBe(1);
    closeDb();
    expect(first.open).toBe(false);
    const second = getDb();
    expect(second).not.toBe(first);
    expect(second.open).toBe(true);
  });

  it('設定が不正なら getDb は設定名を含む例外にする', () => {
    vi.stubEnv('DATABASE_PATH', '');
    expect(() => getDb()).toThrow(/DATABASE_PATH/);
  });
});

describe('assertWalMode', () => {
  it('delete など WAL でないモードは、保存先とモードを含みローカルディスク限定を促す例外にする', () => {
    expect(() => assertWalMode('delete', 'Z:\\share\\app.db')).toThrow(/Z:\\share\\app\.db/);
    expect(() => assertWalMode('delete', 'Z:\\share\\app.db')).toThrow(/delete/);
    expect(() => assertWalMode('delete', 'Z:\\share\\app.db')).toThrow(/ローカルディスク/);
  });

  it('wal は通る', () => {
    expect(() => assertWalMode('wal', '/data/app.db')).not.toThrow();
  });

  it('memory は :memory: と空文字(一時 DB)のときだけ通る', () => {
    expect(() => assertWalMode('memory', ':memory:')).not.toThrow();
    expect(() => assertWalMode('memory', '')).not.toThrow();
    expect(() => assertWalMode('memory', '/data/app.db')).toThrow(/memory/);
  });
});
