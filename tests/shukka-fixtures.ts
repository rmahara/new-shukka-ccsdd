/*
 * 出荷系のテスト用の共通の下ごしらえ(shukka-flow タスク 1.5)。
 * - 一時の SQLite(マイグレーション適用済み)を開く / 片付ける
 * - 契約・配合・ビン・予定・伝票・バッチの行を SQL で直接入れる補助関数
 * - 同じ一時 DB に 2 つの接続を開く補助関数(待ち時間を短くできる)
 * 他の spec の repo(bins-repo / contracts-repo など)は呼ばない。後続の並行タスクが、
 * 互いのデータの読み書きに依存しないようにするため。接続とマイグレーションの基盤だけを使う。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../migrations');
const DB_FILE_NAME = 'app.db';
const TEMP_DIR_PREFIX = 'shukka-flow-';
/** 2 つ目の接続の既定の待ち時間(ミリ秒)。テストが長引かない短さにする。 */
const DEFAULT_SHORT_BUSY_TIMEOUT_MS = 20;

/** 材料種別の既定値(骨材など)。ビン行の NOT NULL 列を満たすための値。 */
export const DEFAULT_MATERIAL_KIND = 1;

// ---------------------------------------------------------------------------
// 一時 DB
// ---------------------------------------------------------------------------

export interface TempDb {
  readonly dir: string;
  readonly path: string;
  readonly db: Db;
  /** 接続を閉じ、一時フォルダを消す(何度呼んでも安全)。 */
  readonly cleanup: () => void;
}

export interface TempDbOptions {
  /** 他の書き込みを待つ時間(ミリ秒)。省略時は接続の既定値。 */
  readonly busyTimeoutMs?: number;
}

function removeDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

/** マイグレーション適用済みの一時 DB を開く。 */
export function openTempDb(options: TempDbOptions = {}): TempDb {
  const dir = mkdtempSync(join(tmpdir(), TEMP_DIR_PREFIX));
  const path = join(dir, DB_FILE_NAME);
  let db: Db;
  try {
    db = openDatabase(path, options);
    applyMigrations(db, MIGRATIONS_DIR);
  } catch (error) {
    removeDir(dir);
    throw error;
  }
  const cleanup = (): void => {
    if (db.open) db.close();
    removeDir(dir);
  };
  return { dir, path, db, cleanup };
}

export interface TempDbPair {
  readonly path: string;
  /** 書き込みを保持する側(マイグレーション適用済み)。 */
  readonly a: Db;
  /** もう 1 つの接続。待ち時間を短くしてある。 */
  readonly b: Db;
  readonly cleanup: () => void;
}

export interface TempDbPairOptions {
  /** 接続 B の待ち時間(ミリ秒)。省略時は 20。0 なら待たずに失敗する。 */
  readonly busyTimeoutMs?: number;
}

/** 同じ一時 DB に 2 つの接続を開く。 */
export function openTempDbPair(options: TempDbPairOptions = {}): TempDbPair {
  const busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_SHORT_BUSY_TIMEOUT_MS;
  const temp = openTempDb({ busyTimeoutMs });
  let b: Db;
  try {
    b = openDatabase(temp.path, { busyTimeoutMs });
  } catch (error) {
    temp.cleanup();
    throw error;
  }
  const cleanup = (): void => {
    if (b.open) b.close();
    temp.cleanup();
  };
  return { path: temp.path, a: temp.db, b, cleanup };
}

// ---------------------------------------------------------------------------
// 行を入れる補助関数(SQL 直接。引数で既定値を上書きできる)
// ---------------------------------------------------------------------------

export interface ContractSeed {
  readonly contractCode?: string;
  readonly contractorName?: string | null;
  readonly siteName?: string | null;
}

export function seedContract(db: Db, seed: ContractSeed = {}): string {
  const contractCode = seed.contractCode ?? 'K001';
  db.prepare(
    'INSERT INTO contracts (contract_code, contractor_name, site_name) VALUES (?, ?, ?)',
  ).run(
    contractCode,
    seed.contractorName === undefined ? '施工者A' : seed.contractorName,
    seed.siteName === undefined ? '現場A' : seed.siteName,
  );
  return contractCode;
}

export interface MixSeed {
  readonly mixNo?: string;
  readonly nominalName?: string | null;
}

export function seedMix(db: Db, seed: MixSeed = {}): string {
  const mixNo = seed.mixNo ?? 'H001';
  db.prepare('INSERT INTO mixes (mix_no, nominal_name) VALUES (?, ?)').run(
    mixNo,
    seed.nominalName === undefined ? '配合A' : seed.nominalName,
  );
  return mixNo;
}

