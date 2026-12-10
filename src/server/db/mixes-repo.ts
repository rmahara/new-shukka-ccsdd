import type { MixHeaderRow } from '@/domain/master/mix-header';
import type { MixRowStored, ValidMixRow } from '@/domain/master/mix-rows';
import type { DecimalText } from '@/domain/numeric/decimal';
import type { Db } from '@/server/db/connection';

/** 配合ヘッダとビンごとの行。 */
export interface MixDetail {
  readonly header: MixHeaderRow;
  readonly rows: readonly MixRowStored[];
}

/** mixes テーブルの行(DB の列名)。小数列は TEXT のまま持つ。 */
interface MixDbRow {
  mix_no: string;
  nominal_name: string | null;
  nominal_strength: number | null;
  slump_cm: number | null;
  max_aggregate_mm: number | null;
  cement_type: string | null;
  volume_factor: string | null;
  remarks: string | null;
  fine_aggregate_ratio: string | null;
}

/** mix_bin_amounts テーブルの行(DB の列名)。 */
interface AmountDbRow {
  mix_no: string;
  bin_no: number;
  input_amount: string | null;
  blend_ratio: string | null;
  unit_amount: string | null;
}

interface CountRow {
  c: number;
}

const HEADER_COLUMNS =
  'mix_no, nominal_name, nominal_strength, slump_cm, max_aggregate_mm, cement_type, ' +
  'volume_factor, remarks, fine_aggregate_ratio';
const SELECT_HEADERS_SQL = `SELECT ${HEADER_COLUMNS} FROM mixes ORDER BY mix_no`;
const SELECT_HEADER_SQL = `SELECT ${HEADER_COLUMNS} FROM mixes WHERE mix_no = ?`;
const SELECT_ROWS_SQL =
  'SELECT mix_no, bin_no, input_amount, blend_ratio, unit_amount FROM mix_bin_amounts ' +
  'WHERE mix_no = ? ORDER BY bin_no';
const SELECT_ALL_ROWS_SQL =
  'SELECT mix_no, bin_no, input_amount, blend_ratio, unit_amount FROM mix_bin_amounts ' +
  'ORDER BY mix_no, bin_no';
