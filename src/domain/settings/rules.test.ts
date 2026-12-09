import { describe, expect, it } from 'vitest';
import {
  GOSA_INJI_KETA_ERROR_KEY,
  HANTEI_KIJUN_ERROR_KEY,
  SETTING_DEFAULTS,
  parseGosaInjiKeta,
  parseHanteiKijun,
} from '@/domain/settings/rules';
import { SETTING_KEYS, hanteiKijunKey } from '@/domain/settings/keys';

describe('SETTING_KEYS / SETTING_DEFAULTS', () => {
  it('設定キーを返す', () => {
    expect(SETTING_KEYS).toEqual({
      companyName: 'KAISHA_MEI',
      factoryName: 'KOJO_MEI',
      gosaDigits: 'GOSA_INJI_KETA',
    });
  });

  it('既定値は判定基準 0、差の小数桁 0、会社名は空', () => {
    expect(SETTING_DEFAULTS).toEqual({ hanteiKijun: '0', gosaDigits: 0, companyName: '' });
  });
});

describe('hanteiKijunKey', () => {
  it('材料区分 1〜6 ごとのキーを返す', () => {
    expect([1, 2, 3, 4, 5, 6].map(hanteiKijunKey)).toEqual([
      'HANTEI_KIJUN_1',
      'HANTEI_KIJUN_2',
      'HANTEI_KIJUN_3',
      'HANTEI_KIJUN_4',
      'HANTEI_KIJUN_5',
      'HANTEI_KIJUN_6',
    ]);
  });

  it.each([0, 7, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])('%s は RangeError', (kind) => {
    expect(() => hanteiKijunKey(kind)).toThrow(RangeError);
  });
});

describe('parseHanteiKijun', () => {
  it.each(['0', '5', '0.5', '00.5', '12.340', '100'])('%s を受け付ける', (text) => {
    expect(parseHanteiKijun(text)).toEqual({ ok: true, value: text });
  });

  it.each([
    '-1',
    '-0',
    '+1',
    '+0',
    '',
    ' ',
    ' 1',
    '1 ',
    '1,000',
    '1e3',
    '1E3',
    '.5',
    '5.',
    '１',
    '0.5.1',
    'abc',
    'NaN',
  ])('%j を拒否し項目キーでエラーを返す', (text) => {
    const result = parseHanteiKijun(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.kind).toBe('validation');
    if (result.error.kind !== 'validation') return;
    expect(Object.keys(result.error.fieldErrors)).toEqual([HANTEI_KIJUN_ERROR_KEY]);
    expect(result.error.fieldErrors[HANTEI_KIJUN_ERROR_KEY]).toBeTruthy();
  });
});

describe('parseGosaInjiKeta', () => {
  it.each([
    ['0', 0],
    ['1', 1],
    ['2', 2],
  ] as const)('%s を %s として受け付ける', (text, expected) => {
    expect(parseGosaInjiKeta(text)).toEqual({ ok: true, value: expected });
  });

  it.each(['3', '-1', '1.0', '1.5', '', ' ', ' 1', '01', '03', '+1', '１', '1e0', 'a'])(
    '%j を拒否し項目キーでエラーを返す',
    (text) => {
      const result = parseGosaInjiKeta(text);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe('validation');
      if (result.error.kind !== 'validation') return;
      expect(Object.keys(result.error.fieldErrors)).toEqual([GOSA_INJI_KETA_ERROR_KEY]);
      expect(result.error.fieldErrors[GOSA_INJI_KETA_ERROR_KEY]).toBeTruthy();
    },
  );
});
