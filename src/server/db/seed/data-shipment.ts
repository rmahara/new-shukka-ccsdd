// 出荷系のサンプルデータ(すべて架空)のうち、予定・指示配合値・実績。現行のサンプル(DbInitSample)の内容を移植している。
// 列名は migrations/202612090002_init_shipment.sql のテーブル列に合わせる。動荷重は data-shipment-batches.ts。
// 小数は文字列で持ち、現行の桁を保つ(例 '9.50')。日付は固定(2026-12-01〜12-04、12-07 の 5 日)で、実行日には依存しない。
// 契約・配合・ビンの番号は data-masters.ts のデータを参照する。

export interface SeedShipmentPlan {
  readonly ship_date: string;
  readonly ship_no: number;
  readonly branch_no: number;
  readonly contract_code: string;
  readonly mix_no: string;
  readonly planned_quantity: string;
  readonly start_time: string;
  readonly remarks: string;
}

export interface SeedPlanInstructedAmount {
  readonly ship_date: string;
  readonly ship_no: number;
  readonly branch_no: number;
  readonly bin_no: number;
  readonly instructed_amount: string;
}

export interface SeedShipmentTicket {
  readonly ship_date: string;
  readonly ship_no: number;
  readonly branch_no: number;
  readonly ticket_seq: number;
  readonly contract_code: string;
  readonly mix_no: string;
  readonly vehicle_no: string;
  readonly produced_quantity: string;
  readonly departure_time: string;
  readonly daily_ticket_seq: number;
}

const plan = (
  ship_date: string,
  ship_no: number,
  branch_no: number,
  contract_code: string,
  mix_no: string,
  planned_quantity: string,
  start_time: string,
  remarks: string,
): SeedShipmentPlan => ({
  ship_date,
  ship_no,
  branch_no,
  contract_code,
  mix_no,
  planned_quantity,
  start_time,
  remarks,
});

/**
 * 出荷予定(15 件)。出荷 No は出荷日ごとに、契約を最初に出た順に振っている。
 * 同じ出荷日・同じ契約で配合が違う予定は枝番を 1、2 にしている(12/01 の K001、12/03 の K003)。
 */
export const SEED_SHIPMENT_PLANS: readonly SeedShipmentPlan[] = [
  plan('2026-12-01', 1, 1, 'K001', 'A04163', '7.25', '08:20', '基礎'),
  plan('2026-12-01', 1, 2, 'K001', 'A02418', '9.50', '09:00', '基礎'),
  plan('2026-12-01', 2, 1, 'K005', 'A01808', '7.00', '09:45', '土間'),
  plan('2026-12-02', 1, 1, 'K006', 'A02418', '11.25', '08:00', '機械基礎'),
  plan('2026-12-02', 2, 1, 'K002', 'A05301', '6.00', '09:00', ''),
  plan('2026-12-02', 3, 1, 'K003', 'B02418', '4.00', '10:00', '護岸基礎'),
  plan('2026-12-03', 1, 1, 'K001', 'A04163', '11.00', '08:00', '1階柱'),
  plan('2026-12-03', 2, 1, 'K003', 'B02418', '5.00', '08:30', '護岸天端'),
  plan('2026-12-03', 2, 2, 'K003', 'A01808', '7.50', '13:00', '管理道路'),
  plan('2026-12-04', 1, 1, 'K001', 'A04163', '10.50', '08:00', '1階床'),
  plan('2026-12-04', 2, 1, 'K004', 'A02418', '9.75', '09:30', '1階床'),
  plan('2026-12-04', 3, 1, 'K006', 'A05301', '6.50', '13:00', 'ポンプ室'),
  plan('2026-12-07', 1, 1, 'K002', 'A05301', '6.00', '08:30', '床版'),
  plan('2026-12-07', 2, 1, 'K004', 'A02418', '9.75', '09:00', '1階壁'),
  plan('2026-12-07', 3, 1, 'K005', 'A01808', '7.50', '10:00', '外構'),
];

/**
 * 出荷指示配合値(2 件)。12/01 の予定 1-1(K001、A04163)だけ、水(計画 172.0)と細骨材①(ビン 4、計画 337)を変えている。
 * ほかの予定・ビンは行がない(配合計画値のまま)。
 */
export const SEED_PLAN_INSTRUCTED_AMOUNTS: readonly SeedPlanInstructedAmount[] = [
  { ship_date: '2026-12-01', ship_no: 1, branch_no: 1, bin_no: 7, instructed_amount: '173.0' },
  { ship_date: '2026-12-01', ship_no: 1, branch_no: 1, bin_no: 4, instructed_amount: '335' },
];