const INSERT_HEADER_SQL = `INSERT INTO mixes (${HEADER_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
const UPDATE_HEADER_SQL =
  'UPDATE mixes SET nominal_name = ?, nominal_strength = ?, slump_cm = ?, max_aggregate_mm = ?, ' +
  'cement_type = ?, volume_factor = ?, remarks = ?, fine_aggregate_ratio = ? WHERE mix_no = ?';
const INSERT_ROW_SQL =
  'INSERT INTO mix_bin_amounts (mix_no, bin_no, input_amount, unit_amount, blend_ratio) ' +
  'VALUES (?, ?, ?, ?, ?)';
const DELETE_ROWS_SQL = 'DELETE FROM mix_bin_amounts WHERE mix_no = ?';
const DELETE_HEADER_SQL = 'DELETE FROM mixes WHERE mix_no = ?';
const COUNT_TICKETS_SQL = 'SELECT COUNT(*) AS c FROM shipment_tickets WHERE mix_no = ?';
const COUNT_PLANS_SQL = 'SELECT COUNT(*) AS c FROM shipment_plans WHERE mix_no = ?';
const COUNT_AMOUNTS_SQL = 'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE mix_no = ?';
const EXISTS_TICKET_SQL = 'SELECT EXISTS(SELECT 1 FROM shipment_tickets WHERE mix_no = ?) AS c';

// 小数列は TEXT 列の文字列をそのまま DecimalText として扱う(桁を変えない)。
const asDecimal = (value: string | null): DecimalText | null => value as DecimalText | null;

const toHeader = (row: MixDbRow): MixHeaderRow => ({
  mixNo: row.mix_no,
  nominalName: row.nominal_name,
  nominalStrength: row.nominal_strength,
  slumpCm: row.slump_cm,
  maxAggregateMm: row.max_aggregate_mm,
  cementType: row.cement_type,
  volumeFactor: asDecimal(row.volume_factor),
  fineAggregateRatio: asDecimal(row.fine_aggregate_ratio),
  remarks: row.remarks,
});

const toStoredRow = (row: AmountDbRow): MixRowStored => ({
  binNo: row.bin_no,
  inputAmount: asDecimal(row.input_amount),
  ratio: asDecimal(row.blend_ratio),
  unitAmount: asDecimal(row.unit_amount),
});

/** 配合ヘッダを配合番号順に返す。 */
export function listMixes(db: Db): readonly MixHeaderRow[] {
  return (db.prepare(SELECT_HEADERS_SQL).all() as MixDbRow[]).map(toHeader);
}

/** shukka-flow の選択肢。label は呼び方(未登録なら配合番号)。配合番号順。 */
export function listMixOptions(db: Db): readonly { code: string; label: string }[] {
  return listMixes(db).map((header) => ({
    code: header.mixNo,
    label: header.nominalName ?? header.mixNo,
  }));
}

/** ヘッダとビン行(ビン番号順)を返す。配合がなければ undefined。 */
export function loadMixDetail(db: Db, mixNo: string): MixDetail | undefined {
  const header = db.prepare(SELECT_HEADER_SQL).get(mixNo) as MixDbRow | undefined;
  if (header === undefined) {
    return undefined;
  }
  const rows = (db.prepare(SELECT_ROWS_SQL).all(mixNo) as AmountDbRow[]).map(toStoredRow);
  return { header: toHeader(header), rows };
}

/** 全配合の配合番号→ビン行(ビン番号順)。行のない配合も空配列で含める。 */
export function listMixDetails(db: Db): ReadonlyMap<string, readonly MixRowStored[]> {
  const details = new Map<string, MixRowStored[]>();
  for (const header of listMixes(db)) {
    details.set(header.mixNo, []);
  }
  for (const row of db.prepare(SELECT_ALL_ROWS_SQL).all() as AmountDbRow[]) {
    details.get(row.mix_no)?.push(toStoredRow(row));
  }
  return details;
}

/** ヘッダを追加する。配合番号が重複すれば一意制約の例外を投げる。 */
function insertHeader(db: Db, header: MixHeaderRow): void {
  db.prepare(INSERT_HEADER_SQL).run(
    header.mixNo,
    header.nominalName,
    header.nominalStrength,
    header.slumpCm,
    header.maxAggregateMm,
    header.cementType,
    header.volumeFactor,
    header.remarks,
    header.fineAggregateRatio,
  );
}

/** ヘッダを更新し、更新件数を返す(0 = 対象なし)。 */
function updateHeader(db: Db, header: MixHeaderRow): number {
  return db
    .prepare(UPDATE_HEADER_SQL)
    .run(
      header.nominalName,
      header.nominalStrength,
      header.slumpCm,
      header.maxAggregateMm,
      header.cementType,
      header.volumeFactor,
      header.remarks,
      header.fineAggregateRatio,
      header.mixNo,
    ).changes;
}

/** ビン行を削除してから挿入し直す。挿入の失敗は例外としてそのまま伝える。 */
function replaceRows(db: Db, mixNo: string, rows: readonly ValidMixRow[]): void {
  db.prepare(DELETE_ROWS_SQL).run(mixNo);
  const insert = db.prepare(INSERT_ROW_SQL);
  for (const row of rows) {
    insert.run(mixNo, row.binNo, row.inputAmount, row.unitAmount, row.ratio);
  }
}

/**
 * 配合を保存し、ヘッダの更新件数を返す(new は 1、update で対象なしは 0)。
 * 0 のときビン行は触らない。全体の原子性は呼び出し側のトランザクションに任せる
 * (途中の失敗は例外で伝わるので、呼び出し側が全体を取り消せる)。
 */
export function saveMix(
  db: Db,
  header: MixHeaderRow,
  rows: readonly ValidMixRow[],
  mode: 'new' | 'update',
): number {
  let changed = 1;
  if (mode === 'new') {
    insertHeader(db, header);
  } else {
    changed = updateHeader(db, header);
  }
  if (changed > 0) {
    replaceRows(db, header.mixNo, rows);
  }
  return changed;
}

/** 配合を削除する(ビン行 → ヘッダの順)。 */
export function deleteMix(db: Db, mixNo: string): void {
  db.prepare(DELETE_ROWS_SQL).run(mixNo);
  db.prepare(DELETE_HEADER_SQL).run(mixNo);
}

const countOf = (db: Db, sql: string, mixNo: string): number =>
  (db.prepare(sql).get(mixNo) as CountRow).c;

/** 配合を使っている伝票・予定と、配合表単位量の行数。 */
export function countMixUsage(
  db: Db,
  mixNo: string,
): { tickets: number; plans: number; amountRows: number } {
  return {
    tickets: countOf(db, COUNT_TICKETS_SQL, mixNo),
    plans: countOf(db, COUNT_PLANS_SQL, mixNo),
    amountRows: countOf(db, COUNT_AMOUNTS_SQL, mixNo),
  };
}

/** 伝票で配合が使われているか(HG-10 の判定用)。 */
export function hasMixUsageByTickets(db: Db, mixNo: string): boolean {
  return countOf(db, EXISTS_TICKET_SQL, mixNo) > 0;
}
