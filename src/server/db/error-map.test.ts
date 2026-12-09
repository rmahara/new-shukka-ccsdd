import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import { mapDbError, type DbErrorKind } from '@/server/db/error-map';
import { applyMigrations } from '@/server/db/migrate';
import { runInTransaction } from '@/server/db/transaction';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');
const SHORT_BUSY_TIMEOUT_MS = 150;

/** 例外を捕まえて返す。投げなければテストを失敗させる。 */
function catchError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('例外が発生しませんでした');
}

const coded = (code: string): Error => Object.assign(new Error('x'), { code });
const kindOf = (error: unknown): DbErrorKind => mapDbError(error).kind;

describe('DB エラーの分類(実際の制約違反・ロック・接続)', () => {
  let dir: string;
  let dbPath: string;
  const opened: Db[] = [];
  const open = (busyTimeoutMs = SHORT_BUSY_TIMEOUT_MS): Db => {
    const db = openDatabase(dbPath, { busyTimeoutMs });
    opened.push(db);
    return db;
  };
  let db: Db;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-errmap-'));
    dbPath = join(dir, 'app.db');
    db = open();
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    for (const handle of opened.splice(0)) {
      if (handle.open) handle.close();
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const insertContract = (code: string): void => {
    db.prepare('INSERT INTO contracts (contract_code) VALUES (?)').run(code);
  };
  const insertMix = (no: string): void => {
    db.prepare('INSERT INTO mixes (mix_no) VALUES (?)').run(no);
  };
  const insertBin = (no: number): void => {
    db.prepare('INSERT INTO bins (bin_no, material_kind) VALUES (?, 1)').run(no);
  };
  const insertPlan = (date: string, shipNo: number, contract: string, mix: string): void => {
    db.prepare(
      'INSERT INTO shipment_plans (ship_date, ship_no, branch_no, contract_code, mix_no) VALUES (?, ?, 1, ?, ?)',
    ).run(date, shipNo, contract, mix);
  };

  it('契約コードの主キー重複は conflict', () => {
    insertContract('C1');
    expect(kindOf(catchError(() => insertContract('C1')))).toBe('conflict');
  });

  it('複合主キー(mix_bin_amounts)の重複は conflict', () => {
    insertMix('M1');
    insertBin(1);
    const insert = (): void => {
      db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no) VALUES (?, ?)').run('M1', 1);
    };
    insert();
    expect(kindOf(catchError(insert))).toBe('conflict');
  });

  it('出荷予定の同日・同契約・同配合の重複(UNIQUE)は conflict', () => {
    insertContract('C1');
    insertMix('M1');
    insertPlan('2026-12-09', 1, 'C1', 'M1');
    expect(kindOf(catchError(() => insertPlan('2026-12-09', 2, 'C1', 'M1')))).toBe('conflict');
  });

  it('存在しない親を指す挿入(FK)は reference', () => {
    expect(kindOf(catchError(() => insertPlan('2026-12-09', 1, 'NONE', 'NONE')))).toBe('reference');
  });

  it('子がある親の削除(FK)は reference', () => {
    insertContract('C1');
    insertMix('M1');
    insertPlan('2026-12-09', 1, 'C1', 'M1');
    const error = catchError(() =>
      db.prepare('DELETE FROM contracts WHERE contract_code = ?').run('C1'),
    );
    expect(kindOf(error)).toBe('reference');
  });

  it('NOT NULL 違反は unexpected(アプリ検証の責務)', () => {
    const error = catchError(() =>
      db.prepare('INSERT INTO bins (bin_no, material_kind) VALUES (1, NULL)').run(),
    );
    expect(kindOf(error)).toBe('unexpected');
  });

  it('CHECK 違反(不正な日付)は unexpected(アプリ検証の責務)', () => {
    insertContract('C1');
    insertMix('M1');
    expect(kindOf(catchError(() => insertPlan('2026-02-30', 1, 'C1', 'M1')))).toBe('unexpected');
  });

  it('他の接続が書き込み中で待ち時間を超えたら busy', () => {
    const holder = open();
    const writer = open();
    holder.exec('BEGIN IMMEDIATE');
    try {
      const error = catchError(() =>
        runInTransaction(writer, (tx) =>
          tx.prepare('INSERT INTO contracts (contract_code) VALUES (?)').run('C9'),
        ),
      );
      expect(kindOf(error)).toBe('busy');
    } finally {
      holder.exec('ROLLBACK');
    }
  });

  it('開けない保存先(ディレクトリを指定)は SQLITE_CANTOPEN になり unavailable', () => {
    // openDatabase は親ディレクトリを自動作成するため、作成できても開けない「ディレクトリ」を渡す
    const error = catchError(() => openDatabase(dir));
    expect((error as { code?: string }).code).toMatch(/^SQLITE_CANTOPEN/);
    expect(kindOf(error)).toBe('unavailable');
  });
});

