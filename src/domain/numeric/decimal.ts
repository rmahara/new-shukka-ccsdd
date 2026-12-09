import DecimalJs from 'decimal.js';

/** 業務数値の精度(有効桁数)。現行の C# decimal(28〜29 桁)に合わせる。 */
const PRECISION = 28;

/** 業務数値は 2 進浮動小数を使わない。丸めは 0 から遠ざかる四捨五入(ROUND_HALF_UP)。 */
export const Decimal = DecimalJs.clone({
  precision: PRECISION,
  rounding: DecimalJs.ROUND_HALF_UP,
});
export type Decimal = InstanceType<typeof Decimal>;

declare const decimalTextBrand: unique symbol;
/** 小数の受け渡しに使う文字列。number(2 進浮動小数)は業務数値として受け付けない。 */
export type DecimalText = string & { readonly [decimalTextBrand]: true };

/**
 * DecimalText または Decimal を Decimal にする。
 * 型を迂回して number が渡された場合は、誤差の混入を防ぐため TypeError にする。
 */
export function toDecimal(value: DecimalText | Decimal): Decimal {
  if (value instanceof Decimal) return value;
  if (typeof value !== 'string') {
    throw new TypeError('業務数値に number は使えません。DecimalText(文字列)を使ってください。');
  }
  return new Decimal(value);
}

export const add = (a: Decimal, b: Decimal): Decimal => a.plus(b);
export const sub = (a: Decimal, b: Decimal): Decimal => a.minus(b);
export const mul = (a: Decimal, b: Decimal): Decimal => a.times(b);
export const div = (a: Decimal, b: Decimal): Decimal => a.div(b);

/**
 * 指定した小数桁へ、0 から遠ざかる四捨五入で丸める。値なしは値なしのまま返す。
 * 結果が 0 のときは符号を持たない 0 を返す(負のゼロを出さない)。
 */
export function roundTo(value: Decimal | null, digits: number): Decimal | null {
  if (value === null) return null;
  const rounded = value.toDecimalPlaces(digits, Decimal.ROUND_HALF_UP);
  return rounded.isZero() ? new Decimal(0) : rounded;
}
