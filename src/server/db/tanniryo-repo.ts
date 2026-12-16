import type { DecimalText } from '@/domain/numeric/decimal';
import type {
  BatchDetailInput,
  BatchInput,
  BinInfo,
  TicketHeader,
  TicketInput,
} from '@/domain/tanniryo/types';
import type { Db } from '@/server/db/connection';

/*
 * 単位量計算の入力の読み込み(読み取りのみ)。書き込み関数は import しない(11.8)。
 * 問い合わせは範囲に対して各 1 回で、1 つの読み取りトランザクションの中で行う(伝票ごとの問い合わせにしない)。
 */

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------

const BOUNDS_SQL =
  'SELECT MIN(ship_date) AS min_date, MAX(ship_date) AS max_date FROM shipment_tickets';

const HEADERS_SQL = `
  SELECT t.ship_date, t.ship_no, t.branch_no, t.ticket_seq, t.mix_no, t.vehicle_no,
         t.produced_quantity, t.departure_time,
         c.contractor_name, c.site_name, m.nominal_name, m.volume_factor
    FROM shipment_tickets t
    LEFT JOIN contracts c ON c.contract_code = t.contract_code
    LEFT JOIN mixes m ON m.mix_no = t.mix_no
   WHERE t.ship_date BETWEEN ? AND ?
   ORDER BY t.ship_date, t.ship_no, t.branch_no, t.ticket_seq`;

const BINS_SQL =
  'SELECT bin_no, material_kind, bin_symbol, weigh_decimals, is_active FROM bins ORDER BY bin_no';

const PLANNED_SQL = `
  SELECT a.mix_no, a.bin_no, a.unit_amount AS amount
    FROM mix_bin_amounts a
   WHERE a.mix_no IN (SELECT t.mix_no FROM shipment_tickets t WHERE t.ship_date BETWEEN ? AND ?)`;

const INSTRUCTED_SQL = `
  SELECT ship_date, ship_no, branch_no, bin_no, instructed_amount AS amount
    FROM plan_instructed_amounts
   WHERE ship_date BETWEEN ? AND ?`;

const BATCH_ROWS_SQL = `
  SELECT ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no, weigh_time, batch_volume,
         set_value, measured_value, surface_water_rate
    FROM batch_records
   WHERE ship_date BETWEEN ? AND ?
   ORDER BY ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no`;

// ---------------------------------------------------------------------------
// 行の型
// ---------------------------------------------------------------------------

