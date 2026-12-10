import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VOLUME_FACTOR,
  mixHeaderSchema,
  toMixHeaderRow,
  type MixHeaderRow,
  type MixRegisterOutcome,
} from '@/domain/master/mix-header';
import { toFieldErrors, type FieldErrors } from '@/domain/validation';

const valid = {
  mixNo: 'A04163',
  nominalName: '24-18-20N',
  nominalStrength: '24',
  slumpCm: '18',
  maxAggregateMm: '20',
  cementType: '普通',
  volumeFactor: '1.015',
  fineAggregateRatio: '45.5',
  remarks: '備考',
};

const errorsOf = (input: Record<string, unknown>): FieldErrors | null => {
  const result = mixHeaderSchema.safeParse(input);
  return result.success ? null : toFieldErrors(result.error);
};

const withField = (key: string, value: unknown): Record<string, unknown> => ({
  ...valid,
  [key]: value,
});

describe('mixHeaderSchema(6.1〜6.4, 6.7)', () => {
  it('すべて正しい入力は受け付け、数値項目は数値にする', () => {
    const parsed = mixHeaderSchema.parse(valid);
    expect(parsed.nominalStrength).toBe(24);
    expect(parsed.slumpCm).toBe(18);
    expect(parsed.maxAggregateMm).toBe(20);
    expect(parsed.volumeFactor).toBe('1.015');
    expect(parsed.fineAggregateRatio).toBe('45.5');
  });

  it('任意項目が未入力でも受け付け、null にする', () => {
    const parsed = mixHeaderSchema.parse({
      mixNo: 'A1',
      nominalName: 'x',
      volumeFactor: '1.015',
    });
    expect(parsed).toEqual({
      mixNo: 'A1',
      nominalName: 'x',
      nominalStrength: null,
      slumpCm: null,
      maxAggregateMm: null,
      cementType: null,
      volumeFactor: '1.015',
      fineAggregateRatio: null,
      remarks: null,
    });
  });

  it('初期値の容積割増は 1.015', () => {
    expect(DEFAULT_VOLUME_FACTOR).toBe('1.015');
  });

  describe('配合番号', () => {
    it('10 文字ちょうどは受け付け、11 文字は桁数エラーにする', () => {
      expect(errorsOf(withField('mixNo', 'A'.repeat(10)))).toBeNull();
      expect(errorsOf(withField('mixNo', 'A'.repeat(11)))).toEqual({
        mixNo: '配合番号は 10 文字以内で入力してください。',
      });
    });

    it('未入力と記号入りを拒否する', () => {
      expect(errorsOf(withField('mixNo', ''))).toEqual({
        mixNo: '配合番号を入力してください。',
      });
      expect(errorsOf(withField('mixNo', 'A 1'))).toEqual({
        mixNo: '配合番号は半角英数字とハイフンで入力してください。',
      });
    });
  });

  describe('呼び方', () => {
    it('30 文字ちょうどは受け付け、31 文字と未入力は拒否する', () => {
      expect(errorsOf(withField('nominalName', 'あ'.repeat(30)))).toBeNull();
      expect(errorsOf(withField('nominalName', 'あ'.repeat(31)))).toEqual({
        nominalName: '呼び方は 30 文字以内で入力してください。',
      });
      expect(errorsOf(withField('nominalName', ' '))).toEqual({
        nominalName: '呼び方を入力してください。',
      });
    });
  });

  describe.each([
    ['nominalStrength', '呼び強度'],
    ['slumpCm', 'スランプ'],
    ['maxAggregateMm', '最大寸法'],
  ])('%s(任意の整数 3 桁以内)', (key, label) => {
    const message = `${label}は 3 桁以内の整数で入力してください。`;

    it('空・0・999 は受け付ける', () => {
      expect(errorsOf(withField(key, ''))).toBeNull();
      expect(mixHeaderSchema.parse(withField(key, '0'))).toMatchObject({ [key]: 0 });
      expect(mixHeaderSchema.parse(withField(key, '999'))).toMatchObject({ [key]: 999 });
    });

    it('4 桁・小数・負数・全角を拒否する', () => {
      for (const bad of ['1000', '1.5', '-1', '１２']) {
        expect(errorsOf(withField(key, bad))).toEqual({ [key]: message });
      }
    });
  });

  describe('セメントの種類', () => {
    it('30 文字ちょうどは受け付け、31 文字は拒否する', () => {
      expect(errorsOf(withField('cementType', 'A'.repeat(30)))).toBeNull();
      expect(errorsOf(withField('cementType', 'A'.repeat(31)))).toEqual({
        cementType: 'セメントの種類は 30 文字以内で入力してください。',
      });
    });
  });

  describe('備考', () => {
    it('200 文字ちょうどは受け付け、201 文字は拒否する', () => {
      expect(errorsOf(withField('remarks', 'A'.repeat(200)))).toBeNull();
      expect(errorsOf(withField('remarks', 'A'.repeat(201)))).toEqual({
        remarks: '備考は 200 文字以内で入力してください。',
      });
    });
  });

  describe('容積割増(6.2)', () => {
    it('0.001・9.999 は受け付ける', () => {
      expect(mixHeaderSchema.parse(withField('volumeFactor', '0.001')).volumeFactor).toBe('0.001');
      expect(mixHeaderSchema.parse(withField('volumeFactor', '9.999')).volumeFactor).toBe('9.999');
    });

    it('0 は「0 より大きい」エラーにする', () => {
      expect(errorsOf(withField('volumeFactor', '0'))).toEqual({
        volumeFactor: '容積割増は 0 より大きい値で入力してください。',
      });
    });

    it('10(整数 2 桁)と小数 4 桁は形式エラーにする', () => {
      const message = '容積割増は整数 1 桁、小数 3 桁以内の数値で入力してください。';
      expect(errorsOf(withField('volumeFactor', '10'))).toEqual({ volumeFactor: message });
      expect(errorsOf(withField('volumeFactor', '1.0151'))).toEqual({ volumeFactor: message });
    });

    it('空は必須エラーにする', () => {
      expect(errorsOf(withField('volumeFactor', ''))).toEqual({
        volumeFactor: '容積割増を入力してください。',
      });
    });
  });

  describe('細骨材率(6.3)', () => {
    it('空欄は null、0 と 100 と 100.0 は受け付ける', () => {
      expect(
        mixHeaderSchema.parse(withField('fineAggregateRatio', '')).fineAggregateRatio,
      ).toBeNull();
      for (const ok of ['0', '100', '100.0', '99.9']) {
        expect(errorsOf(withField('fineAggregateRatio', ok))).toBeNull();
      }
    });

    it('100.1 と 101 と 999 は範囲エラーにする', () => {
      for (const bad of ['100.1', '101', '999']) {
        expect(errorsOf(withField('fineAggregateRatio', bad))).toEqual({
          fineAggregateRatio: '細骨材率は 0〜100 の範囲で入力してください。',
        });
      }
    });

    it('小数 2 桁・4 桁・負数は形式エラーにする', () => {
      const message = '細骨材率は整数 3 桁、小数 1 桁以内の数値で入力してください。';
      for (const bad of ['45.55', '1000', '-1']) {
        expect(errorsOf(withField('fineAggregateRatio', bad))).toEqual({
          fineAggregateRatio: message,
        });
      }
    });
  });

  it('複数の誤りを項目ごとに返す', () => {
    const errors = errorsOf({ ...valid, mixNo: '', volumeFactor: '0' });
    expect(Object.keys(errors ?? {}).sort()).toEqual(['mixNo', 'volumeFactor']);
  });
});

describe('toMixHeaderRow', () => {
  it('検証済みの入力を行の型にする', () => {
    const row: MixHeaderRow = toMixHeaderRow(mixHeaderSchema.parse(valid));
    expect(row).toEqual({
      mixNo: 'A04163',
      nominalName: '24-18-20N',
      nominalStrength: 24,
      slumpCm: 18,
      maxAggregateMm: 20,
      cementType: '普通',
      volumeFactor: '1.015',
      fineAggregateRatio: '45.5',
      remarks: '備考',
    });
  });

  it('登録結果は保存した配合ヘッダを持つ', () => {
    const header = toMixHeaderRow(mixHeaderSchema.parse(valid));
    const outcome: MixRegisterOutcome = { status: 'saved', header };
    expect(outcome.header.mixNo).toBe('A04163');
  });
});
