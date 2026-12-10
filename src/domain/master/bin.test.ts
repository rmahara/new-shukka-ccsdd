import { describe, expect, it } from 'vitest';
import {
  binSchema,
  checkKindLimit,
  isDecimalsReduction,
  toBinRow,
  type BinRegisterOutcome,
  type BinRow,
} from '@/domain/master/bin';
import { masterMessages } from '@/domain/master/messages';
import { toFieldErrors, type FieldErrors } from '@/domain/validation';

/** FormData 由来の値(すべて文字列)で組んだ正しい入力。 */
const valid = {
  binNo: '1',
  materialKind: '4',
  materialName: '砕砂',
  binSymbol: 'S1',
  weighDecimals: '0',
  isActive: 'true',
};

const withField = (key: string, value: unknown): Record<string, unknown> => ({
  ...valid,
  [key]: value,
});

const errorsOf = (input: Record<string, unknown>): FieldErrors | null => {
  const result = binSchema.safeParse(input);
  return result.success ? null : toFieldErrors(result.error);
};

describe('binSchema(3.1)', () => {
  it('正しい入力は型を変換して受け付ける', () => {
    expect(binSchema.parse(valid)).toEqual({
      binNo: 1,
      materialKind: 4,
      materialName: '砕砂',
      binSymbol: 'S1',
      weighDecimals: 0,
      isActive: true,
      confirmedDecimalsReduction: false,
    });
  });

  it('数値で渡された値も受け付ける', () => {
    const parsed = binSchema.parse({ ...valid, binNo: 13, materialKind: 6, weighDecimals: 4 });
    expect(parsed).toMatchObject({ binNo: 13, materialKind: 6, weighDecimals: 4 });
  });

  describe('ビン番号(1〜13)', () => {
    it.each(['1', '13', ' 7 '])('%j は受け付ける', (value) => {
      expect(errorsOf(withField('binNo', value))).toBeNull();
    });

    it.each(['0', '14', '-1', '1.5', 'abc', '１', '1e1', '+1'])(
      '%j は範囲・形式エラー',
      (value) => {
        expect(errorsOf(withField('binNo', value))).toEqual({
          binNo: 'ビン番号は 1〜13 の整数で入力してください。',
        });
      },
    );

    it.each(['', '  ', undefined, null])('未入力(%j)は「を入力してください。」', (value) => {
      expect(errorsOf(withField('binNo', value))).toEqual({
        binNo: 'ビン番号を入力してください。',
      });
    });
  });

  describe('材料区分(必須の選択、1〜6)', () => {
    it.each(['1', '2', '3', '4', '5', '6'])('%s は受け付ける', (value) => {
      expect(binSchema.parse(withField('materialKind', value)).materialKind).toBe(Number(value));
    });

    it.each(['', '  ', undefined, null])('未選択(%j)は「を選んでください。」', (value) => {
      expect(errorsOf(withField('materialKind', value))).toEqual({
        materialKind: '材料区分を選んでください。',
      });
    });

    it.each(['0', '7', '1.5', 'x'])('範囲外・不正(%j)は選択エラー', (value) => {
      expect(errorsOf(withField('materialKind', value))).toEqual({
        materialKind: '材料区分を選んでください。',
      });
    });
  });

  describe('材料名(必須・20 文字以内)', () => {
    it('20 文字ちょうどは受け付け、21 文字は桁数エラー', () => {
      expect(errorsOf(withField('materialName', 'あ'.repeat(20)))).toBeNull();
      expect(errorsOf(withField('materialName', 'あ'.repeat(21)))).toEqual({
        materialName: '材料名は 20 文字以内で入力してください。',
      });
    });

    it.each(['', '   ', undefined, null])('未入力(%j)は「を入力してください。」', (value) => {
      expect(errorsOf(withField('materialName', value))).toEqual({
        materialName: '材料名を入力してください。',
      });
    });
  });

  describe('ビン記号(半角英数字 1〜5 文字、必須)', () => {
    const symbolError = { binSymbol: 'ビン記号は半角英数字 1〜5 文字で入力してください。' };

    it.each(['A', 'ab12Z', 'AE1', '12345'])('%j は受け付ける', (value) => {
      expect(binSchema.parse(withField('binSymbol', value)).binSymbol).toBe(value);
    });

    it('前後の空白を除いた値を返す', () => {
      expect(binSchema.parse(withField('binSymbol', ' G1 ')).binSymbol).toBe('G1');
    });

    it.each(['', '   ', undefined, null])('0 文字(%j)はエラー', (value) => {
      expect(errorsOf(withField('binSymbol', value))).toEqual(symbolError);
    });

    it.each(['ABCDEF', '123456'])('6 文字(%s)はエラー', (value) => {
      expect(errorsOf(withField('binSymbol', value))).toEqual(symbolError);
    });

    it.each(['A-1', 'A_1', 'A 1', 'Ａ1', 'あ', 'A.1', 'A/1'])('記号・全角(%s)はエラー', (value) => {
      expect(errorsOf(withField('binSymbol', value))).toEqual(symbolError);
    });
  });

  describe('計量値の小数桁(0〜4 の整数)', () => {
    it.each(['0', '4', '2'])('%s は受け付ける', (value) => {
      expect(binSchema.parse(withField('weighDecimals', value)).weighDecimals).toBe(Number(value));
    });

    it.each(['-1', '5', '1.5', 'a'])('%s は範囲・形式エラー', (value) => {
      expect(errorsOf(withField('weighDecimals', value))).toEqual({
        weighDecimals: '計量値の小数桁は 0〜4 の整数で入力してください。',
      });
    });

    it.each(['', undefined, null])('未入力(%j)は「を入力してください。」', (value) => {
      expect(errorsOf(withField('weighDecimals', value))).toEqual({
        weighDecimals: '計量値の小数桁を入力してください。',
      });
    });
  });

  describe('使用の有無(チェックボックス)', () => {
    it.each([
      ['true', true],
      ['on', true],
      ['1', true],
      [true, true],
      ['false', false],
      ['0', false],
      ['', false],
      [undefined, false],
      [false, false],
    ])('%j は %s になる', (value, expected) => {
      expect(binSchema.parse(withField('isActive', value)).isActive).toBe(expected);
    });
  });

  describe('確認済みの印(confirmedDecimalsReduction)', () => {
    it('未指定は false、true / on なら true', () => {
      expect(binSchema.parse(valid).confirmedDecimalsReduction).toBe(false);
      expect(
        binSchema.parse({ ...valid, confirmedDecimalsReduction: 'true' })
          .confirmedDecimalsReduction,
      ).toBe(true);
      expect(
        binSchema.parse({ ...valid, confirmedDecimalsReduction: 'on' }).confirmedDecimalsReduction,
      ).toBe(true);
    });
  });

  it('複数の誤りを項目ごとに返す', () => {
    const errors = errorsOf({ ...valid, binNo: '14', binSymbol: '', weighDecimals: '5' });
    expect(Object.keys(errors ?? {}).sort()).toEqual(['binNo', 'binSymbol', 'weighDecimals']);
  });
});

