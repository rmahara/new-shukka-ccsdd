import { describe, expect, test } from 'vitest';
import { resolveDate, todayText } from './dates';

describe('todayText', () => {
  test('現地時刻の日付を yyyy-MM-dd で返す', () => {
    expect(todayText(new Date(2026, 11, 1, 8, 30))).toBe('2026-12-01');
    expect(todayText(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  test('日付の境目の直前・直後も現地時刻で決まる(UTC ではない)', () => {
    expect(todayText(new Date(2026, 11, 1, 23, 59, 59))).toBe('2026-12-01');
    expect(todayText(new Date(2026, 11, 2, 0, 0, 0))).toBe('2026-12-02');
  });
});

describe('resolveDate', () => {
  const fallback = '2026-12-16';

  test.each(['2000-01-01', '2026-12-01', '2099-12-31', '2024-02-29'])('%s はそのまま返す', (q) => {
    expect(resolveDate(q, fallback)).toBe(q);
  });

  test.each([
    undefined,
    '',
    '1999-12-31',
    '2100-01-01',
    '2026-02-30',
    '2026-1-1',
    'abc',
    ' 2026-12-01',
  ])('%j は fallback', (q) => {
    expect(resolveDate(q, fallback)).toBe(fallback);
  });
});