describe('DB エラーの分類(コードの判定)', () => {
  it.each([
    ['SQLITE_CONSTRAINT_PRIMARYKEY', 'conflict'],
    ['SQLITE_CONSTRAINT_UNIQUE', 'conflict'],
    ['SQLITE_CONSTRAINT_FOREIGNKEY', 'reference'],
    ['SQLITE_BUSY', 'busy'],
    ['SQLITE_BUSY_SNAPSHOT', 'busy'],
    ['SQLITE_BUSY_RECOVERY', 'busy'],
    ['SQLITE_LOCKED', 'busy'],
    ['SQLITE_LOCKED_SHAREDCACHE', 'busy'],
    ['SQLITE_CANTOPEN', 'unavailable'],
    ['SQLITE_CANTOPEN_ISDIR', 'unavailable'],
    ['SQLITE_IOERR', 'unavailable'],
    ['SQLITE_IOERR_READ', 'unavailable'],
    ['SQLITE_CONSTRAINT_NOTNULL', 'unexpected'],
    ['SQLITE_CONSTRAINT_CHECK', 'unexpected'],
    ['SQLITE_CONSTRAINT', 'unexpected'],
    ['SQLITE_READONLY', 'unexpected'],
    ['SQLITE_FULL', 'unexpected'],
    ['SQLITE_NOTADB', 'unexpected'],
    ['SQLITE_CORRUPT', 'unexpected'],
    ['SQLITE_ERROR', 'unexpected'],
  ] as const)('%s は %s', (code, expected) => {
    expect(kindOf(coded(code))).toBe(expected);
  });

  it.each([
    'SQLITE_BUSYX',
    'SQLITE_BUSY_',
    'SQLITE_BUSY__X',
    'SQLITE_BUSY_snapshot',
    'sqlite_busy',
    'XSQLITE_BUSY',
    'SQLITE_CANTOPENX',
    'SQLITE_IOERRX',
    'SQLITE_LOCKEDX',
    'SQLITE_CONSTRAINT_UNIQUEX',
    'SQLITE_CONSTRAINT_PRIMARYKEY_X',
    ' SQLITE_BUSY',
    '',
  ])('誤った形のコード「%s」は unexpected', (code) => {
    expect(kindOf(coded(code))).toBe('unexpected');
  });

  it.each([
    ['文字列', 'x'],
    ['null', null],
    ['undefined', undefined],
    ['数値', 42],
    ['素の Error', new Error('x')],
    ['code が数値のオブジェクト', { code: 5 }],
    ['code が別物のオブジェクト', { code: 'ENOENT' }],
    ['Error でないが code が SQLITE_BUSY のオブジェクト', { code: 'SQLITE_BUSY' }],
  ])('%s は unexpected', (_label, value) => {
    expect(kindOf(value)).toBe('unexpected');
  });

  it('結果は kind のみで、元の message やスタックを含まない', () => {
    const result = mapDbError(Object.assign(new Error('secret SQL'), { code: 'SQLITE_BUSY' }));
    expect(Object.keys(result)).toEqual(['kind']);
  });
});
