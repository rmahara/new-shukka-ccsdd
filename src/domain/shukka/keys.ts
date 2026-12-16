import { isValidDateText } from './dates';

export interface PlanKey {
  readonly shipDate: string;
  readonly shipNo: number;
  readonly branchNo: number;
}
export interface TicketKey extends PlanKey {
  readonly ticketSeq: number;
}
export interface BatchKey extends TicketKey {
  readonly batchNo: number;
}

export const SHIP_NO_MAX = 999;
export const BRANCH_NO_MAX = 99;
export const BATCH_NO_MAX = 99;

const KEY_SEPARATOR = '|';
const POSITIVE_INTEGER = /^[1-9]\d*$/;
const SHIP_NO_DIGITS = 3;
const BRANCH_NO_DIGITS = 2;

/** 「001-01」。出荷No 3 桁・枝番 2 桁のゼロ埋め。 */
export function formatPlanNo(key: Pick<PlanKey, 'shipNo' | 'branchNo'>): string {
  return `${String(key.shipNo).padStart(SHIP_NO_DIGITS, '0')}-${String(key.branchNo).padStart(BRANCH_NO_DIGITS, '0')}`;
}

/** 1 以上 max 以下の整数だけを数にする。それ以外は null。 */
const parseBounded = (text: string | undefined, max: number): number | null => {
  if (text === undefined || !POSITIVE_INTEGER.test(text)) return null;
  const value = Number(text);
  return value <= max ? value : null;
};

const parsePlanParts = (parts: readonly string[]): PlanKey | null => {
  const [shipDate, shipNoText, branchNoText] = parts;
  const shipNo = parseBounded(shipNoText, SHIP_NO_MAX);
  const branchNo = parseBounded(branchNoText, BRANCH_NO_MAX);
  if (
    shipDate === undefined ||
    !isValidDateText(shipDate) ||
    shipNo === null ||
    branchNo === null
  ) {
    return null;
  }
  return { shipDate, shipNo, branchNo };
};

const parseTicketParts = (parts: readonly string[]): TicketKey | null => {
  const plan = parsePlanParts(parts);
  const ticketSeq = parseBounded(parts[3], Number.MAX_SAFE_INTEGER);
  return plan === null || ticketSeq === null ? null : { ...plan, ticketSeq };
};

const split = (text: string, count: number): readonly string[] | null => {
  const parts = text.split(KEY_SEPARATOR);
  return parts.length === count ? parts : null;
};

/** 一覧の選択・FormData で使うキー文字列(`2026-12-01|1|1`)。 */
export function planKeyToString(key: PlanKey): string {
  return [key.shipDate, key.shipNo, key.branchNo].join(KEY_SEPARATOR);
}

export function parsePlanKey(text: string): PlanKey | null {
  const parts = split(text, 3);
  return parts === null ? null : parsePlanParts(parts);
}

export function ticketKeyToString(key: TicketKey): string {
  return [planKeyToString(key), key.ticketSeq].join(KEY_SEPARATOR);
}

export function parseTicketKey(text: string): TicketKey | null {
  const parts = split(text, 4);
  return parts === null ? null : parseTicketParts(parts);
}

export function batchKeyToString(key: BatchKey): string {
  return [ticketKeyToString(key), key.batchNo].join(KEY_SEPARATOR);
}

export function parseBatchKey(text: string): BatchKey | null {
  const parts = split(text, 5);
  if (parts === null) return null;
  const ticket = parseTicketParts(parts);
  const batchNo = parseBounded(parts[4], BATCH_NO_MAX);
  return ticket === null || batchNo === null ? null : { ...ticket, batchNo };
}
