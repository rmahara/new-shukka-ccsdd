import { describe, expect, test } from 'vitest';
import {
  batchKeyToString,
  formatPlanNo,
  parseBatchKey,
  parsePlanKey,
  parseTicketKey,
  planKeyToString,
  ticketKeyToString,
} from './keys';

describe('formatPlanNo', () => {
  test.each([
    [1, 1, '001-01'],
    [999, 99, '999-99'],
    [12, 3, '012-03'],
  ])('出荷No %i・枝番 %i は %s', (shipNo, branchNo, expected) => {
    expect(formatPlanNo({ shipNo, branchNo })).toBe(expected);
  });
});

describe('予定キーの文字列', () => {
  const key = { shipDate: '2026-12-01', shipNo: 1, branchNo: 1 };

  test('文字列にして戻すと元のキーになる', () => {
    expect(planKeyToString(key)).toBe('2026-12-01|1|1');
    expect(parsePlanKey(planKeyToString(key))).toEqual(key);
  });

  test.each([
    '',
    '2026-12-01|1',
    '2026-12-01|1|1|1',
    '2026-02-30|1|1',
    '1999-12-31|1|1',
    '2026-12-01|0|1',
    '2026-12-01|1000|1',
    '2026-12-01|1|0',
    '2026-12-01|1|100',
    '2026-12-01|1.5|1',
    '2026-12-01|a|1',
    '2026-12-01| 1|1',
    '2026-12-01||1',
    '2026-12-01|-1|1',
  ])('不正な文字列 %j は null', (text) => {
    expect(parsePlanKey(text)).toBeNull();
  });
});

describe('伝票キーの文字列', () => {
  const key = { shipDate: '2026-12-01', shipNo: 1, branchNo: 1, ticketSeq: 2 };

  test('往復できる', () => {
    expect(ticketKeyToString(key)).toBe('2026-12-01|1|1|2');
    expect(parseTicketKey('2026-12-01|1|1|2')).toEqual(key);
  });

  test.each([
    '2026-12-01|1|1',
    '2026-12-01|1|1|0',
    '2026-12-01|1|1|x',
    '2026-12-01|1|1|2|3',
    '2026-12-01|1|1|1.5',
  ])('不正な文字列 %j は null', (text) => {
    expect(parseTicketKey(text)).toBeNull();
  });
});

describe('バッチキーの文字列', () => {
  const key = { shipDate: '2026-12-01', shipNo: 1, branchNo: 1, ticketSeq: 2, batchNo: 3 };

  test('往復できる', () => {
    expect(batchKeyToString(key)).toBe('2026-12-01|1|1|2|3');
    expect(parseBatchKey('2026-12-01|1|1|2|3')).toEqual(key);
  });

  test.each([
    '2026-12-01|1|1|2',
    '2026-12-01|1|1|2|0',
    '2026-12-01|1|1|2|100',
    '2026-12-01|1|1|2|x',
    '2026-12-01|1|1|2|3|4',
  ])('不正な文字列 %j は null', (text) => {
    expect(parseBatchKey(text)).toBeNull();
  });
});