interface BoundsRow {
  readonly min_date: string | null;
  readonly max_date: string | null;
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

interface BinRow {
  readonly bin_no: number;
  readonly material_kind: number;
  readonly bin_symbol: string | null;
  readonly weigh_decimals: number;
  readonly is_active: number;
}

interface PlannedRow {
  readonly mix_no: string;
  readonly bin_no: number;
  readonly amount: string | null;
}

interface InstructedRow {
  readonly ship_date: string;
  readonly ship_no: number;
  readonly branch_no: number;
  readonly bin_no: number;
  readonly amount: string | null;
}

interface BatchRow {
  readonly ship_date: string;
  readonly ship_no: number;
  readonly branch_no: number;
  readonly ticket_seq: number;
  readonly batch_no: number;
  readonly bin_no: number;
  readonly weigh_time: string | null;
  readonly batch_volume: string | null;
  readonly set_value: string | null;
  readonly measured_value: string | null;
  readonly surface_water_rate: string | null;
}

type AmountMap = Record<number, DecimalText>;

// ---------------------------------------------------------------------------
// 空の扱い(NULL・空文字・空白のみ → 空。'0' は値のまま)
// ---------------------------------------------------------------------------

function isBlank(value: unknown): boolean {
  return value === null || value === undefined || String(value).trim() === '';
}

function toNullableText(value: unknown): string | null {
  return isBlank(value) ? null : String(value);
}

function toText(value: unknown): string {
  return isBlank(value) ? '' : String(value);
}

/**
 * 保存された小数の文字列を DecimalText にする(空は null)。
 * ここでは形式を検査しない。数値として読めない保存値も例外にせずそのまま渡し、
 * 計算側(toDecimal)が例外を投げて、伝票単位で捕まえる設計のため(11.5)。
 */
function toDecimalOrNull(value: unknown): DecimalText | null {
  return isBlank(value) ? null : (String(value) as DecimalText);
}

// ---------------------------------------------------------------------------
// 行 → 入力の部品
// ---------------------------------------------------------------------------

const planKey = (shipDate: string, shipNo: number, branchNo: number): string =>
  `${shipDate}\t${String(shipNo)}\t${String(branchNo)}`;

const ticketKey = (shipDate: string, shipNo: number, branchNo: number, ticketSeq: number): string =>
  `${planKey(shipDate, shipNo, branchNo)}\t${String(ticketSeq)}`;

function toHeader(row: HeaderRow): TicketHeader {
  return {
    shipDate: row.ship_date,
    shipNo: row.ship_no,
    branchNo: row.branch_no,
    ticketSeq: row.ticket_seq,
    contractorName: toText(row.contractor_name),
    siteName: toText(row.site_name),
    mixNo: toNullableText(row.mix_no),
    callName: toText(row.nominal_name),
    vehicleNo: toText(row.vehicle_no),
    departureTime: toNullableText(row.departure_time),
    producedQuantity: toDecimalOrNull(row.produced_quantity),
    volumeFactor: toDecimalOrNull(row.volume_factor),
  };
}

function toBin(row: BinRow): BinInfo {
  return {
    binNo: row.bin_no,
    materialKind: row.material_kind,
    symbol: toNullableText(row.bin_symbol),
    decimals: row.weigh_decimals,
    isActive: row.is_active === 1,
  };
}

/** キーごとに、値のある行だけを ビン番号 → 値 の対応にまとめる(空の行は含めない)。 */
function groupAmounts<R extends { readonly bin_no: number; readonly amount: string | null }>(
  rows: readonly R[],
  keyOf: (row: R) => string,
): Map<string, AmountMap> {
  const grouped = new Map<string, AmountMap>();
  for (const row of rows) {
    const value = toDecimalOrNull(row.amount);
    if (value === null) continue;
    const key = keyOf(row);
    const amounts = grouped.get(key) ?? {};
    amounts[row.bin_no] = value;
    grouped.set(key, amounts);
  }
  return grouped;
}

function toDetail(row: BatchRow): BatchDetailInput {
  return {
    binNo: row.bin_no,
    setValue: toDecimalOrNull(row.set_value),
    measuredValue: toDecimalOrNull(row.measured_value),
    surfaceWaterRate: toDecimalOrNull(row.surface_water_rate),
  };
}

/**
 * 伝票ごとのバッチにまとめる。行は伝票・バッチ番号・ビン番号の順。
 * 練量と計量時刻はバッチの先頭行(最小ビン番号)から取る(shukka-flow の保存形式と同じ)。
 */
function groupBatches(rows: readonly BatchRow[]): Map<string, BatchInput[]> {
  const byTicket = new Map<string, BatchInput[]>();
  let head: BatchRow | undefined;
  let details: BatchDetailInput[] = [];
  let batches: BatchInput[] = [];
  let currentKey = '';
  const flush = (): void => {
    if (head === undefined) return;
    batches.push({
      batchNo: head.batch_no,
      weighTime: toNullableText(head.weigh_time),
      volume: toDecimalOrNull(head.batch_volume),
      details,
    });
  };
  for (const row of rows) {
    const key = ticketKey(row.ship_date, row.ship_no, row.branch_no, row.ticket_seq);
    if (key !== currentKey) {
      flush();
      batches = [];
      byTicket.set(key, batches);
      currentKey = key;
      head = undefined;
    }
    if (head?.batch_no !== row.batch_no) {
      flush();
      head = row;
      details = [];
    }
    details.push(toDetail(row));
  }
  flush();
  return byTicket;
}

// ---------------------------------------------------------------------------
// 公開関数
// ---------------------------------------------------------------------------

/** 出荷実績(伝票)の最小・最大の出荷日。実績が無ければ null(1.2)。 */
export function readShipDateBounds(db: Db): { readonly min: string; readonly max: string } | null {
  const row = db.prepare(BOUNDS_SQL).get() as BoundsRow;
  if (row.min_date === null || row.max_date === null) return null;
  return { min: row.min_date, max: row.max_date };
}

function assembleInputs(db: Db, dateFrom: string, dateTo: string): readonly TicketInput[] {
  const headers = db.prepare(HEADERS_SQL).all(dateFrom, dateTo) as HeaderRow[];
  const bins = (db.prepare(BINS_SQL).all() as BinRow[]).map(toBin);
  const planned = groupAmounts(
    db.prepare(PLANNED_SQL).all(dateFrom, dateTo) as PlannedRow[],
    (row) => row.mix_no,
  );
  const instructed = groupAmounts(
    db.prepare(INSTRUCTED_SQL).all(dateFrom, dateTo) as InstructedRow[],
    (row) => planKey(row.ship_date, row.ship_no, row.branch_no),
  );
  const batches = groupBatches(db.prepare(BATCH_ROWS_SQL).all(dateFrom, dateTo) as BatchRow[]);

  return headers.map((row): TicketInput => {
    const header = toHeader(row);
    return {
      header,
      bins,
      plannedAmounts: header.mixNo === null ? {} : (planned.get(header.mixNo) ?? {}),
      instructedAmounts: instructed.get(planKey(row.ship_date, row.ship_no, row.branch_no)) ?? {},
      batches:
        batches.get(ticketKey(row.ship_date, row.ship_no, row.branch_no, row.ticket_seq)) ?? [],
    };
  });
}

/**
 * 出荷日の範囲(両端を含む)の伝票ごとの入力を、出荷日・出荷No・枝番・伝票No の順に返す(3.1、3.3、4.1〜4.4)。
 * 配合の無い伝票もヘッダは落とさず、mixNo を null にして返す(計算側が「配合が見つからない」にする)。
 * 1 つの読み取りトランザクション(書き込みロックは取らない)の中で、範囲に対して各 1 回だけ読む。
 */
export function loadTanniryoInputs(
  db: Db,
  dateFrom: string,
  dateTo: string,
): readonly TicketInput[] {
  return db.transaction(() => assembleInputs(db, dateFrom, dateTo)).deferred();
}
