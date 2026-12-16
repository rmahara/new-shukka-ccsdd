import { planKeyToString, type PlanKey, type TicketKey } from '@/domain/shukka/keys';
import { nextSequence } from '@/domain/shukka/numbering';
import type { TicketRow } from '@/domain/shukka/ticket';
import type { Db } from '@/server/db/connection';

/** 更新で変えられる項目(車番・製造量・発時刻のみ)。新規の追加でも使う。 */
export interface TicketEditableFields {
  readonly vehicleNo: string;
  readonly producedQuantity: string;
  readonly departureTime: string;
}

/** 伝票の追加で採番済みの番号(呼び出し側が保存の時点で決める)。 */
export interface TicketSeqs {
  readonly ticketSeq: number;
  readonly dailyTicketSeq: number;
}

/** 伝票へ写す予定の契約・配合。 */
export interface PlanSource {
  readonly contractCode: string;
  readonly mixNo: string;
}

/** 予定・伝票が存在しないことを示す値。 */
export const NONE = 'none';

/** 伝票 + 契約・配合マスタの結合結果(DB の列名)。マスタが無ければ site_name / call_name は NULL。 */
interface TicketDbRow {
  ship_date: string;
  ship_no: number;
  branch_no: number;
  ticket_seq: number;
  contract_code: string | null;
  mix_no: string | null;
  vehicle_no: string | null;
  produced_quantity: string | null;
  departure_time: string | null;
  daily_ticket_seq: number | null;
  site_name: string | null;
  call_name: string | null;
}

interface DateRow {
  ship_date: string | null;
}
interface PlanNumberRow {
  ship_no: number;
  branch_no: number;
}
interface TicketSeqRow {
  ship_no: number;
  branch_no: number;
  ticket_seq: number;
}
interface DailySeqRow {
  daily_ticket_seq: number | null;
}
interface PlanSourceRow {
  contract_code: string | null;
  mix_no: string | null;
}
interface CountRow {
  c: number;
}

// 現場名は契約、呼び方は配合のマスタから LEFT JOIN で付ける(マスタに無くても行を落とさない)。
const SELECT_TICKETS_SQL =
  'SELECT t.ship_date, t.ship_no, t.branch_no, t.ticket_seq, t.contract_code, t.mix_no, ' +
  't.vehicle_no, t.produced_quantity, t.departure_time, t.daily_ticket_seq, ' +
  'c.site_name AS site_name, m.nominal_name AS call_name ' +
  'FROM shipment_tickets t ' +
  'LEFT JOIN contracts c ON c.contract_code = t.contract_code ' +
  'LEFT JOIN mixes m ON m.mix_no = t.mix_no ' +
  'WHERE t.ship_date = ? ' +
  'ORDER BY t.departure_time, t.ship_no, t.branch_no, t.ticket_seq';
const LATEST_DATE_SQL = 'SELECT MAX(ship_date) AS ship_date FROM shipment_tickets';
const SELECT_DAY_PLANS_SQL =
  'SELECT ship_no, branch_no FROM shipment_plans WHERE ship_date = ? ORDER BY ship_no, branch_no';
const SELECT_DAY_TICKET_SEQS_SQL =
  'SELECT ship_no, branch_no, ticket_seq FROM shipment_tickets WHERE ship_date = ?';
const SELECT_PLAN_TICKET_SEQS_SQL =
  'SELECT ship_no, branch_no, ticket_seq FROM shipment_tickets ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ?';
const SELECT_DAILY_SEQS_SQL = 'SELECT daily_ticket_seq FROM shipment_tickets WHERE ship_date = ?';
const SELECT_PLAN_SOURCE_SQL =
  'SELECT contract_code, mix_no FROM shipment_plans ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ?';
const SELECT_TICKET_SQL =
  'SELECT ticket_seq FROM shipment_tickets ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ? AND ticket_seq = ?';
// 契約・配合は予定の値を SELECT で写す。予定が無ければ 0 件挿入になる。
const INSERT_FROM_PLAN_SQL =
  'INSERT INTO shipment_tickets ' +
  '(ship_date, ship_no, branch_no, ticket_seq, contract_code, mix_no, ' +
  'vehicle_no, produced_quantity, departure_time, daily_ticket_seq) ' +
  'SELECT ship_date, ship_no, branch_no, ?, contract_code, mix_no, ?, ?, ?, ? ' +
  'FROM shipment_plans WHERE ship_date = ? AND ship_no = ? AND branch_no = ?';
const UPDATE_SQL =
  'UPDATE shipment_tickets SET vehicle_no = ?, produced_quantity = ?, departure_time = ? ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ? AND ticket_seq = ?';
const COUNT_BATCHES_SQL =
  'SELECT COUNT(DISTINCT batch_no) AS c FROM batch_records ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ? AND ticket_seq = ?';
const DELETE_SQL =
  'DELETE FROM shipment_tickets ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ? AND ticket_seq = ?';

/** DB の行を画面・domain 共通の行にする。NULL の列は空文字(当日伝票累計台数は 0)にする。 */
const toRow = (row: TicketDbRow): TicketRow => ({
  shipDate: row.ship_date,
  shipNo: row.ship_no,
  branchNo: row.branch_no,
  ticketSeq: row.ticket_seq,
  contractCode: row.contract_code ?? '',
  mixNo: row.mix_no ?? '',
  vehicleNo: row.vehicle_no ?? '',
  producedQuantity: row.produced_quantity ?? '',
  departureTime: row.departure_time ?? '',
  dailyTicketSeq: row.daily_ticket_seq ?? 0,
  siteName: row.site_name,
  callName: row.call_name,
});