describe('toBinRow', () => {
  it('検証済みの入力から確認済みの印を除いた行を作る', () => {
    const input = binSchema.parse({ ...valid, confirmedDecimalsReduction: 'true' });
    const row: BinRow = toBinRow(input);
    expect(row).toEqual({
      binNo: 1,
      materialKind: 4,
      materialName: '砕砂',
      weighDecimals: 0,
      isActive: true,
      binSymbol: 'S1',
    });
    expect('confirmedDecimalsReduction' in row).toBe(false);
  });
});

describe('checkKindLimit(3.5)', () => {
  const limits = [
    [1, 1],
    [2, 2],
    [3, 1],
    [4, 3],
    [5, 3],
    [6, 3],
  ] as const;

  it.each(limits)('区分 %i は他ビンが %i 個で達している', (kind, max) => {
    expect(checkKindLimit(kind, max)).toEqual({
      ok: false,
      max,
      message: masterMessages.binKindLimitReached(kind, max),
    });
  });

  it.each(limits)('区分 %i は他ビンが上限未満(%i - 1)なら登録できる', (kind, max) => {
    expect(checkKindLimit(kind, max - 1)).toEqual({ ok: true });
  });

  it('他ビンが 0 個なら登録できる', () => {
    expect(checkKindLimit(1, 0)).toEqual({ ok: true });
  });

  it('上限を超えた数でも拒否する', () => {
    expect(checkKindLimit(3, 2)).toMatchObject({ ok: false, max: 1 });
  });

  it('拒否の文言に区分名と上限を含む', () => {
    const result = checkKindLimit(6, 3);
    expect(result.ok ? '' : result.message).toBe('混和剤のビンは 3 個までしか登録できません。');
  });
});

describe('isDecimalsReduction(4.1, 4.4)', () => {
  it.each([
    // [使用状況の合計, 現在の桁, 新しい桁, 期待]
    [3, 3, 2, true],
    [3, 3, 3, false],
    [3, 2, 3, false],
    [1, 4, 0, true],
    [0, 3, 2, false],
    [0, 3, 3, false],
    [0, 2, 3, false],
  ])('使用 %i 件・現在 %i 桁 → 新しい %i 桁は %s', (usage, current, next, expected) => {
    expect(isDecimalsReduction(current, next, usage)).toBe(expected);
  });
});

describe('BinRegisterOutcome', () => {
  it('保存済みと確認が必要の 2 つの形を表せる', () => {
    const row: BinRow = {
      binNo: 1,
      materialKind: 1,
      materialName: 'セメント',
      weighDecimals: 0,
      isActive: true,
      binSymbol: 'C1',
    };
    const outcomes: readonly BinRegisterOutcome[] = [
      { status: 'saved', row },
      { status: 'needs_confirmation', message: masterMessages.binDecimalsReduceWarning },
    ];
    expect(outcomes.map((o) => o.status)).toEqual(['saved', 'needs_confirmation']);
  });
});