export interface BinSeed {
  readonly binNo?: number;
  readonly materialKind?: number;
  readonly materialName?: string | null;
  readonly weighDecimals?: number;
  readonly isActive?: boolean;
  readonly binSymbol?: string | null;
}

export function seedBin(db: Db, seed: BinSeed = {}): number {
  const binNo = seed.binNo ?? 1;
  db.prepare(
    `INSERT INTO bins (bin_no, material_kind, material_name, weigh_decimals, is_active, bin_symbol)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    binNo,
    seed.materialKind ?? DEFAULT_MATERIAL_KIND,
    seed.materialName === undefined ? `材料${String(binNo)}` : seed.materialName,
    seed.weighDecimals ?? 0,
    seed.isActive === false ? 0 : 1,
    seed.binSymbol === undefined ? `B${String(binNo)}` : seed.binSymbol,
  );
  return binNo;
}

export interface MixBinAmountSeed {
  readonly mixNo: string;
  readonly binNo: number;
  readonly inputAmount?: string | null;
  readonly unitAmount?: string | null;
}

/** 配合表単位量の行。配合とビンは先に入っていること。 */
export function seedMixBinAmount(db: Db, seed: MixBinAmountSeed): void {
  db.prepare(
    'INSERT INTO mix_bin_amounts (mix_no, bin_no, input_amount, unit_amount) VALUES (?, ?, ?, ?)',
  ).run(
    seed.mixNo,
    seed.binNo,
    seed.inputAmount === undefined ? '100' : seed.inputAmount,
    seed.unitAmount === undefined ? '100' : seed.unitAmount,
  );
}

export interface TicketKey {
  readonly shipDate: string;
  readonly shipNo: number;
  readonly branchNo: number;
  readonly ticketSeq: number;
}

export interface PlanKey {
  readonly shipDate: string;
  readonly shipNo: number;
  readonly branchNo: number;
}

export interface PlanSeed {
  readonly shipDate?: string;
  readonly shipNo?: number;
  readonly branchNo?: number;
  /** 指定するときは契約マスタに存在すること(外部キー)。 */
  readonly contractCode?: string | null;
  /** 指定するときは配合マスタに存在すること(外部キー)。 */
  readonly mixNo?: string | null;
  readonly plannedQuantity?: string | null;
  readonly startTime?: string | null;
  readonly remarks?: string | null;
}

export function seedPlan(db: Db, seed: PlanSeed = {}): PlanKey {
  const key: PlanKey = {
    shipDate: seed.shipDate ?? '2026-12-16',
    shipNo: seed.shipNo ?? 1,
    branchNo: seed.branchNo ?? 1,
  };
  db.prepare(
    `INSERT INTO shipment_plans
       (ship_date, ship_no, branch_no, contract_code, mix_no, planned_quantity, start_time, remarks)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    key.shipDate,
    key.shipNo,
    key.branchNo,
    seed.contractCode ?? null,
    seed.mixNo ?? null,
    seed.plannedQuantity === undefined ? '3.00' : seed.plannedQuantity,
    seed.startTime === undefined ? '08:00' : seed.startTime,
    seed.remarks ?? null,
  );
  return key;
}

export interface PlanInstructedAmountSeed extends PlanKey {
  readonly binNo: number;
  readonly instructedAmount?: string | null;
}

/** 出荷指示配合値の行。予定とビンは先に入っていること。 */
export function seedPlanInstructedAmount(db: Db, seed: PlanInstructedAmountSeed): void {
  db.prepare(
    `INSERT INTO plan_instructed_amounts (ship_date, ship_no, branch_no, bin_no, instructed_amount)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    seed.shipDate,
    seed.shipNo,
    seed.branchNo,
    seed.binNo,
    seed.instructedAmount === undefined ? '100' : seed.instructedAmount,
  );
}

export interface TicketSeed extends PlanKey {
  readonly ticketSeq?: number;
  readonly contractCode?: string | null;
  readonly mixNo?: string | null;
  readonly vehicleNo?: string | null;
  readonly producedQuantity?: string | null;
  readonly departureTime?: string | null;
  readonly dailyTicketSeq?: number | null;
}

/** 伝票の行。親の予定は先に入っていること。 */
export function seedTicket(db: Db, seed: TicketSeed): TicketKey {
  const key: TicketKey = {
    shipDate: seed.shipDate,
    shipNo: seed.shipNo,
    branchNo: seed.branchNo,
    ticketSeq: seed.ticketSeq ?? 1,
  };
  db.prepare(
    `INSERT INTO shipment_tickets
       (ship_date, ship_no, branch_no, ticket_seq, contract_code, mix_no,
        vehicle_no, produced_quantity, departure_time, daily_ticket_seq)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    key.shipDate,
    key.shipNo,
    key.branchNo,
    key.ticketSeq,
    seed.contractCode ?? null,
    seed.mixNo ?? null,
    seed.vehicleNo === undefined ? '1234' : seed.vehicleNo,
    seed.producedQuantity === undefined ? '3.00' : seed.producedQuantity,
    seed.departureTime === undefined ? '09:00' : seed.departureTime,
    seed.dailyTicketSeq === undefined ? 1 : seed.dailyTicketSeq,
  );
  return key;
}

