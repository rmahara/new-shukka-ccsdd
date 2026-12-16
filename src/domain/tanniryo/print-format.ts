import { Decimal, toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import { formatDecimal } from '@/domain/numeric/format';
import type { GosaDigits } from './types';

// 印字行の値の書式(要件 10.5〜10.7)。値なしは空文字。number は業務数値に使わない。

/** 基準の小数の最大桁数。 */
const KIJUN_MAX_DIGITS = 12;

const PASS_TEXT = '合格';
const FAIL_TEXT = '不合格';

/** 入力値(DecimalText)を固定桁の文字列にする。値なしは空文字。 */
export function formatText(value: DecimalText | null, digits: number): string {
  return value === null ? '' : formatDecimal(toDecimal(value), digits);
}

/** 差を「+1%」「0%」「-1%」の形にする(桁は差の桁、0 のときは符号なし)。 */
export function formatDiff(diff: Decimal | null, digits: GosaDigits): string {
  if (diff === null) return '';
  const text = formatDecimal(diff, digits);
  if (text.startsWith('-') || new Decimal(text).isZero()) return `${text}%`;
  return `+${text}%`;
}

/** 基準を「±{末尾の 0 を除いた値}%」にする(小数は最大 12 桁)。 */
export function formatKijun(kijun: DecimalText | null): string {
  if (kijun === null) return '';
  const trimmed = toDecimal(kijun).toDecimalPlaces(KIJUN_MAX_DIGITS).toFixed();
  return `±${trimmed}%`;
}

/** 合否を文字にする。判定なし(null)は空文字。 */
export function formatVerdict(pass: boolean | null): string {
  if (pass === null) return '';
  return pass ? PASS_TEXT : FAIL_TEXT;
}
