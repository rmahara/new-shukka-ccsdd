import type { MaterialKind } from '@/domain/master/material-kind';
import type { DecimalText } from '@/domain/numeric/decimal';
import type {
  BatchDetailBin,
  BatchDetailStored,
  ValidBatchDetail,
} from '@/domain/shukka/batch-details';
import type { BatchRow } from '@/domain/shukka/batch';
import { batchKeyToString, ticketKeyToString, type BatchKey } from '@/domain/shukka/keys';
import { nextSequence } from '@/domain/shukka/numbering';
import type { Db } from '@/server/db/connection';

/** バッチのヘッダ(最小ビン番号の行)の DB の列名。 */
interface BatchHeaderDbRow {
  ship_date: string;
  ship_no: number;
  branch_no: number;
  ticket_seq: number;
  batch_no: number;
  daily_batch_seq: number | null;
  weigh_time: string | null;
  batch_volume: string | null;
}

interface BatchKeyDbRow {
  ship_date: string;
  ship_no: number;
  branch_no: number;
  ticket_seq: number;
  batch_no: number;
}

interface BatchDetailDbRow extends BatchKeyDbRow {
  bin_no: number;
  set_value: string | null;
  measured_value: string | null;
  surface_water_rate: string | null;
}

interface BinDbRow {
  bin_no: number;
  material_kind: MaterialKind;
  material_name: string | null;
  weigh_decimals: number;
  is_active: number;
  bin_symbol: string | null;
}

interface TicketKeyDbRow {
  ship_no: number;
  branch_no: number;
  ticket_seq: number;
}

interface BatchNoDbRow {
  ticket_seq: number;
  ship_no: number;
  branch_no: number;
  batch_no: number;
}

interface DailySeqDbRow {
  daily_batch_seq: number | null;
}

// ヘッダの値は同じバッチの行のうち、ビン番号が最小の行から取る。
// 計量時刻・当日累計バッチ数は NULL を先頭にする(SQLite は NULL を最小として並べる)。
const SELECT_BATCHES_SQL =
  'SELECT r.ship_date, r.ship_no, r.branch_no, r.ticket_seq, r.batch_no, ' +
  'r.daily_batch_seq, r.weigh_time, r.batch_volume ' +
  'FROM batch_records r ' +
  'WHERE r.ship_date = ? AND r.bin_no = (' +
  'SELECT MIN(m.bin_no) FROM batch_records m ' +
  'WHERE m.ship_date = r.ship_date AND m.ship_no = r.ship_no AND m.branch_no = r.branch_no ' +
  'AND m.ticket_seq = r.ticket_seq AND m.batch_no = r.batch_no) ' +
  'ORDER BY r.weigh_time, r.daily_batch_seq, r.ship_no, r.branch_no, r.ticket_seq, r.batch_no';
const SELECT_DETAILS_SQL =
  'SELECT ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no, ' +
  'set_value, measured_value, surface_water_rate ' +
  'FROM batch_records WHERE ship_date = ? ' +
  'ORDER BY ship_no, branch_no, ticket_seq, batch_no, bin_no';
const SELECT_BINS_SQL =
  'SELECT bin_no, material_kind, material_name, weigh_decimals, is_active, bin_symbol ' +
  'FROM bins ORDER BY bin_no';
const SELECT_DAY_TICKETS_SQL =
  'SELECT ship_no, branch_no, ticket_seq FROM shipment_tickets WHERE ship_date = ?';
const SELECT_DAY_BATCH_NOS_SQL =
  'SELECT DISTINCT ship_no, branch_no, ticket_seq, batch_no FROM batch_records WHERE ship_date = ?';
const SELECT_DAY_DAILY_SEQS_SQL = 'SELECT daily_batch_seq FROM batch_records WHERE ship_date = ?';
const SELECT_SEQ_OWNERS_SQL =
  'SELECT DISTINCT ship_date, ship_no, branch_no, ticket_seq, batch_no FROM batch_records ' +
  'WHERE ship_date = ? AND daily_batch_seq = ? ' +
  'ORDER BY ship_no, branch_no, ticket_seq, batch_no';
