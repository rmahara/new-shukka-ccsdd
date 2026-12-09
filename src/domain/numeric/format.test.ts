import { afterEach, describe, expect, it, vi } from 'vitest';
import { toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import { countFracDigits, parseDecimalText, toDecimalText } from '@/domain/numeric/decimal-text';
import { displayDigits, formatDecimal } from '@/domain/numeric/format';

const t = (text: string): DecimalText => text as DecimalText;
const d = (text: string) => toDecimal(t(text));

describe('countFracDigits', () => {
  it('小数桁数を数える(末尾の 0 も数える)', () => {
    expect(countFracDigits('3')).toBe(0);
    expect(countFracDigits('3.145')).toBe(3);
    expect(countFracDigits('3.30')).toBe(2);
    expect(countFracDigits('-12.5')).toBe(1);
  });
});

describe('toDecimalText', () => {
  it('固定桁で文字列にする(末尾の 0 を保つ)', () => {
    expect(toDecimalText(d('3.3'), 2)).toBe('3.30');
    expect(toDecimalText(d('3'), 0)).toBe('3');
  });

  it('負のゼロは出さない', () => {
    expect(toDecimalText(d('-0.004'), 2)).toBe('0.00');
    expect(toDecimalText(d('-0'), 0)).toBe('0');
  });

  it('桁数を超える値は 0 から遠ざかる四捨五入で丸める', () => {
    expect(toDecimalText(d('2.675'), 2)).toBe('2.68');
    expect(toDecimalText(d('-0.5'), 0)).toBe('-1');
  });

  it('指数表記にならない', () => {
    expect(toDecimalText(d('1e21'), 0)).toBe('1000000000000000000000');
    expect(toDecimalText(d('0.0000001'), 7)).toBe('0.0000001');
  });
});

describe('displayDigits', () => {
  it('ビン桁 2 で保存値 3.145 は 3 桁になる', () => {
    expect(displayDigits(2, t('3.145'))).toBe(3);
  });

  it('ビン桁の方が大きければビン桁、保存値なしならビン桁', () => {
    expect(displayDigits(3, t('3.1'))).toBe(3);
    expect(displayDigits(2, null)).toBe(2);
  });
});

describe('formatDecimal', () => {
  it('値なしは空文字', () => {
    expect(formatDecimal(null, 2)).toBe('');
  });

  it('保存値を丸めずに表示桁で表示する', () => {
    const saved = t('3.145');
    expect(formatDecimal(d(saved), displayDigits(2, saved))).toBe('3.145');
  });

  it('負のゼロを出さない', () => {
    expect(formatDecimal(d('-0.001'), 2)).toBe('0.00');
  });
});

describe('parseDecimalText', () => {
  it('3.30 は 3.30 のまま往復する', () => {
    const parsed = parseDecimalText('3.30');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toBe('3.30');
    expect(toDecimalText(toDecimal(parsed.value), countFracDigits(parsed.value))).toBe('3.30');
  });

  it.each(['12', '0', '0.5', '-1.25', '1000000.000'])('正しい形式 %s を受け付ける', (text) => {
    expect(parseDecimalText(text).ok).toBe(true);
  });

  it.each([
    '',
    ' ',
    ' 1',
    '1 ',
    '1,5',
    '1,000.5',
    '1e3',
    '.5',
    '5.',
    '--1',
    '+1',
    '１２',
    '1.2.3',
    'abc',
    'NaN',
    'Infinity',
  ])('形式不正 %j を拒否する', (text) => {
    const parsed = parseDecimalText(text);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error.kind).toBe('validation');
  });
});

describe('地域設定に依存しない', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('toLocaleString を地域設定ごとに差し替えても出力が変わらない', () => {
    const original = Number.prototype.toLocaleString;
    vi.spyOn(Number.prototype, 'toLocaleString').mockImplementation(function (this: number) {
      return original.call(this, 'de-DE');
    });
    expect(toDecimalText(d('1234.5'), 2)).toBe('1234.50');
    expect(formatDecimal(d('1234.5'), 1)).toBe('1234.5');
    expect(parseDecimalText('1234.5').ok).toBe(true);
    expect(parseDecimalText('1234,5').ok).toBe(false);
  });
});
