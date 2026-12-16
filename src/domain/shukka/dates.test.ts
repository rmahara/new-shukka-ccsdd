import { describe, expect, test } from 'vitest';
import { resolveDate, todayText } from './dates';

describe('todayText', () => {
  test('日本時間の日付を yyyy-MM-dd で返す', () => {
    expect(todayText(new Date('2026-12-01T08:30:00+09:00'))).toBe('2026-12-01');
    expect(todayText(new Date('2026-01-05T00:00:00+09:00'))).toBe('2026-01-05');
  });

  test('日付の境目の直前・直後は日本時間で決まる(サーバーの TZ に依存しない)', () => {
    expect(todayText(new Date('2026-12-01T23:59:59+09:00'))).toBe('2026-12-01');
    expect(todayText(new Date('2026-12-02T00:00:00+09:00'))).toBe('2026-12-02');
    // UTC ではまだ前日の 15:00 でも、日本では翌日
    expect(todayText(new Date('2026-12-01T15:00:00Z'))).toBe('2026-12-02');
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
