import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ContractRow } from '@/domain/master/contract';
import {
  countContractUsage,
  deleteContract,
  findContract,
  findContractIgnoreCase,
  insertContract,
  listContractOptions,
  listContracts,
  updateContract,
} from '@/server/db/contracts-repo';
import { openDatabase, type Db } from '@/server/db/connection';
import { mapDbError } from '@/server/db/error-map';
import { applyMigrations } from '@/server/db/migrate';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');

const fullRow: ContractRow = {
  contractCode: 'K001',
  contractorName: '施工者A',
  siteName: '現場A',
  siteAddress: '東京都千代田区1-1',
  phone: '03-1234-5678',
  remarks: '備考A',
};
const sparseRow: ContractRow = {
  contractCode: 'K002',
  contractorName: null,
  siteName: null,
  siteAddress: null,
  phone: null,
  remarks: null,
};

describe('契約のリポジトリ', () => {
  let dir: string;
  let db: Db;

  /** 予定を 1 件入れる(契約コード以外は固定)。 */
  const insertPlan = (date: string, shipNo: number, contract: string): void => {
    db.prepare(
      'INSERT INTO shipment_plans (ship_date, ship_no, branch_no, contract_code) VALUES (?, ?, 1, ?)',
    ).run(date, shipNo, contract);
  };
  /** 伝票を 1 件入れる(親の予定も一緒に入れる)。 */
  const insertTicket = (date: string, shipNo: number, contract: string): void => {
    insertPlan(date, shipNo, contract);
    db.prepare(
      'INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, contract_code) VALUES (?, ?, 1, 1, ?)',
    ).run(date, shipNo, contract);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-contracts-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('保存した行を取り出すと一致する(任意項目の NULL を含む)', () => {
    insertContract(db, fullRow);
    insertContract(db, sparseRow);
    expect(findContract(db, 'K001')).toEqual(fullRow);
    expect(findContract(db, 'K002')).toEqual(sparseRow);
  });

  it('大文字小文字を無視した検索は、登録済みの表記の行を返す', () => {
    insertContract(db, fullRow);
    expect(findContractIgnoreCase(db, 'k001')).toEqual(fullRow);
    expect(findContractIgnoreCase(db, 'NONE')).toBeUndefined();
  });

  it('存在しない契約コードの取得は undefined', () => {
    expect(findContract(db, 'NONE')).toBeUndefined();
  });

  it('一覧は契約コード順に返す', () => {
    insertContract(db, { ...sparseRow, contractCode: 'K003' });
    insertContract(db, fullRow);
    insertContract(db, sparseRow);
    expect(listContracts(db).map((row) => row.contractCode)).toEqual(['K001', 'K002', 'K003']);
  });

  it('一覧は空のとき空配列を返す', () => {
    expect(listContracts(db)).toEqual([]);
  });

  it('同じ契約コードの追加は一意制約で拒否され conflict に分類される', () => {
    insertContract(db, fullRow);
    let caught: unknown;
    try {
      insertContract(db, { ...sparseRow, contractCode: 'K001' });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    expect(mapDbError(caught).kind).toBe('conflict');
    expect(findContract(db, 'K001')).toEqual(fullRow);
  });

  it('更新は更新件数を返し、キー以外の項目を書き換える', () => {
    insertContract(db, fullRow);
    const changed: ContractRow = { ...sparseRow, contractCode: 'K001', siteName: '現場B' };
    expect(updateContract(db, changed)).toBe(1);
    expect(findContract(db, 'K001')).toEqual(changed);
    expect(updateContract(db, { ...fullRow, contractCode: 'NONE' })).toBe(0);
    expect(findContract(db, 'NONE')).toBeUndefined();
  });

  it('削除は削除件数を返す', () => {
    insertContract(db, fullRow);
    expect(deleteContract(db, 'K001')).toBe(1);
    expect(deleteContract(db, 'K001')).toBe(0);
    expect(findContract(db, 'K001')).toBeUndefined();
  });

  it('使用件数は予定と伝票を契約コードごとに数える', () => {
    insertContract(db, fullRow);
    insertContract(db, sparseRow);
    expect(countContractUsage(db, 'K001')).toEqual({ tickets: 0, plans: 0 });
    insertPlan('2026-12-10', 1, 'K001');
    insertTicket('2026-12-10', 2, 'K001');
    insertTicket('2026-12-11', 1, 'K002');
    expect(countContractUsage(db, 'K001')).toEqual({ tickets: 1, plans: 2 });
    expect(countContractUsage(db, 'K002')).toEqual({ tickets: 1, plans: 1 });
    expect(countContractUsage(db, 'NONE')).toEqual({ tickets: 0, plans: 0 });
  });

  it('選択肢は契約コード順で、label は現場名(現場名が null なら契約コード)', () => {
    insertContract(db, sparseRow);
    insertContract(db, fullRow);
    expect(listContractOptions(db)).toEqual([
      { code: 'K001', label: '現場A' },
      { code: 'K002', label: 'K002' },
    ]);
  });
});