const DELETE_BATCH_SQL =
  'DELETE FROM batch_records ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ? AND ticket_seq = ? AND batch_no = ?';
const INSERT_BATCH_ROW_SQL =
  'INSERT INTO batch_records ' +
  '(ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no, daily_batch_seq, ' +
  'weigh_time, batch_volume, set_value, measured_value, surface_water_rate) ' +
  'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
const BATCH_EXISTS_SQL =
  'SELECT 1 AS found FROM batch_records ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ? AND ticket_seq = ? AND batch_no = ? LIMIT 1';

/** 当日累計バッチ数が未登録(NULL)のデータは 0 で返す(BatchRow は null を持たない)。 */
const toBatchRow = (row: BatchHeaderDbRow): BatchRow => ({
  shipDate: row.ship_date,
  shipNo: row.ship_no,
  branchNo: row.branch_no,
  ticketSeq: row.ticket_seq,
  batchNo: row.batch_no,
  dailyBatchSeq: row.daily_batch_seq ?? 0,
  weighTime: row.weigh_time,
  batchVolume: row.batch_volume,
});

const toBatchKey = (row: BatchKeyDbRow): BatchKey => ({
  shipDate: row.ship_date,
  shipNo: row.ship_no,
  branchNo: row.branch_no,
  ticketSeq: row.ticket_seq,
  batchNo: row.batch_no,
});

const isSameBatch = (a: BatchKey, b: BatchKey): boolean =>
  batchKeyToString(a) === batchKeyToString(b);

/** ビンの表示名。ビン番号 + 材料名(なければビン記号)。 */
const toBinLabel = (row: BinDbRow): string =>
  `ビン${String(row.bin_no)} ${row.material_name ?? row.bin_symbol ?? ''}`.trim();

/** 出荷日のバッチを、バッチごとに 1 行で返す(計量時刻の空を先頭 → 当日累計バッチ数 → 出荷No → 枝番 → 伝票No → バッチ数)。 */
export function listBatchesOfDate(db: Db, date: string): readonly BatchRow[] {
  return (db.prepare(SELECT_BATCHES_SQL).all(date) as BatchHeaderDbRow[]).map(toBatchRow);
}

/** 出荷日のバッチごとの保存済み明細(キーは `batchKeyToString`、ビン番号順)。値は保存された文字列(NULL は空文字)。 */
export function loadBatchDetailsOfDate(
  db: Db,
  date: string,
): ReadonlyMap<string, readonly BatchDetailStored[]> {
  const rows = db.prepare(SELECT_DETAILS_SQL).all(date) as BatchDetailDbRow[];
  const grouped = new Map<string, BatchDetailStored[]>();
  for (const row of rows) {
    const key = batchKeyToString(toBatchKey(row));
    const detail: BatchDetailStored = {
      binNo: row.bin_no,
      setValue: row.set_value ?? '',
      measuredValue: row.measured_value ?? '',
      surfaceWaterRate: row.surface_water_rate ?? '',
    };
    grouped.set(key, [...(grouped.get(key) ?? []), detail]);
  }
  return grouped;
}

/** 明細に表示するビン(使用中 + 登録済み)をビン番号順に返す。 */
export function listDetailBins(
  db: Db,
  stored: readonly BatchDetailStored[],
): readonly BatchDetailBin[] {
  const savedBinNos = new Set(stored.map((s) => s.binNo));
  return (db.prepare(SELECT_BINS_SQL).all() as BinDbRow[])
    .filter((row) => row.is_active === 1 || savedBinNos.has(row.bin_no))
    .map((row) => ({
      binNo: row.bin_no,
      weighDecimals: row.weigh_decimals,
      materialKind: row.material_kind,
      label: toBinLabel(row),
    }));
}

/**
 * 出荷日の伝票ごとの次のバッチ数(キーは `ticketKeyToString`。バッチの無い伝票は 1。最大を消せば再利用)と、
 * 日の次の当日累計バッチ数(目安)。
 */
