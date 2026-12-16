import { describe, expect, it } from 'vitest';
import {
  compareShipNoRange,
  filterTicketsByShipNo,
  matchesShipNoRange,
  sortTickets,
  ticketKeyText,
} from './ticket-filter';
import type { TicketHeader } from './types';

const header = (shipDate: string, shipNo: number, branchNo: number, ticketSeq: number) =>
  ({ shipDate, shipNo, branchNo, ticketSeq }) as TicketHeader;
const item = (shipDate: string, shipNo: number, branchNo: number, ticketSeq: number) => ({
  header: header(shipDate, shipNo, branchNo, ticketSeq),
});

describe('compareShipNoRange(出荷No の大小比較)', () => {
  it('同じ桁数で開始が終了より大きければ正の値を返す', () => {
    expect(compareShipNoRange('003', '002')).toBeGreaterThan(0);
  });
  it('同じ桁数で開始が終了より小さければ負の値を返す', () => {
    expect(compareShipNoRange('001', '002')).toBeLessThan(0);
  });
  it('同じなら 0(正しい範囲)', () => {
    expect(compareShipNoRange('002', '002')).toBe(0);
  });
  it('桁数が違うときは短い方の桁数まで比べる(開始が長い)', () => {
    expect(compareShipNoRange('002-05', '002')).toBe(0);
    expect(compareShipNoRange('003-01', '002')).toBeGreaterThan(0);
    expect(compareShipNoRange('001-99', '002')).toBeLessThan(0);
  });
  it('桁数が違うときは短い方の桁数まで比べる(終了が長い)', () => {
    expect(compareShipNoRange('002', '002-01')).toBe(0);
    expect(compareShipNoRange('002-02', '002-01-05')).toBeGreaterThan(0);
    expect(compareShipNoRange('002', '001-01')).toBeGreaterThan(0);
  });
});

describe('matchesShipNoRange(前方一致)', () => {
  const key = (s: string) => s;
  it('指定なし(null・空)は絞り込まない', () => {
    expect(matchesShipNoRange(key('002-01-01'), null, null)).toBe(true);
    expect(matchesShipNoRange(key('002-01-01'), '', '')).toBe(true);
    expect(matchesShipNoRange(key('002-01-01'), undefined, undefined)).toBe(true);
  });
  it('「002」は 002-xx-xx のすべてに合い、001 と 003 は外れる', () => {
    expect(matchesShipNoRange('002-01-01', '002', '002')).toBe(true);
    expect(matchesShipNoRange('002-99-100', '002', '002')).toBe(true);
    expect(matchesShipNoRange('001-99-99', '002', '002')).toBe(false);
    expect(matchesShipNoRange('003-01-01', '002', '002')).toBe(false);
  });
  it('「002-01」は 002-01-xx のすべてに合い、002-02 は外れる', () => {
    expect(matchesShipNoRange('002-01-01', '002-01', '002-01')).toBe(true);
    expect(matchesShipNoRange('002-01-15', '002-01', '002-01')).toBe(true);
    expect(matchesShipNoRange('002-02-01', '002-01', '002-01')).toBe(false);
    expect(matchesShipNoRange('002-00-01', '002-01', '002-01')).toBe(false);
  });
  it('開始だけ指定すると開始以上', () => {
    expect(matchesShipNoRange('002-01-01', '002', null)).toBe(true);
    expect(matchesShipNoRange('005-01-01', '002', '')).toBe(true);
    expect(matchesShipNoRange('001-01-01', '002', null)).toBe(false);
  });
  it('終了だけ指定すると終了以下', () => {
    expect(matchesShipNoRange('002-01-01', null, '002')).toBe(true);
    expect(matchesShipNoRange('003-01-01', null, '002')).toBe(false);
    expect(matchesShipNoRange('002-05-01', '', '002-04')).toBe(false);
  });
  it('開始と終了の両方で範囲を絞る(桁数が違ってもよい)', () => {
    expect(matchesShipNoRange('002-05-01', '002-03', '004')).toBe(true);
    expect(matchesShipNoRange('004-99-01', '002-03', '004')).toBe(true);
    expect(matchesShipNoRange('005-01-01', '002-03', '004')).toBe(false);
    expect(matchesShipNoRange('002-02-01', '002-03', '004')).toBe(false);
  });
});

describe('ticketKeyText(伝票のキー)', () => {
  it('出荷No 3 桁-枝番 2 桁-伝票No 2 桁以上のゼロ埋め', () => {
    expect(ticketKeyText(header('2026-12-01', 2, 1, 3))).toBe('002-01-03');
    expect(ticketKeyText(header('2026-12-01', 12, 10, 100))).toBe('012-10-100');
  });
});

describe('filterTicketsByShipNo', () => {
  const tickets = [
    item('2026-12-01', 1, 1, 1),
    item('2026-12-01', 2, 1, 1),
    item('2026-12-01', 2, 2, 1),
  ];
  it('「002-01」の伝票だけを残す', () => {
    const result = filterTicketsByShipNo(tickets, '002-01', '002-01');
    expect(result).toEqual([tickets[1]]);
  });
  it('指定なしは全件を新しい配列で返す', () => {
    const result = filterTicketsByShipNo(tickets, null, null);
    expect(result).toEqual(tickets);
    expect(result).not.toBe(tickets);
  });
});

describe('sortTickets(出荷日・出荷No・枝番・伝票No)', () => {
  it('出荷日、出荷No、枝番、伝票No の順に並べる', () => {
    const a = item('2026-12-02', 1, 1, 1);
    const b = item('2026-12-01', 2, 1, 1);
    const c = item('2026-12-01', 1, 2, 1);
    const d = item('2026-12-01', 1, 1, 2);
    const e = item('2026-12-01', 1, 1, 1);
    expect(sortTickets([a, b, c, d, e])).toEqual([e, d, c, b, a]);
  });
  it('伝票No は桁数が違っても数値順(99 の次が 100)', () => {
    const t99 = item('2026-12-01', 1, 1, 99);
    const t100 = item('2026-12-01', 1, 1, 100);
    const t9 = item('2026-12-01', 1, 1, 9);
    expect(sortTickets([t100, t99, t9])).toEqual([t9, t99, t100]);
  });
  it('出荷No・枝番も数値順(桁数が違っても)', () => {
    const a = item('2026-12-01', 10, 1, 1);
    const b = item('2026-12-01', 9, 1, 1);
    expect(sortTickets([a, b])).toEqual([b, a]);
  });
  it('入力を変更せず、新しい配列を返す。空配列もよい', () => {
    const input = [item('2026-12-02', 1, 1, 1), item('2026-12-01', 1, 1, 1)];
    const snapshot = [...input];
    const result = sortTickets(input);
    expect(input).toEqual(snapshot);
    expect(result).not.toBe(input);
    expect(sortTickets([])).toEqual([]);
  });
});
