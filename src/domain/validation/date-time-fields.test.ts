import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { fields, toFieldErrors, type FieldErrors } from '@/domain/validation';

const errorsOf = (schema: z.ZodType, input: unknown): FieldErrors | null => {
  const result = schema.safeParse(input);
  return result.success ? null : toFieldErrors(result.error);
};

describe('fields.dateText(2.7, 5.5)', () => {
  const schema = z.object({ d: fields.dateText('出荷日') });
  const formatError = { d: '出荷日は yyyy-MM-dd の形で入力してください(例: 2026-12-01)。' };
  const rangeError = { d: '出荷日の年は 2000〜2099 の範囲で入力してください(例: 2026-12-01)。' };

  it.each(['2026-12-01', '2000-01-01', '2099-12-31', '2024-02-29', '2000-02-29', '2026-02-28'])(
    '有効な日付(%s)は受け付けて同じ値を返す',
    (value) => {
      expect(schema.parse({ d: value })).toEqual({ d: value });
    },
  );

  it('前後の空白を除いて返す', () => {
    expect(schema.parse({ d: ' 2026-12-01 ' })).toEqual({ d: '2026-12-01' });
  });

  it.each([
    '2026-02-31',
    '2025-02-29',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-12-00',
    '2026-12-32',
  ])('実在しない日付(%s)は形式エラーにする', (value) => {
    expect(errorsOf(schema, { d: value })).toEqual(formatError);
  });

  it.each(['1999-12-31', '2100-01-01', '2100-02-29'])(
    '範囲外の年(%s)は年の範囲エラーにする',
    (value) => {
      expect(errorsOf(schema, { d: value })).toEqual(rangeError);
    },
  );

  it.each([
    '2026/12/01',
    '2026-1-1',
    '26-12-01',
    '20261201',
    '2026-12-01T00:00',
    'abc',
    '２０２６-１２-０１',
    '2026-12-01\n2',
  ])('形式違反(%j)は形式エラーにする', (value) => {
    expect(errorsOf(schema, { d: value })).toEqual(formatError);
  });

  it.each(['', '   ', undefined, null])('未入力(%j)は「を入力してください。」', (value) => {
    expect(errorsOf(schema, { d: value })).toEqual({ d: '出荷日を入力してください。' });
  });
});

describe('fields.timeText(2.7, 5.6)', () => {
  const schema = z.object({ t: fields.timeText('出荷時刻') });
  const formatError = { t: '出荷時刻は HH:mm の形で入力してください(例: 08:30)。' };

  it.each(['00:00', '08:30', '12:00', '23:59'])(
    '有効な時刻(%s)は受け付けて同じ値を返す',
    (value) => {
      expect(schema.parse({ t: value })).toEqual({ t: value });
    },
  );

  it('前後の空白を除いて返す', () => {
    expect(schema.parse({ t: ' 08:30 ' })).toEqual({ t: '08:30' });
  });

  it.each([
    '24:00',
    '23:60',
    '99:99',
    '8:30',
    '08:3',
    '0830',
    '08-30',
    '08:30:00',
    '０８:３０',
    'ab:cd',
  ])('範囲外・形式違反(%j)はエラーにする', (value) => {
    expect(errorsOf(schema, { t: value })).toEqual(formatError);
  });

  it.each(['', '   ', undefined, null])('未入力(%j)は「を入力してください。」', (value) => {
    expect(errorsOf(schema, { t: value })).toEqual({ t: '出荷時刻を入力してください。' });
  });
});
