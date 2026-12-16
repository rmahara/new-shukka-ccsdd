import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BinRow } from '@/domain/master/bin';
import {
  countBinsOfKind,
  deleteBin,
  findBin,
  findBinSymbolOwner,
  findBinUsage,
  insertBin,
  listBins,
  updateBin,
} from '@/server/db/bins-repo';
import { openDatabase, type Db } from '@/server/db/connection';
import { mapDbError } from '@/server/db/error-map';
import { applyMigrations } from '@/server/db/migrate';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');

const fullRow: BinRow = {
  binNo: 1,
  materialKind: 1,
  materialName: 'セメントA',
  weighDecimals: 2,
  isActive: true,
  binSymbol: 'C1',
};
const sparseRow: BinRow = {
  binNo: 2,
  materialKind: 4,
  materialName: null,
  weighDecimals: 0,
  isActive: false,
  binSymbol: null,
};

/** 例外を捕まえて返す(投げられなければ undefined)。 */
const catchError = (action: () => void): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('ビンのリポジトリ', () => {
  let dir: string;
  let db: Db;

  /** 配合表単位量を 1 行入れる(親の配合ヘッダも入れる)。 */
  const insertMixAmount = (mixNo: string, binNo: number): void => {
    db.prepare('INSERT OR IGNORE INTO mixes (mix_no) VALUES (?)').run(mixNo);
    db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no) VALUES (?, ?)').run(mixNo, binNo);
  };
  /** 動荷重を 1 行入れる(親の予定・伝票も入れる)。 */
  const insertBatchRecord = (batchNo: number, binNo: number): void => {
    db.prepare(
      "INSERT OR IGNORE INTO shipment_plans (ship_date, ship_no, branch_no) VALUES ('2026-12-10', 1, 1)",
    ).run();
    db.prepare(
      "INSERT OR IGNORE INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq) VALUES ('2026-12-10', 1, 1, 1)",
    ).run();
    db.prepare(
      "INSERT INTO batch_records (ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no) VALUES ('2026-12-10', 1, 1, 1, ?, ?)",
    ).run(batchNo, binNo);
  };

  /** 出荷指示配合値を 1 行入れる(親の予定も入れる)。 */
  const insertInstructedAmount = (binNo: number): void => {
    db.prepare(
      "INSERT OR IGNORE INTO shipment_plans (ship_date, ship_no, branch_no) VALUES ('2026-12-10', 1, 1)",
    ).run();
    db.prepare(
      "INSERT INTO plan_instructed_amounts (ship_date, ship_no, branch_no, bin_no, instructed_amount) VALUES ('2026-12-10', 1, 1, ?, '100')",
    ).run(binNo);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-bins-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('保存した行を取り出すと一致する(材料名・ビン記号の NULL と有効フラグを含む)', () => {
    insertBin(db, fullRow);
    insertBin(db, sparseRow);
    expect(findBin(db, 1)).toEqual(fullRow);
    expect(findBin(db, 2)).toEqual(sparseRow);
  });

  it('存在しないビン番号の取得は undefined', () => {
    expect(findBin(db, 99)).toBeUndefined();
  });

  it('一覧はビン番号順に返し、空のときは空配列', () => {
    expect(listBins(db)).toEqual([]);
    insertBin(db, { ...sparseRow, binNo: 10 });
    insertBin(db, fullRow);
    insertBin(db, sparseRow);
    expect(listBins(db).map((row) => row.binNo)).toEqual([1, 2, 10]);
  });

  it('同じビン番号の追加は主キー制約で拒否され conflict に分類される', () => {
    insertBin(db, fullRow);
    const caught = catchError(() => insertBin(db, { ...sparseRow, binNo: 1 }));
    expect(caught).toBeInstanceOf(Error);
    expect(mapDbError(caught).kind).toBe('conflict');
    expect(findBin(db, 1)).toEqual(fullRow);
  });

  it('大文字小文字だけ違うビン記号の追加は一意制約で拒否され conflict に分類される', () => {
    insertBin(db, fullRow);
    const caught = catchError(() => insertBin(db, { ...sparseRow, binSymbol: 'c1' }));
    expect(caught).toBeInstanceOf(Error);
    expect(mapDbError(caught).kind).toBe('conflict');
  });

  it('ビン記号が NULL のビンは複数追加できる', () => {
    insertBin(db, sparseRow);
    insertBin(db, { ...sparseRow, binNo: 3 });
    expect(listBins(db)).toHaveLength(2);
  });

  it('更新は更新件数を返し、キー以外の項目を書き換える', () => {
    insertBin(db, fullRow);
    const changed: BinRow = {
      binNo: 1,
      materialKind: 3,
      materialName: null,
      weighDecimals: 3,
      isActive: false,
      binSymbol: null,
    };
    expect(updateBin(db, changed)).toBe(1);
    expect(findBin(db, 1)).toEqual(changed);
    expect(updateBin(db, { ...fullRow, binNo: 99 })).toBe(0);
    expect(findBin(db, 99)).toBeUndefined();
  });

  it('削除は削除件数を返す', () => {
    insertBin(db, fullRow);
    expect(deleteBin(db, 1)).toBe(1);
    expect(deleteBin(db, 1)).toBe(0);
    expect(findBin(db, 1)).toBeUndefined();
  });

  it('使われているビンの削除は外部キー制約で拒否され reference に分類される', () => {
    insertBin(db, fullRow);
    insertMixAmount('M1', 1);
    const caught = catchError(() => deleteBin(db, 1));
    expect(mapDbError(caught).kind).toBe('reference');
    expect(findBin(db, 1)).toEqual(fullRow);
  });

  it('区分内のビン数は未使用(無効)のビンも数え、除外指定した自分自身は数えない', () => {
    insertBin(db, { ...fullRow, binNo: 4, materialKind: 4, binSymbol: 'S1' });
    insertBin(db, { ...fullRow, binNo: 5, materialKind: 4, binSymbol: 'S2', isActive: false });
    insertBin(db, { ...fullRow, binNo: 6, materialKind: 5, binSymbol: 'G1' });
    expect(countBinsOfKind(db, 4, null)).toBe(2);
    expect(countBinsOfKind(db, 4, 5)).toBe(1);
    expect(countBinsOfKind(db, 4, 99)).toBe(2);
    expect(countBinsOfKind(db, 5, null)).toBe(1);
    expect(countBinsOfKind(db, 6, null)).toBe(0);
  });

  it('ビン記号の所有者は大文字小文字を区別せず探し、なければ null', () => {
    insertBin(db, fullRow);
    expect(findBinSymbolOwner(db, 'C1')).toBe(1);
    expect(findBinSymbolOwner(db, 'c1')).toBe(1);
    expect(findBinSymbolOwner(db, 'X9')).toBeNull();
  });

  it('ビン記号の所有者は除外指定したビン(自分自身)を数えない', () => {
    insertBin(db, fullRow);
    expect(findBinSymbolOwner(db, 'c1', 1)).toBeNull();
    expect(findBinSymbolOwner(db, 'c1', 2)).toBe(1);
    expect(findBinSymbolOwner(db, 'c1', null)).toBe(1);
  });

  it('使用状況は配合表単位量・動荷重・出荷指示配合値の行数をビンごとに数える', () => {
    insertBin(db, fullRow);
    insertBin(db, { ...sparseRow, binNo: 3 });
    expect(findBinUsage(db, 1)).toEqual({ mixRows: 0, batchRows: 0, instructedRows: 0 });
    insertMixAmount('M1', 1);
    insertMixAmount('M2', 1);
    insertMixAmount('M1', 3);
    insertBatchRecord(1, 1);
    insertBatchRecord(2, 1);
    insertBatchRecord(3, 1);
    insertInstructedAmount(3);
    expect(findBinUsage(db, 1)).toEqual({ mixRows: 2, batchRows: 3, instructedRows: 0 });
    expect(findBinUsage(db, 3)).toEqual({ mixRows: 1, batchRows: 0, instructedRows: 1 });
    expect(findBinUsage(db, 99)).toEqual({ mixRows: 0, batchRows: 0, instructedRows: 0 });
  });
});
