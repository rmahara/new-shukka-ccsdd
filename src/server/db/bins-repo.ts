import type { BinRow } from '@/domain/master/bin';
import type { MaterialKind } from '@/domain/master/material-kind';
import type { Db } from '@/server/db/connection';

/** bins テーブルの行(DB の列名)。is_active は 0/1。 */
interface BinDbRow {
  bin_no: number;
  material_kind: MaterialKind;
  material_name: string | null;
  weigh_decimals: number;
  is_active: number;
  bin_symbol: string | null;
}

interface CountRow {
  c: number;
}
interface OwnerRow {
  bin_no: number;
}

const SELECT_COLUMNS =
  'bin_no, material_kind, material_name, weigh_decimals, is_active, bin_symbol';
const SELECT_ALL_SQL = `SELECT ${SELECT_COLUMNS} FROM bins ORDER BY bin_no`;
const SELECT_ONE_SQL = `SELECT ${SELECT_COLUMNS} FROM bins WHERE bin_no = ?`;
const INSERT_SQL =
  'INSERT INTO bins (bin_no, material_kind, material_name, weigh_decimals, is_active, bin_symbol) ' +
  'VALUES (?, ?, ?, ?, ?, ?)';
const UPDATE_SQL =
  'UPDATE bins SET material_kind = ?, material_name = ?, weigh_decimals = ?, is_active = ?, bin_symbol = ? ' +
  'WHERE bin_no = ?';
const DELETE_SQL = 'DELETE FROM bins WHERE bin_no = ?';
// 使用の有無に関わらず区分内のビン数を数える(3.6)。除外が NULL のときは除外しない。
const COUNT_KIND_SQL =
  'SELECT COUNT(*) AS c FROM bins WHERE material_kind = ? AND (? IS NULL OR bin_no <> ?)';
// ux_bins_bin_symbol_nocase(lower(bin_symbol))と同じ式で照合する(3.4)。
const SYMBOL_OWNER_SQL =
  'SELECT bin_no FROM bins WHERE lower(bin_symbol) = lower(?) AND (? IS NULL OR bin_no <> ?) ' +
  'ORDER BY bin_no LIMIT 1';
const COUNT_MIX_SQL = 'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE bin_no = ?';
const COUNT_BATCH_SQL = 'SELECT COUNT(*) AS c FROM batch_records WHERE bin_no = ?';
const COUNT_INSTRUCTED_SQL = 'SELECT COUNT(*) AS c FROM plan_instructed_amounts WHERE bin_no = ?';

/** DB の行を画面・domain 共通の行にする。 */
const toBinRow = (row: BinDbRow): BinRow => ({
  binNo: row.bin_no,
  materialKind: row.material_kind,
  materialName: row.material_name,
  weighDecimals: row.weigh_decimals,
  isActive: row.is_active === 1,
  binSymbol: row.bin_symbol,
});

/** ビンをビン番号順に返す。 */
export function listBins(db: Db): readonly BinRow[] {
  return (db.prepare(SELECT_ALL_SQL).all() as BinDbRow[]).map(toBinRow);
}

/** ビンを 1 件返す。なければ undefined。 */
export function findBin(db: Db, binNo: number): BinRow | undefined {
  const row = db.prepare(SELECT_ONE_SQL).get(binNo) as BinDbRow | undefined;
  return row === undefined ? undefined : toBinRow(row);
}

/** ビンを追加する。ビン番号・ビン記号(大文字小文字無視)が重複すれば一意制約の例外を投げる。 */
export function insertBin(db: Db, row: BinRow): void {
  db.prepare(INSERT_SQL).run(
    row.binNo,
    row.materialKind,
    row.materialName,
    row.weighDecimals,
    row.isActive ? 1 : 0,
    row.binSymbol,
  );
}

/** ビン番号が一致するビンを更新し、更新件数を返す(0 = 対象なし)。 */
export function updateBin(db: Db, row: BinRow): number {
  return db
    .prepare(UPDATE_SQL)
    .run(
      row.materialKind,
      row.materialName,
      row.weighDecimals,
      row.isActive ? 1 : 0,
      row.binSymbol,
      row.binNo,
    ).changes;
}

/** ビンを削除し、削除件数を返す。使われていれば外部キー制約の例外を投げる。 */
export function deleteBin(db: Db, binNo: number): number {
  return db.prepare(DELETE_SQL).run(binNo).changes;
}

/** 区分内のビン数(未使用も数える)。exceptBinNo のビンは数えない。 */
export function countBinsOfKind(db: Db, kind: MaterialKind, exceptBinNo: number | null): number {
  const row = db.prepare(COUNT_KIND_SQL).get(kind, exceptBinNo, exceptBinNo) as CountRow;
  return row.c;
}

/**
 * ビン記号を持つビンのビン番号を返す(大文字小文字を区別しない)。なければ null。
 * exceptBinNo を指定すると、そのビン(更新時の自分自身)は照合から除く。
 */
export function findBinSymbolOwner(
  db: Db,
  symbol: string,
  exceptBinNo: number | null = null,
): number | null {
  const row = db.prepare(SYMBOL_OWNER_SQL).get(symbol, exceptBinNo, exceptBinNo) as
    OwnerRow | undefined;
  return row === undefined ? null : row.bin_no;
}

export interface BinUsage {
  readonly mixRows: number;
  readonly batchRows: number;
  readonly instructedRows: number;
}

/** ビンを使っている配合表単位量・動荷重・出荷指示配合値の行数。 */
export function findBinUsage(db: Db, binNo: number): BinUsage {
  const mix = db.prepare(COUNT_MIX_SQL).get(binNo) as CountRow;
  const batch = db.prepare(COUNT_BATCH_SQL).get(binNo) as CountRow;
  const instructed = db.prepare(COUNT_INSTRUCTED_SQL).get(binNo) as CountRow;
  return { mixRows: mix.c, batchRows: batch.c, instructedRows: instructed.c };
}