/** 出荷日の伝票を 発時刻 → 出荷No → 枝番 → 伝票No の順に返す。 */
export function listTicketsOfDate(db: Db, date: string): readonly TicketRow[] {
  return (db.prepare(SELECT_TICKETS_SQL).all(date) as TicketDbRow[]).map(toRow);
}

/** 伝票のある最新の出荷日。伝票が 1 件も無ければ undefined。 */
export function latestTicketDate(db: Db): string | undefined {
  const row = db.prepare(LATEST_DATE_SQL).get() as DateRow;
  return row.ship_date ?? undefined;
}

/** 予定の伝票No の最大 + 1(伝票が無ければ 1)。最大を消せばその番号を再利用する。 */
export function nextTicketSeqOfPlan(db: Db, key: PlanKey): number {
  const rows = db
    .prepare(SELECT_PLAN_TICKET_SEQS_SQL)
    .all(key.shipDate, key.shipNo, key.branchNo) as TicketSeqRow[];
  return nextSequence(rows.map((r) => r.ticket_seq));
}

/** 出荷日の当日伝票累計台数の最大 + 1。NULL のデータは数えない。 */
export function nextDailyTicketSeq(db: Db, date: string): number {
  const rows = db.prepare(SELECT_DAILY_SEQS_SQL).all(date) as DailySeqRow[];
  return nextSequence(rows.map((r) => r.daily_ticket_seq));
}

/**
 * 出荷日の予定ごとの次の伝票No(キーは `planKeyToString`。伝票の無い予定は 1)と、
 * 日の次の当日伝票累計台数(目安)。
 */
export function nextTicketNumbers(
  db: Db,
  date: string,
): { readonly byPlan: ReadonlyMap<string, number>; readonly dailySeq: number } {
  const plans = db.prepare(SELECT_DAY_PLANS_SQL).all(date) as PlanNumberRow[];
  const tickets = db.prepare(SELECT_DAY_TICKET_SEQS_SQL).all(date) as TicketSeqRow[];
  const byPlan = new Map<string, number>();
  for (const plan of plans) {
    const key: PlanKey = { shipDate: date, shipNo: plan.ship_no, branchNo: plan.branch_no };
    const seqs = tickets
      .filter((t) => t.ship_no === plan.ship_no && t.branch_no === plan.branch_no)
      .map((t) => t.ticket_seq);
    byPlan.set(planKeyToString(key), nextSequence(seqs));
  }
  return { byPlan, dailySeq: nextDailyTicketSeq(db, date) };
}

/** 予定があれば契約・配合(NULL は空文字)を返し、無ければ 'none'。 */
export function findPlanSource(db: Db, key: PlanKey): PlanSource | typeof NONE {
  const row = db.prepare(SELECT_PLAN_SOURCE_SQL).get(key.shipDate, key.shipNo, key.branchNo) as
    PlanSourceRow | undefined;
  return row === undefined
    ? NONE
    : { contractCode: row.contract_code ?? '', mixNo: row.mix_no ?? '' };
}

/** 伝票があればそのキーを返し、無ければ 'none'(バッチの保存で親の確認に使う)。 */
export function findTicket(db: Db, key: TicketKey): TicketKey | typeof NONE {
  const row = db
    .prepare(SELECT_TICKET_SQL)
    .get(key.shipDate, key.shipNo, key.branchNo, key.ticketSeq);
  return row === undefined ? NONE : key;
}

/**
 * 契約・配合を予定から写して伝票を追加し、キーを返す。
 * 予定が無ければ例外(呼び出し側は先に `findPlanSource` で確認する)。キー重複は一意制約の例外。
 */
export function insertTicketFromPlan(
  db: Db,
  planKey: PlanKey,
  seqs: TicketSeqs,
  fields: TicketEditableFields,
): TicketKey {
  const { changes } = db
    .prepare(INSERT_FROM_PLAN_SQL)
    .run(
      seqs.ticketSeq,
      fields.vehicleNo,
      fields.producedQuantity,
      fields.departureTime,
      seqs.dailyTicketSeq,
      planKey.shipDate,
      planKey.shipNo,
      planKey.branchNo,
    );
  if (changes === 0) {
    throw new Error('伝票の元になる予定が見つかりません');
  }
  return { ...planKey, ticketSeq: seqs.ticketSeq };
}

/** 車番・製造量・発時刻だけを更新し、更新件数を返す(0 = 対象なし)。 */
export function updateTicket(db: Db, key: TicketKey, fields: TicketEditableFields): number {
  return db
    .prepare(UPDATE_SQL)
    .run(
      fields.vehicleNo,
      fields.producedQuantity,
      fields.departureTime,
      key.shipDate,
      key.shipNo,
      key.branchNo,
      key.ticketSeq,
    ).changes;
}

/** 伝票に紐づくバッチの件数(バッチ数の種類。ビンごとの行は 1 つと数える)。 */
export function countBatchesOfTicket(db: Db, key: TicketKey): number {
  const row = db
    .prepare(COUNT_BATCHES_SQL)
    .get(key.shipDate, key.shipNo, key.branchNo, key.ticketSeq) as CountRow;
  return row.c;
}

/** 伝票を削除し、削除件数を返す。バッチがあれば外部キー制約の例外を投げる。 */
export function deleteTicket(db: Db, key: TicketKey): number {
  return db.prepare(DELETE_SQL).run(key.shipDate, key.shipNo, key.branchNo, key.ticketSeq).changes;
}