export function nextBatchNumbers(
  db: Db,
  date: string,
): { readonly byTicket: ReadonlyMap<string, number>; readonly dailySeq: number } {
  const tickets = db.prepare(SELECT_DAY_TICKETS_SQL).all(date) as TicketKeyDbRow[];
  const batchNos = db.prepare(SELECT_DAY_BATCH_NOS_SQL).all(date) as BatchNoDbRow[];
  const byTicket = new Map<string, number>();
  for (const ticket of tickets) {
    const key = {
      shipDate: date,
      shipNo: ticket.ship_no,
      branchNo: ticket.branch_no,
      ticketSeq: ticket.ticket_seq,
    };
    const used = batchNos
      .filter(
        (b) =>
          b.ship_no === ticket.ship_no &&
          b.branch_no === ticket.branch_no &&
          b.ticket_seq === ticket.ticket_seq,
      )
      .map((b) => b.batch_no);
    byTicket.set(ticketKeyToString(key), nextSequence(used));
  }
  const seqs = db.prepare(SELECT_DAY_DAILY_SEQS_SQL).all(date) as DailySeqDbRow[];
  return { byTicket, dailySeq: nextSequence(seqs.map((s) => s.daily_batch_seq)) };
}

/** 出荷日にその当日累計バッチ数を使っている別のバッチ(exclude は除く)。無ければ undefined。 */
export function findDailySeqOwner(
  db: Db,
  date: string,
  seq: number,
  exclude: BatchKey | null,
): BatchKey | undefined {
  const owners = (db.prepare(SELECT_SEQ_OWNERS_SQL).all(date, seq) as BatchKeyDbRow[]).map(
    toBatchKey,
  );
  return owners.find((owner) => exclude === null || !isSameBatch(owner, exclude));
}

/** バッチ(伝票 + バッチ数)に 1 行でも登録があるか。 */
export function batchExists(db: Db, key: BatchKey): boolean {
  return (
    db
      .prepare(BATCH_EXISTS_SQL)
      .get(key.shipDate, key.shipNo, key.branchNo, key.ticketSeq, key.batchNo) !== undefined
  );
}

/** バッチ単位のヘッダの値。保存時は、そのバッチの全ビンの行に同じ値を入れる(7.10)。 */
export interface BatchHeaderValues {
  readonly dailyBatchSeq: number;
  readonly weighTime: string | null;
  readonly batchVolume: DecimalText | null;
}

/**
 * バッチを置き換えて保存する。そのバッチの行をすべて消し、入力のあるビン(rows)の行だけを、
 * 全行に同じヘッダの値で入れる。設定値・計量値・表面水率は渡された文字列のまま保存する。
 * 途中で失敗したら全体を取り消す(呼び出し側のトランザクションの中ならセーブポイントで、外なら単独で)。
 */
export function replaceBatch(
  db: Db,
  key: BatchKey,
  header: BatchHeaderValues,
  rows: readonly ValidBatchDetail[],
): void {
  const run = db.transaction(() => {
    db.prepare(DELETE_BATCH_SQL).run(
      key.shipDate,
      key.shipNo,
      key.branchNo,
      key.ticketSeq,
      key.batchNo,
    );
    const insert = db.prepare(INSERT_BATCH_ROW_SQL);
    for (const row of rows) {
      insert.run(
        key.shipDate,
        key.shipNo,
        key.branchNo,
        key.ticketSeq,
        key.batchNo,
        row.binNo,
        header.dailyBatchSeq,
        header.weighTime,
        header.batchVolume,
        row.setValue,
        row.measuredValue,
        row.surfaceWaterRate,
      );
    }
  });
  run();
}

/** バッチの全ビンの行を削除し、消した行数を返す(0 なら対象のバッチが無かった。9.2)。 */
export function deleteBatch(db: Db, key: BatchKey): number {
  return db
    .prepare(DELETE_BATCH_SQL)
    .run(key.shipDate, key.shipNo, key.branchNo, key.ticketSeq, key.batchNo).changes;
}
