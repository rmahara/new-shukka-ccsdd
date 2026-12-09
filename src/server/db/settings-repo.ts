import type { DecimalText } from '@/domain/numeric/decimal';
import { SETTING_KEYS, hanteiKijunKey, type MaterialKind } from '@/domain/settings/keys';
import { SETTING_DEFAULTS, parseGosaInjiKeta, parseHanteiKijun } from '@/domain/settings/rules';
import type { Db } from '@/server/db/connection';

const SELECT_SETTING_SQL = 'SELECT setting_value FROM settings WHERE setting_key = ?';
const UPSERT_SETTING_SQL =
  'INSERT INTO settings (setting_key, setting_value) VALUES (?, ?) ' +
  'ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value';

/** 設定値を返す。未登録(または値が NULL)は null。 */
export function readSetting(db: Db, key: string): string | null {
  const row = db.prepare(SELECT_SETTING_SQL).get(key) as
    { setting_value: string | null } | undefined;
  return row?.setting_value ?? null;
}

/** 設定値を登録または更新する(備考など他の列は変えない)。トランザクションは呼び出し側が張る。 */
export function writeSetting(db: Db, key: string, value: string): void {
  db.prepare(UPSERT_SETTING_SQL).run(key, value);
}

/** 材料区分ごとの合否判定基準。未登録・不正は既定値 '0'。 */
export function readHanteiKijun(db: Db, kind: MaterialKind): DecimalText {
  const stored = readSetting(db, hanteiKijunKey(kind));
  const parsed = parseHanteiKijun(stored ?? '');
  if (parsed.ok) return parsed.value;
  const fallback = parseHanteiKijun(SETTING_DEFAULTS.hanteiKijun);
  if (fallback.ok) return fallback.value;
  // 既定値の '0' は常に正しい形式なので、ここへは来ない。
  throw new Error('判定基準の既定値が不正です');
}

/** 差の小数桁。未登録・不正は既定値 0。 */
export function readGosaDigits(db: Db): 0 | 1 | 2 {
  const stored = readSetting(db, SETTING_KEYS.gosaDigits);
  if (stored === null) return SETTING_DEFAULTS.gosaDigits;
  const parsed = parseGosaInjiKeta(stored);
  return parsed.ok ? parsed.value : SETTING_DEFAULTS.gosaDigits;
}

/** 会社名。未登録は空文字。 */
export function readCompanyName(db: Db): string {
  return readSetting(db, SETTING_KEYS.companyName) ?? SETTING_DEFAULTS.companyName;
}