export interface BatchRowSeed extends TicketKey {
  readonly batchNo?: number;
  readonly binNo: number;
  /** ヘッダ列(当日累計バッチ数・計量時刻・バッチ量)は、バッチ内の全行に同じ値を入れる想定。 */
  readonly dailyBatchSeq?: number | null;
  readonly weighTime?: string | null;
  readonly batchVolume?: string | null;
  readonly setValue?: string | null;
  readonly measuredValue?: string | null;
  readonly surfaceWaterRate?: string | null;
}

/** バッチの 1 行(1 バッチ x 1 ビン)。親の伝票とビンは先に入っていること。 */
export function seedBatchRow(db: Db, seed: BatchRowSeed): void {
  db.prepare(
    `INSERT INTO batch_records
       (ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no, daily_batch_seq,
        weigh_time, batch_volume, set_value, measured_value, surface_water_rate)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    seed.shipDate,
    seed.shipNo,
    seed.branchNo,
    seed.ticketSeq,
    seed.batchNo ?? 1,
    seed.binNo,
    seed.dailyBatchSeq === undefined ? 1 : seed.dailyBatchSeq,
    seed.weighTime === undefined ? '09:00' : seed.weighTime,
    seed.batchVolume === undefined ? '1.50' : seed.batchVolume,
    seed.setValue === undefined ? '100' : seed.setValue,
    seed.measuredValue === undefined ? '100' : seed.measuredValue,
    seed.surfaceWaterRate ?? null,
  );
}

export interface ShipmentChainSeed {
  readonly shipDate?: string;
  readonly shipNo?: number;
  readonly branchNo?: number;
  readonly ticketSeq?: number;
  readonly contractCode?: string;
  readonly mixNo?: string;
  /** 入れるビン番号(省略時は 1・2)。ビンが未登録なら作る。 */
  readonly binNos?: readonly number[];
  readonly batchNo?: number;
}

export interface ShipmentChain {
  readonly plan: PlanKey;
  readonly ticket: TicketKey;
  readonly binNos: readonly number[];
}

function seedBinIfMissing(db: Db, binNo: number): void {
  const exists = db.prepare('SELECT 1 FROM bins WHERE bin_no = ?').get(binNo) !== undefined;
  if (!exists) seedBin(db, { binNo });
}

function seedContractIfMissing(db: Db, contractCode: string): void {
  const sql = 'SELECT 1 FROM contracts WHERE contract_code = ?';
  if (db.prepare(sql).get(contractCode) === undefined) seedContract(db, { contractCode });
}

function seedMixIfMissing(db: Db, mixNo: string): void {
  if (db.prepare('SELECT 1 FROM mixes WHERE mix_no = ?').get(mixNo) === undefined) {
    seedMix(db, { mixNo });
  }
}

/**
 * マスタ(契約・配合・ビン、未登録の分のみ)から、予定 → 伝票 → バッチ(ビンごとの行)までを
 * 外部キーを満たして入れる。細かい値を変えたいテストは個別の seed 関数を使う。
 */
export function seedShipmentChain(db: Db, seed: ShipmentChainSeed = {}): ShipmentChain {
  const contractCode = seed.contractCode ?? 'K001';
  const mixNo = seed.mixNo ?? 'H001';
  const binNos = seed.binNos ?? [1, 2];
  seedContractIfMissing(db, contractCode);
  seedMixIfMissing(db, mixNo);
  for (const binNo of binNos) seedBinIfMissing(db, binNo);

  const plan = seedPlan(db, {
    shipDate: seed.shipDate,
    shipNo: seed.shipNo,
    branchNo: seed.branchNo,
    contractCode,
    mixNo,
  });
  const ticket = seedTicket(db, { ...plan, ticketSeq: seed.ticketSeq, contractCode, mixNo });
  for (const binNo of binNos) {
    seedBatchRow(db, { ...ticket, batchNo: seed.batchNo, binNo });
  }
  return { plan, ticket, binNos };
}
