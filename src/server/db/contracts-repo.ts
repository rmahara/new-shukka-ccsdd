import type { ContractRow } from '@/domain/master/contract';
import type { Db } from '@/server/db/connection';

/** contracts テーブルの行(DB の列名)。 */
interface ContractDbRow {
  contract_code: string;
  contractor_name: string | null;
  site_name: string | null;
  site_address: string | null;
  phone: string | null;
  remarks: string | null;
}

const SELECT_COLUMNS = 'contract_code, contractor_name, site_name, site_address, phone, remarks';
const SELECT_ALL_SQL = `SELECT ${SELECT_COLUMNS} FROM contracts ORDER BY contract_code`;
const SELECT_ONE_SQL = `SELECT ${SELECT_COLUMNS} FROM contracts WHERE contract_code = ?`;
const SELECT_ONE_NOCASE_SQL = `SELECT ${SELECT_COLUMNS} FROM contracts WHERE contract_code = ? COLLATE NOCASE`;
const INSERT_SQL =
  'INSERT INTO contracts (contract_code, contractor_name, site_name, site_address, phone, remarks) ' +
  'VALUES (?, ?, ?, ?, ?, ?)';
const UPDATE_SQL =
  'UPDATE contracts SET contractor_name = ?, site_name = ?, site_address = ?, phone = ?, remarks = ? ' +
  'WHERE contract_code = ?';
const DELETE_SQL = 'DELETE FROM contracts WHERE contract_code = ?';
const COUNT_TICKETS_SQL = 'SELECT COUNT(*) AS c FROM shipment_tickets WHERE contract_code = ?';
const COUNT_PLANS_SQL = 'SELECT COUNT(*) AS c FROM shipment_plans WHERE contract_code = ?';

/** DB の行を画面・domain 共通の行にする。 */
const toContractRow = (row: ContractDbRow): ContractRow => ({
  contractCode: row.contract_code,
  contractorName: row.contractor_name,
  siteName: row.site_name,
  siteAddress: row.site_address,
  phone: row.phone,
  remarks: row.remarks,
});

/** 契約を契約コード順に返す。 */
export function listContracts(db: Db): readonly ContractRow[] {
  return (db.prepare(SELECT_ALL_SQL).all() as ContractDbRow[]).map(toContractRow);
}

/** shukka-flow の選択肢。label は現場名(現場名が未登録なら契約コード)。契約コード順。 */
export function listContractOptions(db: Db): readonly { code: string; label: string }[] {
  return listContracts(db).map((row) => ({
    code: row.contractCode,
    label: row.siteName ?? row.contractCode,
  }));
}

/** 契約を 1 件返す。なければ undefined。 */
export function findContract(db: Db, code: string): ContractRow | undefined {
  const row = db.prepare(SELECT_ONE_SQL).get(code) as ContractDbRow | undefined;
  return row === undefined ? undefined : toContractRow(row);
}

/**
 * 大文字小文字を区別せずに契約を 1 件返す(契約コードは区別しない。現行の確認結果)。
 * 新規登録の重複判定に使う。なければ undefined。
 */
export function findContractIgnoreCase(db: Db, code: string): ContractRow | undefined {
  const row = db.prepare(SELECT_ONE_NOCASE_SQL).get(code) as ContractDbRow | undefined;
  return row === undefined ? undefined : toContractRow(row);
}

/** 契約を追加する。契約コードが重複すれば主キー制約の例外を投げる。 */
export function insertContract(db: Db, row: ContractRow): void {
  db.prepare(INSERT_SQL).run(
    row.contractCode,
    row.contractorName,
    row.siteName,
    row.siteAddress,
    row.phone,
    row.remarks,
  );
}

/** 契約コードが一致する契約を更新し、更新件数を返す(0 = 対象なし)。 */
export function updateContract(db: Db, row: ContractRow): number {
  return db
    .prepare(UPDATE_SQL)
    .run(
      row.contractorName,
      row.siteName,
      row.siteAddress,
      row.phone,
      row.remarks,
      row.contractCode,
    ).changes;
}

/** 契約を削除し、削除件数を返す。予定・伝票から参照されていれば外部キー制約の例外を投げる。 */
export function deleteContract(db: Db, code: string): number {
  return db.prepare(DELETE_SQL).run(code).changes;
}

/** 契約を使っている伝票・予定の件数。 */
export function countContractUsage(db: Db, code: string): { tickets: number; plans: number } {
  const tickets = db.prepare(COUNT_TICKETS_SQL).get(code) as { c: number };
  const plans = db.prepare(COUNT_PLANS_SQL).get(code) as { c: number };
  return { tickets: tickets.c, plans: plans.c };
}