/** 伝票キーの文字「出荷No-枝番-累計台数」(例 '001-01-02')を分解する。 */
export const parseTicketKey = (
  key: string,
): { readonly ship_no: number; readonly branch_no: number; readonly ticket_seq: number } => {
  const parts = /^(\d{3})-(\d{2})-(\d{2})$/.exec(key);
  if (parts === null) throw new Error(`伝票のキーの形が違います: ${key}`);
  return { ship_no: Number(parts[1]), branch_no: Number(parts[2]), ticket_seq: Number(parts[3]) };
};

/** 契約・配合は予定から写す(現行の INSERT … SELECT と同じ)。 */
const ticket = (
  ship_date: string,
  key: string,
  daily_ticket_seq: number,
  vehicle_no: string,
  produced_quantity: string,
  departure_time: string,
): SeedShipmentTicket => {
  const k = parseTicketKey(key);
  const owner = SEED_SHIPMENT_PLANS.find(
    (p) => p.ship_date === ship_date && p.ship_no === k.ship_no && p.branch_no === k.branch_no,
  );
  if (owner === undefined) throw new Error(`伝票の予定がありません: ${ship_date} ${key}`);
  return {
    ship_date,
    ...k,
    contract_code: owner.contract_code,
    mix_no: owner.mix_no,
    vehicle_no,
    produced_quantity,
    departure_time,
    daily_ticket_seq,
  };
};

/**
 * 出荷実績=伝票(36 件)。発時刻の順に並べている。daily_ticket_seq は当日伝票累計台数(その日の通し番号)。
 * 車番は 3 桁の数字だけの架空形式(実在のナンバープレートの形式ではない)。
 */
export const SEED_SHIPMENT_TICKETS: readonly SeedShipmentTicket[] = [
  ticket('2026-12-01', '001-01-01', 1, '318', '3.75', '08:20'),
  ticket('2026-12-01', '001-01-02', 2, '526', '3.50', '08:42'),
  ticket('2026-12-01', '001-02-01', 3, '431', '4.00', '09:00'),
  ticket('2026-12-01', '001-02-02', 4, '702', '3.50', '09:30'),
  ticket('2026-12-01', '002-01-01', 5, '157', '4.00', '09:45'),
  ticket('2026-12-01', '001-02-03', 6, '318', '2.00', '10:00'),
  ticket('2026-12-01', '002-01-02', 7, '526', '3.00', '10:15'),
  ticket('2026-12-02', '001-01-01', 1, '889', '4.00', '08:00'),
  ticket('2026-12-02', '001-01-02', 2, '263', '3.75', '08:30'),
  ticket('2026-12-02', '002-01-01', 3, '615', '3.00', '09:10'),
  ticket('2026-12-02', '001-01-03', 4, '540', '3.50', '09:22'),
  ticket('2026-12-02', '002-01-02', 5, '889', '3.00', '09:40'),
  ticket('2026-12-02', '003-01-01', 6, '208', '2.00', '10:05'),
  ticket('2026-12-02', '003-01-02', 7, '263', '2.00', '10:35'),
  ticket('2026-12-03', '001-01-01', 1, '318', '3.75', '08:00'),
  ticket('2026-12-03', '002-01-01', 2, '208', '2.00', '08:30'),
  ticket('2026-12-03', '001-01-02', 3, '526', '3.75', '08:45'),
  ticket('2026-12-03', '002-01-02', 4, '615', '3.00', '09:05'),
  ticket('2026-12-03', '001-01-03', 5, '431', '3.50', '09:20'),
  ticket('2026-12-03', '002-02-01', 6, '157', '4.00', '13:00'),
  ticket('2026-12-03', '002-02-02', 7, '702', '3.50', '13:30'),
  ticket('2026-12-04', '001-01-01', 1, '318', '3.75', '08:00'),
  ticket('2026-12-04', '001-01-02', 2, '526', '3.75', '08:25'),
  ticket('2026-12-04', '001-01-03', 3, '431', '3.00', '08:50'),
  ticket('2026-12-04', '002-01-01', 4, '889', '4.00', '09:30'),
  ticket('2026-12-04', '002-01-02', 5, '263', '3.75', '09:55'),
  ticket('2026-12-04', '002-01-03', 6, '540', '2.00', '10:20'),
  ticket('2026-12-04', '003-01-01', 7, '157', '3.50', '13:00'),
  ticket('2026-12-04', '003-01-02', 8, '702', '3.00', '13:25'),
  ticket('2026-12-07', '001-01-01', 1, '615', '3.00', '08:30'),
  ticket('2026-12-07', '002-01-01', 2, '208', '4.00', '09:00'),
  ticket('2026-12-07', '001-01-02', 3, '889', '3.00', '09:10'),
  ticket('2026-12-07', '002-01-02', 4, '263', '3.75', '09:30'),
  ticket('2026-12-07', '003-01-01', 5, '157', '4.00', '10:00'),
  ticket('2026-12-07', '002-01-03', 6, '540', '2.00', '10:15'),
  ticket('2026-12-07', '003-01-02', 7, '702', '3.50', '10:30'),
];
