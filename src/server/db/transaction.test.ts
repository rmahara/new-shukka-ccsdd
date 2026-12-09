import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import { runInTransaction } from '@/server/db/transaction';

const SHORT_BUSY_TIMEOUT_MS = 150;

describe('書き込みトランザクション', () => {
  let dir: string;
  let dbPath: string;
  const opened: Db[] = [];
  const open = (busyTimeoutMs = SHORT_BUSY_TIMEOUT_MS): Db => {
    const db = openDatabase(dbPath, { busyTimeoutMs });
    opened.push(db);
    return db;
  };
  const countRows = (db: Db): number =>
    (db.prepare('SELECT COUNT(*) AS c FROM t').get() as { c: number }).c;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-tx-'));
    dbPath = join(dir, 'app.db');
    open().exec('CREATE TABLE t (id INTEGER PRIMARY KEY, n INTEGER) STRICT');
  });
  afterEach(() => {
    for (const db of opened.splice(0)) {
      if (db.open) db.close();
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('正常終了なら戻り値を返し、変更が確定する', () => {
    const db = open();
    const result = runInTransaction(
      db,
      (tx) => tx.prepare('INSERT INTO t (n) VALUES (1)').run().changes,
    );
    expect(result).toBe(1);
    expect(countRows(open())).toBe(1);
  });

  it('途中で例外を投げると全体が取り消され、同じ例外が再送出される', () => {
    const db = open();
    const failure = new Error('途中で失敗');
    expect(() =>
      runInTransaction(db, (tx) => {
        tx.prepare('INSERT INTO t (n) VALUES (1)').run();
        tx.prepare('INSERT INTO t (n) VALUES (2)').run();
        throw failure;
      }),
    ).toThrow(failure);
    expect(countRows(db)).toBe(0);
    expect(db.inTransaction).toBe(false);
  });

  it('Promise を返す関数は例外にし、変更を取り消す', () => {
    const db = open();
    const asyncFn = ((tx: Db) => {
      tx.prepare('INSERT INTO t (n) VALUES (1)').run();
      return Promise.resolve(1);
    }) as unknown as (tx: Db) => number;
    expect(() => runInTransaction(db, asyncFn)).toThrow(/同期/);
    expect(countRows(db)).toBe(0);
  });

  it('入れ子で呼ぶと内側だけ取り消せる(SAVEPOINT)', () => {
    const db = open();
    runInTransaction(db, (tx) => {
      tx.prepare('INSERT INTO t (n) VALUES (1)').run();
      expect(() =>
        runInTransaction(tx, (inner) => {
          inner.prepare('INSERT INTO t (n) VALUES (2)').run();
          throw new Error('内側で失敗');
        }),
      ).toThrow('内側で失敗');
    });
    expect(countRows(db)).toBe(1);
  });

  it('他の接続が書き込みトランザクションを開いている間は、待ち時間の後に SQLITE_BUSY で失敗する', () => {
    const holder = open();
    const writer = open();
    holder.exec('BEGIN IMMEDIATE');
    try {
      const started = Date.now();
      let caught: unknown;
      try {
        runInTransaction(writer, (tx) => tx.prepare('INSERT INTO t (n) VALUES (1)').run());
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(Error);
      expect((caught as { code?: string }).code).toBe('SQLITE_BUSY');
      expect(Date.now() - started).toBeGreaterThanOrEqual(SHORT_BUSY_TIMEOUT_MS - 20);
    } finally {
      holder.exec('ROLLBACK');
    }
    expect(countRows(writer)).toBe(0);
  });

  it('先のトランザクション終了後の「最大値+1」採番が、2接続から順に行っても重複しない', () => {
    const a = open();
    const b = open();
    const nextNumber = (tx: Db): number => {
      const row = tx.prepare('SELECT COALESCE(MAX(n), 0) + 1 AS next FROM t').get() as {
        next: number;
      };
      tx.prepare('INSERT INTO t (n) VALUES (?)').run(row.next);
      return row.next;
    };
    const numbers = [a, b, a, b, b, a].map((db) => runInTransaction(db, nextNumber));
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6]);
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});
