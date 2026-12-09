import { z } from 'zod';
import { messages } from './messages';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_PATTERN = /^(\d{2}):(\d{2})$/;
const MIN_YEAR = 2000;
const MAX_YEAR = 2099;
const DATE_EXAMPLE = '2026-12-01';
const TIME_EXAMPLE = '08:30';
const MAX_HOUR = 23;
const MAX_MINUTE = 59;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/** 純粋な暦計算で月日の実在を確かめる(Date を使わないためタイムゾーンに依存しない)。 */
const isRealDate = (year: number, month: number, day: number): boolean => {
  if (month < 1 || month > 12 || day < 1) return false;
  const lastDay = month === 2 && isLeapYear(year) ? 29 : (DAYS_IN_MONTH[month - 1] ?? 0);
  return day <= lastDay;
};

/** 必須の入力文字列。空は未入力エラー、前後の空白は除く。 */
const requiredInput = (label: string): z.ZodString =>
  z
    .string({ error: messages.required(label) })
    .trim()
    .min(1, messages.required(label));

/** 日付項目。yyyy-MM-dd(半角数字)・実在する日付・年 2000〜2099。文字列のまま返す。 */
export const dateText = (label: string): z.ZodType<string> =>
  requiredInput(label).superRefine((text, ctx) => {
    const match = DATE_PATTERN.exec(text);
    if (match === null) {
      ctx.addIssue({ code: 'custom', message: messages.dateFormat(label, DATE_EXAMPLE) });
      return;
    }
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])] as const;
    if (year < MIN_YEAR || year > MAX_YEAR) {
      ctx.addIssue({
        code: 'custom',
        message: messages.dateYearRange(label, MIN_YEAR, MAX_YEAR, DATE_EXAMPLE),
      });
      return;
    }
    if (!isRealDate(year, month, day)) {
      ctx.addIssue({ code: 'custom', message: messages.dateFormat(label, DATE_EXAMPLE) });
    }
  });

/** 時刻項目。HH:mm(半角数字)・00:00〜23:59。文字列のまま返す。 */
export const timeText = (label: string): z.ZodType<string> =>
  requiredInput(label).superRefine((text, ctx) => {
    const match = TIME_PATTERN.exec(text);
    const isValid =
      match !== null && Number(match[1]) <= MAX_HOUR && Number(match[2]) <= MAX_MINUTE;
    if (!isValid) {
      ctx.addIssue({ code: 'custom', message: messages.timeFormat(label, TIME_EXAMPLE) });
    }
  });
