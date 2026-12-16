import { describe, expect, it } from 'vitest';
import { Decimal, type DecimalText } from '@/domain/numeric/decimal';
import { formatDiff, formatKijun, formatText, formatVerdict } from './print-format';

const t = (text: string): DecimalText => text as DecimalText;
const d = (text: string): Decimal => new Decimal(text);

describe('formatText', () => {
  it('値なしは空文字、値は指定の桁にそろえる', () => {
    expect(formatText(null, 1)).toBe('');
    expect(formatText(t('300'), 1)).toBe('300.0');
    expect(formatText(t('305.55'), 1)).toBe('305.6');
  });
});

describe('formatDiff', () => {
  it('正は + 、負は - 、0 は符号なしで、差の桁にそろえる', () => {
    expect(formatDiff(d('1'), 0)).toBe('+1%');
    expect(formatDiff(d('0'), 0)).toBe('0%');
    expect(formatDiff(d('-1'), 0)).toBe('-1%');
    expect(formatDiff(d('0'), 1)).toBe('0.0%');
    expect(formatDiff(d('0'), 2)).toBe('0.00%');
    expect(formatDiff(d('1.25'), 2)).toBe('+1.25%');
    expect(formatDiff(d('-1.2'), 1)).toBe('-1.2%');
  });

  it('丸めて 0 になる負の値は負のゼロを出さない', () => {
    expect(formatDiff(d('-0.004'), 2)).toBe('0.00%');
  });

  it('値なしは空文字', () => {
    expect(formatDiff(null, 1)).toBe('');
  });
});

describe('formatKijun', () => {
  it('末尾の 0 を除いた値に ± と % を付ける', () => {
    expect(formatKijun(t('1.50'))).toBe('±1.5%');
    expect(formatKijun(t('1.000'))).toBe('±1%');
    expect(formatKijun(t('10'))).toBe('±10%');
    expect(formatKijun(t('0'))).toBe('±0%');
  });

  it('小数は最大 12 桁', () => {
    expect(formatKijun(t('0.1234567890123456'))).toBe('±0.123456789012%');
  });

  it('値なしは空文字', () => {
    expect(formatKijun(null)).toBe('');
  });
});

describe('formatVerdict', () => {
  it('合格・不合格・判定なし', () => {
    expect(formatVerdict(true)).toBe('合格');
    expect(formatVerdict(false)).toBe('不合格');
    expect(formatVerdict(null)).toBe('');
  });
});
