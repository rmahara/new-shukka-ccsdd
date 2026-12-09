import { describe, expect, it } from 'vitest';
import {
  add,
  div,
  Decimal,
  mul,
  roundTo,
  sub,
  toDecimal,
  type DecimalText,
} from '@/domain/numeric/decimal';

const d = (text: string): Decimal => toDecimal(text as DecimalText);

describe('Decimal の四則演算', () => {
  it('0.1 + 0.2 は 0.3 になる(2進浮動小数の誤差がない)', () => {
    expect(add(d('0.1'), d('0.2')).toString()).toBe('0.3');
  });

  it('減算・乗算・除算ができる', () => {
    expect(sub(d('1'), d('0.9')).toString()).toBe('0.1');
    expect(mul(d('1.1'), d('1.1')).toString()).toBe('1.21');
    expect(div(d('1'), d('4')).toString()).toBe('0.25');
  });

  it('精度は 28 桁である', () => {
    expect(div(d('1'), d('3')).toString()).toBe('0.' + '3'.repeat(28));
  });
});

describe('toDecimal', () => {
  it('number を渡すと実行時に TypeError になる', () => {
    expect(() => toDecimal(0.1 as unknown as DecimalText)).toThrow(TypeError);
  });

  it('number を型で受け付けない', () => {
    expect(() => {
      // @ts-expect-error number は DecimalText にも Decimal にも代入できない
      toDecimal(1.5);
    }).toThrow(TypeError);
  });

  it('Decimal はそのまま返す', () => {
    const v = d('2.5');
    expect(toDecimal(v)).toBe(v);
  });
});

describe('roundTo(0 から遠ざかる四捨五入)', () => {
  it('0.5 は 1、-0.5 は -1 になる', () => {
    expect(roundTo(d('0.5'), 0)?.toString()).toBe('1');
    expect(roundTo(d('-0.5'), 0)?.toString()).toBe('-1');
  });

  it('2.675 は小数 2 桁で 2.68 になる', () => {
    expect(roundTo(d('2.675'), 2)?.toString()).toBe('2.68');
  });

  it('丸めた結果が負のゼロなら 0 になり、負号を持たない', () => {
    const r = roundTo(d('-0.4'), 0);
    expect(r?.toString()).toBe('0');
    expect(r?.isNegative()).toBe(false);
    expect(Object.is(r?.toNumber(), 0)).toBe(true);
  });

  it('値なしは値なしのまま返す', () => {
    expect(roundTo(null, 2)).toBeNull();
  });

  it('途中値は呼び出し側が丸めない限り丸めない', () => {
    expect(add(d('0.005'), d('0.004')).toString()).toBe('0.009');
  });
});
