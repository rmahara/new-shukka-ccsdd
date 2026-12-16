import type { DayPlanNumber } from '@/domain/shukka/numbering';
import type { PlanKey } from '@/domain/shukka/keys';
import type { PlanRow } from '@/domain/shukka/plan';
import type { Db } from '@/server/db/connection';

/** 予定の保存項目(キー以外)。新規の追加で使う。 */
export interface PlanFields {
  readonly contractCode: string;
  readonly mixNo: string;
  readonly plannedQuantity: string;
  readonly startTime: string;
  readonly remarks: string | null;
}

/** 更新で変えられる項目(数量・開始時刻・備考のみ)。 */
export type PlanEditableFields = Pick<PlanFields, 'plannedQuantity' | 'startTime' | 'remarks'>;

/** 予定 + 契約・配合マスタの結合結果(DB の列名)。マスタが無ければ site_name / call_name は NULL。 */
interface PlanDbRow {
  ship_date: string;
  ship_no: number;
  branch_no: number;
  contract_code: string | null;
  mix_no: string | null;
  planned_quantity: string | null;
  start_time: string | null;
  remarks: string | null;
  site_name: string | null;
  call_name: string | null;
}

interface DateRow {
  ship_date: string;
}
interface NumberRow {
  contract_code: string | null;
  ship_no: number;
  branch_no: number;
}
interface KeyRow {
  ship_date: string;
  ship_no: number;
  branch_no: number;
}
interface CountRow {
  c: number;
}

const SELECT_DATES_SQL = 'SELECT DISTINCT ship_date FROM shipment_plans ORDER BY ship_date DESC';
// 現場名は契約、呼び方は配合のマスタから LEFT JOIN で付ける(マスタに無くても行を落とさない)。
const SELECT_PLANS_SQL =
  'SELECT p.ship_date, p.ship_no, p.branch_no, p.contract_code, p.mix_no, p.planned_quantity, ' +
  'p.start_time, p.remarks, c.site_name AS site_name, m.nominal_name AS call_name ' +
  'FROM shipment_plans p ' +
  'LEFT JOIN contracts c ON c.contract_code = p.contract_code ' +
  'LEFT JOIN mixes m ON m.mix_no = p.mix_no ' +
  'WHERE p.ship_date = ? ORDER BY p.ship_no, p.branch_no';
const SELECT_NUMBERS_SQL =
  'SELECT contract_code, ship_no, branch_no FROM shipment_plans WHERE ship_date = ? ' +
  'ORDER BY ship_no, branch_no';
const FIND_TRIPLE_SQL =
  'SELECT ship_date, ship_no, branch_no FROM shipment_plans ' +
  'WHERE ship_date = ? AND contract_code = ? AND mix_no = ?';
const INSERT_SQL =
  'INSERT INTO shipment_plans ' +
  '(ship_date, ship_no, branch_no, contract_code, mix_no, planned_quantity, start_time, remarks) ' +
  'VALUES (?, ?, ?, ?, ?, ?, ?, ?)';
const UPDATE_SQL =
  'UPDATE shipment_plans SET planned_quantity = ?, start_time = ?, remarks = ? ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ?';
const COUNT_TICKETS_SQL =
  'SELECT COUNT(*) AS c FROM shipment_tickets WHERE ship_date = ? AND ship_no = ? AND branch_no = ?';
const DELETE_AMOUNTS_SQL =
  'DELETE FROM plan_instructed_amounts WHERE ship_date = ? AND ship_no = ? AND branch_no = ?';
const DELETE_SQL =
  'DELETE FROM shipment_plans WHERE ship_date = ? AND ship_no = ? AND branch_no = ?';

/** DB の行を画面・domain 共通の行にする。NULL の必須相当の列は空文字にする。 */
const toRow = (row: PlanDbRow): PlanRow => ({
  shipDate: row.ship_date,
  shipNo: row.ship_no,
  branchNo: row.branch_no,
  contractCode: row.contract_code ?? '',
  mixNo: row.mix_no ?? '',
  plannedQuantity: row.planned_quantity ?? '',
  startTime: row.start_time ?? '',
  remarks: row.remarks,
  siteName: row.site_name,
  callName: row.call_name,
});

/** 予定のある出荷日を新しい順に返す。 */
export function listPlanDates(db: Db): readonly string[] {
  return (db.prepare(SELECT_DATES_SQL).all() as DateRow[]).map((r) => r.ship_date);
}

/** 出荷日の予定を出荷No・枝番の順に返す。現場名・呼び方はマスタに無ければ null。 */
export function listPlansOfDate(db: Db, date: string): readonly PlanRow[] {
  return (db.prepare(SELECT_PLANS_SQL).all(date) as PlanDbRow[]).map(toRow);
}

/** 出荷日の予定の番号一覧(採番の入力)。 */
export function listDayPlanNumbers(db: Db, date: string): readonly DayPlanNumber[] {
  return (db.prepare(SELECT_NUMBERS_SQL).all(date) as NumberRow[]).map((r) => ({
    contractCode: r.contract_code ?? '',
    shipNo: r.ship_no,
    branchNo: r.branch_no,
  }));
}

/** 同日・同契約・同配合の予定のキーを返す(重複の検出)。なければ undefined。 */
export function findPlanByTriple(
  db: Db,
  date: string,
  contractCode: string,
  mixNo: string,
): PlanKey | undefined {
  const row = db.prepare(FIND_TRIPLE_SQL).get(date, contractCode, mixNo) as KeyRow | undefined;
  return row === undefined
    ? undefined
    : { shipDate: row.ship_date, shipNo: row.ship_no, branchNo: row.branch_no };
}

/** 予定を追加する。キー・同日同契約同配合の重複は一意制約の例外を投げる。 */
export function insertPlan(db: Db, key: PlanKey, row: PlanFields): void {
  db.prepare(INSERT_SQL).run(
    key.shipDate,
    key.shipNo,
    key.branchNo,
    row.contractCode,
    row.mixNo,
    row.plannedQuantity,
    row.startTime,
    row.remarks,
  );
}

/** 数量・開始時刻・備考だけを更新し、更新件数を返す(0 = 対象なし)。 */
export function updatePlan(db: Db, key: PlanKey, fields: PlanEditableFields): number {
  return db
    .prepare(UPDATE_SQL)
    .run(
      fields.plannedQuantity,
      fields.startTime,
      fields.remarks,
      key.shipDate,
      key.shipNo,
      key.branchNo,
    ).changes;
}

/** 予定に紐づく伝票の件数。 */
export function countTicketsOfPlan(db: Db, key: PlanKey): number {
  const row = db.prepare(COUNT_TICKETS_SQL).get(key.shipDate, key.shipNo, key.branchNo) as CountRow;
  return row.c;
}

/**
 * 指示配合値 → 予定の順に削除し、予定の削除件数を返す。
 * 伝票があれば外部キー制約の例外を投げる(指示配合値の削除は呼び出し側のトランザクションで戻す)。
 */
export function deletePlan(db: Db, key: PlanKey): number {
  db.prepare(DELETE_AMOUNTS_SQL).run(key.shipDate, key.shipNo, key.branchNo);
  return db.prepare(DELETE_SQL).run(key.shipDate, key.shipNo, key.branchNo).changes;
}
