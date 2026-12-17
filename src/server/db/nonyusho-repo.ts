import type {
  NonyushoBin,
  NonyushoInput,
  NonyushoPlanTicket,
} from '@/domain/report/nonyusho-types';
import type { MixDetail } from '@/server/db/mixes-repo';
import type { DecimalText } from '@/domain/numeric/decimal';
import { formatPlanNo, type TicketKey } from '@/domain/shukka/keys';
import { SETTING_KEYS } from '@/domain/settings/keys';
import { listBins } from '@/server/db/bins-repo';
import type { Db } from '@/server/db/connection';
import { loadMixDetail } from '@/server/db/mixes-repo';
import { readCompanyName, readSetting } from '@/server/db/settings-repo';
import { NONE } from '@/server/db/tickets-repo';

/*
 * 納入書の元データの読み取り(読み取りのみ)。書き込み関数は import しない(要件 1.11、2.6)。
 * 1 つの読み取りトランザクションの中で、伝票・同じ予定の伝票・契約・配合・ビン・設定を読む。
 */

/** 伝票 + 契約(LEFT JOIN。契約が無くても伝票は落とさない)。 */
interface TicketDbRow {
  mix_no: string | null;
  vehicle_no: string | null;
  produced_quantity: string | null;
  departure_time: string | null;
  contractor_name: string | null;
  site_name: string | null;
}

interface PlanTicketDbRow {
  ticket_seq: number;
  departure_time: string | null;
  produced_quantity: string | null;
}

const SELECT_TICKET_SQL =
  'SELECT t.mix_no, t.vehicle_no, t.produced_quantity, t.departure_time, ' +
  'c.contractor_name, c.site_name ' +
  'FROM shipment_tickets t ' +
  'LEFT JOIN contracts c ON c.contract_code = t.contract_code ' +
  'WHERE t.ship_date = ? AND t.ship_no = ? AND t.branch_no = ? AND t.ticket_seq = ?';
const SELECT_PLAN_TICKETS_SQL =
  'SELECT ticket_seq, departure_time, produced_quantity FROM shipment_tickets ' +
  'WHERE ship_date = ? AND ship_no = ? AND branch_no = ? ORDER BY ticket_seq';

const isBlank = (value: string | null): boolean => value === null || value.trim() === '';
const toText = (value: string | null): string => (isBlank(value) ? '' : (value ?? ''));
const toDecimalOrNull = (value: string | null): DecimalText | null =>
  isBlank(value) ? null : (value as DecimalText);

const toPlanTicket = (row: PlanTicketDbRow): NonyushoPlanTicket => ({
  ticketSeq: row.ticket_seq,
  departureTime: toText(row.departure_time),
  producedQuantity: toDecimalOrNull(row.produced_quantity),
});

const toBins = (db: Db): readonly NonyushoBin[] =>
  listBins(db).map((bin) => ({
    binNo: bin.binNo,
    materialKind: bin.materialKind,
    symbol: bin.binSymbol,
    decimals: bin.weighDecimals,
    isActive: bin.isActive,
  }));

/** 単位量のある行だけをビン番号順に返す(空欄の行は含めない)。 */
const toUnitAmounts = (detail: MixDetail | undefined): NonyushoInput['mixUnitAmounts'] =>
  (detail?.rows ?? []).flatMap((row) =>
    row.unitAmount === null || isBlank(row.unitAmount)
      ? []
      : [{ binNo: row.binNo, unitAmount: row.unitAmount }],
  );

function assemble(db: Db, key: TicketKey, ticket: TicketDbRow): NonyushoInput {
  const planTickets = (
    db
      .prepare(SELECT_PLAN_TICKETS_SQL)
      .all(key.shipDate, key.shipNo, key.branchNo) as PlanTicketDbRow[]
  ).map(toPlanTicket);
  const mix = ticket.mix_no === null ? undefined : loadMixDetail(db, ticket.mix_no);
  const header = mix?.header;
  return {
    shipDate: key.shipDate,
    shipNoText: formatPlanNo(key),
    ticketSeq: key.ticketSeq,
    contractorName: toText(ticket.contractor_name),
    siteName: toText(ticket.site_name),
    vehicleNo: toText(ticket.vehicle_no),
    departureTime: toText(ticket.departure_time),
    producedQuantity: toDecimalOrNull(ticket.produced_quantity),
    planTickets,
    nominalName: toText(header?.nominalName ?? null),
    nominalStrength: header?.nominalStrength ?? null,
    slumpCm: header?.slumpCm ?? null,
    maxAggregateMm: header?.maxAggregateMm ?? null,
    fineAggregateRatio: toDecimalOrNull(header?.fineAggregateRatio ?? null),
    mixRemarks: toText(header?.remarks ?? null),
    bins: toBins(db),
    mixUnitAmounts: toUnitAmounts(mix),
    companyName: readCompanyName(db),
    factoryName: readSetting(db, SETTING_KEYS.factoryName) ?? '',
  };
}

/**
 * 納入書の元データを読む。伝票が無ければ 'none'。
 * 契約・配合が無い伝票も落とさず、その項目を空の値(配合表単位量は空)にして返す。
 * 1 つの読み取りトランザクション(書き込みロックは取らない)の中で読む。
 */
export function loadNonyushoInput(db: Db, key: TicketKey): NonyushoInput | typeof NONE {
  return db
    .transaction(() => {
      const ticket = db
        .prepare(SELECT_TICKET_SQL)
        .get(key.shipDate, key.shipNo, key.branchNo, key.ticketSeq) as TicketDbRow | undefined;
      return ticket === undefined ? NONE : assemble(db, key, ticket);
    })
    .deferred();
}
