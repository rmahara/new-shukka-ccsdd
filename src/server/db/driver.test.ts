import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('DB ドライバの導入確認', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-driver-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('一時ファイルの DB を開いて書き込み・読み出しができる', () => {
    const db = new Database(join(dir, 'test.db'));
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT) STRICT');
    db.prepare('INSERT INTO t (id, v) VALUES (?, ?)').run(1, '3.30');
    const row = db.prepare('SELECT v FROM t WHERE id = ?').get(1) as { v: string };
    db.close();
    expect(row.v).toBe('3.30');
  });
});
