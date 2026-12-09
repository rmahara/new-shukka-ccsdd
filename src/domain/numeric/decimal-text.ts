import { err, ok, type AppError, type Result } from '@/domain/result';
import { roundTo, type Decimal, type DecimalText } from '@/domain/numeric/decimal';

/** 半角数字・任意の負符号・ピリオドの小数点のみ。指数、桁区切り、空白、全角は受け付けない。 */
const DECIMAL_TEXT_PATTERN = /^-?\d+(\.\d+)?$/;

/** 形式不正のときに使う固定の項目キー。この関数は項目名を知らないため、呼び出し側が項目名へ付け替える。 */
export const DECIMAL_TEXT_ERROR_KEY = 'value';
const DECIMAL_TEXT_ERROR_MESSAGE = '数値の形式が正しくありません。';

/** 小数文字列の形式だけを検査する(範囲・桁数の検査は含まない)。小数点は常にピリオド。 */
export function parseDecimalText(text: string): Result<DecimalText, AppError> {
  if (!DECIMAL_TEXT_PATTERN.test(text)) {
    return err({
      kind: 'validation',
      fieldErrors: { [DECIMAL_TEXT_ERROR_KEY]: DECIMAL_TEXT_ERROR_MESSAGE },
    });
  }
  return ok(text as DecimalText);
}

/** 小数点以下の桁数を数える(末尾の 0 も数える)。小数点がなければ 0。 */
export function countFracDigits(text: string): number {
  const pointIndex = text.indexOf('.');
  return pointIndex < 0 ? 0 : text.length - pointIndex - 1;
}

/** 固定桁の文字列にする。指数表記にせず、負のゼロは出さない。 */
export function toDecimalText(value: Decimal, digits: number): DecimalText {
  const rounded = roundTo(value, digits);
  // roundTo は null 以外では null を返さない
  return (rounded as Decimal).toFixed(digits) as DecimalText;
}
