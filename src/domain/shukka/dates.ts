import { fields } from '../validation';

const DATE_SCHEMA = fields.dateText('日付');

const pad2 = (value: number): string => String(value).padStart(2, '0');

/** 日付文字列(yyyy-MM-dd・実在・年 2000〜2099)として正しいか。foundation の dateText と同じ規則。 */
export const isValidDateText = (text: string): boolean => {
  const parsed = DATE_SCHEMA.safeParse(text);
  // dateText は前後の空白を除いて通すため、元の文字列と同じものだけを正しいとする
  return parsed.success && parsed.data === text;
};

/** 実行環境の現地時刻での今日の日付(yyyy-MM-dd)。現在時刻は引数で受ける。 */
export function todayText(now: Date): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

/** クエリの日付が正しければそれを、そうでなければ fallback を返す。 */
export function resolveDate(query: string | undefined, fallback: string): string {
  return query !== undefined && isValidDateText(query) ? query : fallback;
}
