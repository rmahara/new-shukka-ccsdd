import { err, ok, type AppError, type Result } from '@/domain/result';
import type { DecimalText } from '@/domain/numeric/decimal';
import { parseDecimalText } from '@/domain/numeric/decimal-text';

/** 検証エラーの項目キー(fieldErrors のキー)。 */
export const HANTEI_KIJUN_ERROR_KEY = 'hanteiKijun';
export const GOSA_INJI_KETA_ERROR_KEY = 'gosaDigits';

const HANTEI_KIJUN_ERROR_MESSAGE = '合否判定基準は 0 以上の数値(小数可)で入力してください。例: 0.5';
const GOSA_INJI_KETA_ERROR_MESSAGE = '差の小数桁は 0、1、2 のいずれかを入力してください。';

/** 未登録・不正のときに返す既定値(要件 6.1)。 */
export const SETTING_DEFAULTS = {
  hanteiKijun: '0',
  gosaDigits: 0,
  companyName: '',
} as const;

const GOSA_DIGITS_PATTERN = /^[0-2]$/;

function validationError(key: string, message: string): Result<never, AppError> {
  return err({ kind: 'validation', fieldErrors: { [key]: message } });
}

/** 合否判定基準: 0 以上の数値(小数可)。負・符号・桁区切り・指数表記・負のゼロは不可(要件 6.5)。 */
export function parseHanteiKijun(text: string): Result<DecimalText, AppError> {
  const parsed = parseDecimalText(text);
  if (!parsed.ok || parsed.value.startsWith('-')) {
    return validationError(HANTEI_KIJUN_ERROR_KEY, HANTEI_KIJUN_ERROR_MESSAGE);
  }
  return ok(parsed.value);
}

/** 差の小数桁: 半角の '0'・'1'・'2' のみ。空・空白・先頭ゼロ・符号・小数・全角は不可(要件 6.4)。 */
export function parseGosaInjiKeta(text: string): Result<0 | 1 | 2, AppError> {
  if (!GOSA_DIGITS_PATTERN.test(text)) {
    return validationError(GOSA_INJI_KETA_ERROR_KEY, GOSA_INJI_KETA_ERROR_MESSAGE);
  }
  return ok(Number(text) as 0 | 1 | 2);
}
