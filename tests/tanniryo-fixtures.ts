/*
 * 単位量計算(tanniryo-calc)のテスト用の下ごしらえ(タスク 1.3)。
 * - 設定値(判定基準・差の桁)を settings に SQL で直接入れる
 * - 1 伝票ぶんのバッチ(練量・計量時刻・全ビン)を batch_records に SQL で直接入れる
 * - サンプル(一時 DB)の生の SQL から、伝票ごとの入力(TicketInput)を独立に組み立てる
 * 本番の読み込み(tanniryo-repo)・settings のリポジトリ・src/domain/tanniryo のロジックは使わない
 * (型の import type だけ)。本番の読み込みと別実装の比較が、同じ誤りを共有しないようにするため。
 */
import { hanteiKijunKey, SETTING_KEYS } from '@/domain/settings/keys';
import type { DecimalText } from '@/domain/numeric/decimal';
import type {
  BatchDetailInput,
  BatchInput,
  BinInfo,
  TicketHeader,
  TicketInput,
} from '@/domain/tanniryo/types';
import type { Db } from '@/server/db/connection';
import { seedBatchRow, type TicketKey } from './shukka-fixtures';

// ---------------------------------------------------------------------------
// 設定値
// ---------------------------------------------------------------------------

export interface JudgeSettingsSeed {
  /** 材料区分(1〜6)→ 判定基準の保存値。指定した区分だけ書く。 */
  readonly kijun?: Readonly<Partial<Record<1 | 2 | 3 | 4 | 5 | 6, string>>>;
  /** 差の桁の保存値。 */
  readonly gosaDigits?: string;
}

const UPSERT_SETTING_SQL = `INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)
   ON CONFLICT (setting_key) DO UPDATE SET setting_value = excluded.setting_value`;

/**
 * 判定基準(HANTEI_KIJUN_1〜6)と差の桁(GOSA_INJI_KETA)を settings に直接書く(あれば上書き)。
 * 不正な保存値も入れられるよう、値は文字列のまま検証しない。指定しない項目は変えない。
 */
export function seedJudgeSettings(db: Db, seed: JudgeSettingsSeed): void {
  const statement = db.prepare(UPSERT_SETTING_SQL);
  for (const [kind, value] of Object.entries(seed.kijun ?? {})) {
    statement.run(hanteiKijunKey(Number(kind)), value);
  }
  if (seed.gosaDigits !== undefined) statement.run(SETTING_KEYS.gosaDigits, seed.gosaDigits);
}

// ---------------------------------------------------------------------------
// バッチ
// ---------------------------------------------------------------------------

export interface TicketBatchDetailSeed {
  readonly binNo: number;
  readonly setValue: string | null;
  readonly measuredValue: string | null;
  readonly surfaceWaterRate?: string | null;
}

export interface TicketBatchSeed {
  readonly batchNo: number;
  readonly weighTime: string | null;
  /** 練量(バッチ量)。バッチ内の全行に同じ値を入れる。 */
  readonly volume: string | null;
  readonly details: readonly TicketBatchDetailSeed[];
}

/** 1 バッチぶん(ビンの数だけの行)を入れる。伝票とビンは先に入っていること。 */
export function seedTicketBatch(db: Db, ticket: TicketKey, batch: TicketBatchSeed): void {
  for (const detail of batch.details) {
    seedBatchRow(db, {
      ...ticket,
      batchNo: batch.batchNo,
      binNo: detail.binNo,
      dailyBatchSeq: batch.batchNo,
      weighTime: batch.weighTime,
      batchVolume: batch.volume,
      setValue: detail.setValue,
      measuredValue: detail.measuredValue,
      surfaceWaterRate: detail.surfaceWaterRate ?? null,
    });
  }
}

// ---------------------------------------------------------------------------
// 独立した入力の組み立て
// ---------------------------------------------------------------------------

/*
 * 「空」の扱い: 値の列は、NULL・空文字・空白だけ のいずれも null にする。
 * (サンプルの実データでは、空は surface_water_rate の NULL だけで、空文字は無い。
 * 設定値・計量値・練量・配合計画値・指示値に空や '0' は出ない。補助関数で入れた揺れも同じ扱いにする。)
 * '0' は値として残す(空ではない)。文字列の項目(施工者名・現場名・呼び方・車番)は、空を '' にする。
 * 時刻・製造量・容積割増・配合番号は、空を null にする。ビン記号は空を null にする。
 */

/** 型を迂回して DecimalText にする(この 1 か所だけ)。 */
function asDecimalText(value: string): DecimalText {
  return value as DecimalText;
}

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === '';
}

function toNullable(value: unknown): string | null {
  return isBlank(value) ? null : String(value);
}

function toDecimalOrNull(value: unknown): DecimalText | null {
  return isBlank(value) ? null : asDecimalText(String(value));
}

function toText(value: unknown): string {
  return isBlank(value) ? '' : String(value);
}

interface HeaderRow {
  readonly ship_date: string;
  readonly ship_no: number;
  readonly branch_no: number;
  readonly ticket_seq: number;
  readonly mix_no: string | null;
  readonly vehicle_no: string | null;
  readonly produced_quantity: string | null;
  readonly departure_time: string | null;
  readonly contractor_name: string | null;
  readonly site_name: string | null;
  readonly nominal_name: string | null;
  readonly volume_factor: string | null;
}

