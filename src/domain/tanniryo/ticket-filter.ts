import { formatPlanNo } from '@/domain/shukka/keys';
import type { TicketHeader } from './types';

// 出荷No の範囲指定と伝票の並び(03 §1)。出荷No の比較はこのファイルだけが持つ。
// 出荷No は文字列のまま、文字コード順で比べる(現行の TanniryoCalc.cs と同じ)。

const TICKET_SEQ_MIN_DIGITS = 2;

/** 出荷No の指定が「指定なし」(null・undefined・空文字)か。 */
const isUnspecified = (text: string | null | undefined): text is null | undefined | '' =>
  text === null || text === undefined || text === '';

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * 出荷No の範囲の大小比較。短い方の桁数まで文字コード順で比べる。
 * 正の値なら開始が終了より大きい(誤り)、0 なら同じ、負なら開始が小さい。
 */
export function compareShipNoRange(from: string, to: string): number {
  const length = Math.min(from.length, to.length);
  return compareText(from.slice(0, length), to.slice(0, length));
}

/** 伝票のキー文字列。`出荷No(3 桁)-枝番(2 桁)-伝票No(2 桁以上のゼロ埋め)`。 */
export function ticketKeyText(
  header: Pick<TicketHeader, 'shipNo' | 'branchNo' | 'ticketSeq'>,
): string {
  const seq = String(header.ticketSeq).padStart(TICKET_SEQ_MIN_DIGITS, '0');
  return `${formatPlanNo(header)}-${seq}`;
}

/**
 * 伝票のキーの先頭を、開始・終了それぞれの文字数だけ切り出して比べる前方一致。
 * 開始以上かつ終了以下を true にする。指定なし(空・null)の側は比べない。
 */
export function matchesShipNoRange(
  key: string,
  from: string | null | undefined,
  to: string | null | undefined,
): boolean {
  if (!isUnspecified(from) && compareText(key.slice(0, from.length), from) < 0) return false;
  if (!isUnspecified(to) && compareText(key.slice(0, to.length), to) > 0) return false;
  return true;
}

interface HasHeader {
  readonly header: Pick<TicketHeader, 'shipDate' | 'shipNo' | 'branchNo' | 'ticketSeq'>;
}

/** 出荷No の範囲で伝票を絞り込む。新しい配列を返す。 */
export function filterTicketsByShipNo<T extends HasHeader>(
  tickets: readonly T[],
  from: string | null | undefined,
  to: string | null | undefined,
): T[] {
  return tickets.filter((ticket) => matchesShipNoRange(ticketKeyText(ticket.header), from, to));
}

const compareTickets = (a: HasHeader, b: HasHeader): number =>
  compareText(a.header.shipDate, b.header.shipDate) ||
  a.header.shipNo - b.header.shipNo ||
  a.header.branchNo - b.header.branchNo ||
  a.header.ticketSeq - b.header.ticketSeq;

/** 出荷日・出荷No・枝番・伝票No の順に並べる(数値は数値順)。新しい配列を返す。 */
export function sortTickets<T extends HasHeader>(tickets: readonly T[]): T[] {
  return [...tickets].sort(compareTickets);
}
