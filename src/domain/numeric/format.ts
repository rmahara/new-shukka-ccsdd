import type { Decimal, DecimalText } from '@/domain/numeric/decimal';
import { countFracDigits, toDecimalText } from '@/domain/numeric/decimal-text';

/**
 * 表示桁を決める。ビンの小数桁と保存値の実際の小数桁の大きい方。
 * 保存値がなければビンの小数桁。保存値は丸めない。
 */
export function displayDigits(binDigits: number, saved: DecimalText | null): number {
  if (saved === null) return binDigits;
  return Math.max(binDigits, countFracDigits(saved));
}

/** 表示用の文字列にする。値なしは空文字。小数点は常にピリオド(地域設定に依存しない)。 */
export function formatDecimal(value: Decimal | null, digits: number): string {
  if (value === null) return '';
  return toDecimalText(value, digits);
}