const HEADER_SQL = `
  SELECT t.ship_date, t.ship_no, t.branch_no, t.ticket_seq, t.mix_no, t.vehicle_no,
         t.produced_quantity, t.departure_time,
         c.contractor_name, c.site_name, m.nominal_name, m.volume_factor
    FROM shipment_tickets t
    LEFT JOIN contracts c ON c.contract_code = t.contract_code
    LEFT JOIN mixes m ON m.mix_no = t.mix_no
   ORDER BY t.ship_date, t.ship_no, t.branch_no, t.ticket_seq`;

const BINS_SQL =
  'SELECT bin_no, material_kind, bin_symbol, weigh_decimals, is_active FROM bins ORDER BY bin_no';
const PLANNED_SQL = 'SELECT bin_no, unit_amount AS amount FROM mix_bin_amounts WHERE mix_no = ?';
const INSTRUCTED_SQL = `SELECT bin_no, instructed_amount AS amount FROM plan_instructed_amounts
   WHERE ship_date = ? AND ship_no = ? AND branch_no = ?`;
const BATCH_ROWS_SQL = `SELECT batch_no, bin_no, weigh_time, batch_volume, set_value, measured_value,
         surface_water_rate
    FROM batch_records
   WHERE ship_date = ? AND ship_no = ? AND branch_no = ? AND ticket_seq = ?
   ORDER BY batch_no, bin_no`;

interface BinRow {
  readonly bin_no: number;
  readonly material_kind: number;
  readonly bin_symbol: string | null;
  readonly weigh_decimals: number;
  readonly is_active: number;
}

interface AmountRow {
  readonly bin_no: number;
  readonly amount: string | null;
}

interface BatchRow {
  readonly batch_no: number;
  readonly bin_no: number;
  readonly weigh_time: string | null;
  readonly batch_volume: string | null;
  readonly set_value: string | null;
  readonly measured_value: string | null;
  readonly surface_water_rate: string | null;
}

function toHeader(row: HeaderRow): TicketHeader {
  return {
    shipDate: row.ship_date,
    shipNo: row.ship_no,
    branchNo: row.branch_no,
    ticketSeq: row.ticket_seq,
    contractorName: toText(row.contractor_name),
    siteName: toText(row.site_name),
    mixNo: toNullable(row.mix_no),
    callName: toText(row.nominal_name),
    vehicleNo: toText(row.vehicle_no),
    departureTime: toNullable(row.departure_time),
    producedQuantity: toDecimalOrNull(row.produced_quantity),
    volumeFactor: toDecimalOrNull(row.volume_factor),
  };
}

function toBin(row: BinRow): BinInfo {
  return {
    binNo: row.bin_no,
    materialKind: row.material_kind,
    symbol: toNullable(row.bin_symbol),
    decimals: row.weigh_decimals,
    isActive: row.is_active === 1,
  };
}

/** 値のある行だけを、ビン番号 → 値 の対応にする(空・NULL の行は含めない)。 */
function toAmountMap(rows: readonly AmountRow[]): Record<number, DecimalText> {
  const amounts: Record<number, DecimalText> = {};
  for (const row of rows) {
    const value = toDecimalOrNull(row.amount);
    if (value !== null) amounts[row.bin_no] = value;
  }
  return amounts;
}

function toDetail(row: BatchRow): BatchDetailInput {
  return {
    binNo: row.bin_no,
    setValue: toDecimalOrNull(row.set_value),
    measuredValue: toDecimalOrNull(row.measured_value),
    surfaceWaterRate: toDecimalOrNull(row.surface_water_rate),
  };
}

/** バッチ番号・ビン番号順の行を、バッチごとにまとめる。練量・計量時刻は先頭行(最小ビン番号)から。 */
function toBatches(rows: readonly BatchRow[]): readonly BatchInput[] {
  const batches: BatchInput[] = [];
  let current: { head: BatchRow; details: BatchDetailInput[] } | undefined;
  const flush = (): void => {
    if (current === undefined) return;
    batches.push({
      batchNo: current.head.batch_no,
      weighTime: toNullable(current.head.weigh_time),
      volume: toDecimalOrNull(current.head.batch_volume),
      details: current.details,
    });
  };
  for (const row of rows) {
    if (current?.head.batch_no !== row.batch_no) {
      flush();
      current = { head: row, details: [] };
    }
    current.details.push(toDetail(row));
  }
  flush();
  return batches;
}

/**
 * 一時 DB の生の SQL から、全伝票の入力(TicketInput)を、出荷日・出荷No・枝番・伝票No の順に組み立てる。
 * 本番の読み込みとは別実装(比較用の独立した入力)。伝票の予定キーで指示値を結び、
 * 伝票の配合の配合表単位量を配合計画値にする。
 */
export function buildIndependentTicketInputs(db: Db): readonly TicketInput[] {
  const bins = (db.prepare(BINS_SQL).all() as BinRow[]).map(toBin);
  const planned = db.prepare(PLANNED_SQL);
  const instructed = db.prepare(INSTRUCTED_SQL);
  const batchRows = db.prepare(BATCH_ROWS_SQL);

  return (db.prepare(HEADER_SQL).all() as HeaderRow[]).map((row): TicketInput => {
    const mixNo = toNullable(row.mix_no);
    return {
      header: toHeader(row),
      bins,
      plannedAmounts: mixNo === null ? {} : toAmountMap(planned.all(mixNo) as AmountRow[]),
      instructedAmounts: toAmountMap(
        instructed.all(row.ship_date, row.ship_no, row.branch_no) as AmountRow[],
      ),
      batches: toBatches(
        batchRows.all(row.ship_date, row.ship_no, row.branch_no, row.ticket_seq) as BatchRow[],
      ),
    };
  });
}
