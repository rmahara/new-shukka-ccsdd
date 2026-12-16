import { fields } from '../validation';

const DATE_SCHEMA = fields.dateText('日付');

/** 日付文字列(yyyy-MM-dd・実在・年 2000〜2099)として正しいか。foundation の dateText と同じ規則。 */
export const isValidDateText = (text: string): boolean => {
  const parsed = DATE_SCHEMA.safeParse(text);
  // dateText は前後の空白を除いて通すため、元の文字列と同じものだけを正しいとする
  return parsed.success && parsed.data === text;
};

const JAPAN_TIME_ZONE = 'Asia/Tokyo';
// スウェーデン語ロケールの日付表記は yyyy-MM-dd(サーバーの TZ に依存せず日本時間で決める)
const JAPAN_DATE_FORMAT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: JAPAN_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** 日本時間での今日の日付(yyyy-MM-dd)。現在時刻は引数で受ける。 */
export function todayText(now: Date): string {
  return JAPAN_DATE_FORMAT.format(now);
}

/** クエリの日付が正しければそれを、そうでなければ fallback を返す。 */
export function resolveDate(query: string | undefined, fallback: string): string {
  return query !== undefined && isValidDateText(query) ? query : fallback;
}
