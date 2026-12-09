import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { DecimalText } from '@/domain/numeric/decimal';
import { fields, toFieldErrors, type FieldErrors } from '@/domain/validation';

const errorsOf = (schema: z.ZodType, input: unknown): FieldErrors | null => {
  const result = schema.safeParse(input);
  return result.success ? null : toFieldErrors(result.error);
};

describe('fields.requiredText', () => {
  const schema = z.object({ name: fields.requiredText('名前', { max: 5 }) });

  it('前後の空白を除いた値を返す', () => {
    expect(schema.parse({ name: '  山田 ' })).toEqual({ name: '山田' });
  });

  it.each(['', '   ', '　\t', undefined, null])('未入力(%j)は「を入力してください。」', (value) => {
    expect(errorsOf(schema, { name: value })).toEqual({ name: '名前を入力してください。' });
  });

  it('最大桁数ちょうどは受け付け、超過は桁数エラーにする', () => {
    expect(errorsOf(schema, { name: '12345' })).toBeNull();
    expect(errorsOf(schema, { name: '123456' })).toEqual({
      name: '名前は 5 文字以内で入力してください。',
    });
  });

  it('桁数は前後の空白を除いて数える', () => {
    expect(errorsOf(schema, { name: '  12345  ' })).toBeNull();
  });
});

describe('fields.optionalText', () => {
  const schema = z.object({ memo: fields.optionalText('備考', { max: 3 }) });

  it.each(['', '   ', undefined, null])('空(%j)は null になる', (value) => {
    expect(schema.parse({ memo: value })).toEqual({ memo: null });
  });

  it('値があれば前後の空白を除いて返す', () => {
    expect(schema.parse({ memo: ' ab ' })).toEqual({ memo: 'ab' });
  });

  it('桁数超過は桁数エラーにする(空白は数えない)', () => {
    expect(errorsOf(schema, { memo: ' abc ' })).toBeNull();
    expect(errorsOf(schema, { memo: 'abcd' })).toEqual({
      memo: '備考は 3 文字以内で入力してください。',
    });
  });
});

describe('fields.codeText', () => {
  const schema = z.object({ code: fields.codeText('契約コード', { max: 6 }) });

  it.each(['A01', 'ab-12', '0-9', 'Z'])('半角英数字とハイフン(%s)は受け付ける', (value) => {
    expect(schema.parse({ code: value })).toEqual({ code: value });
  });

  it('前後の空白を除いてから検証する', () => {
    expect(schema.parse({ code: ' A01 ' })).toEqual({ code: 'A01' });
  });

  it.each(['A_01', 'A 01', 'Ａ01', '１２', 'あ', 'A.1', 'A/1'])(
    'それ以外の文字(%s)は形式エラーにする',
    (value) => {
      expect(errorsOf(schema, { code: value })).toEqual({
        code: '契約コードは半角英数字とハイフンで入力してください。',
      });
    },
  );

  it('未入力は「を入力してください。」、桁数超過は桁数エラーにする', () => {
    expect(errorsOf(schema, { code: '  ' })).toEqual({ code: '契約コードを入力してください。' });
    expect(errorsOf(schema, { code: 'ABCDEFG' })).toEqual({
      code: '契約コードは 6 文字以内で入力してください。',
    });
  });
});

describe('fields.requiredSelect', () => {
  const schema = z.object({ kind: fields.requiredSelect('種別') });

  it('選択済みの値を返す', () => {
    expect(schema.parse({ kind: '1' })).toEqual({ kind: '1' });
  });

  it.each(['', '  ', undefined, null])('未選択(%j)は「を選んでください。」', (value) => {
    expect(errorsOf(schema, { kind: value })).toEqual({ kind: '種別を選んでください。' });
  });
});

describe('fields.decimalText', () => {
  const dt = (text: string): DecimalText => text as DecimalText;
  const build = (opts: Partial<Parameters<typeof fields.decimalText>[1]> = {}) =>
    z.object({
      qty: fields.decimalText('数量', { intDigits: 4, fracDigits: 2, ...opts }),
    });
  const formatMessage = '数量は整数 4 桁、小数 2 桁以内の数値で入力してください。';

  it.each(['0', '1', '1234', '0.5', '12.34', '1234.5', '1234.56', '007', '0.00'])(
    '桁数内の半角数値(%s)は文字列のまま受け付ける',
    (value) => {
      expect(build().parse({ qty: value })).toEqual({ qty: value });
    },
  );

  it('前後の空白を除いてから検証する', () => {
    expect(build().parse({ qty: ' 12.5 ' })).toEqual({ qty: '12.5' });
  });

  it.each(['-1', '-0.5', '-0'])('負の値(%s)は拒否する(5.3)', (value) => {
    expect(errorsOf(build(), { qty: value })).toEqual({ qty: formatMessage });
  });

  it.each(['１２', '1２', '１.５', '1.５'])('全角数字(%s)は拒否する(5.3)', (value) => {
    expect(errorsOf(build(), { qty: value })).toEqual({ qty: formatMessage });
  });

  it.each(['1e3', '1E3', '1.5e2', '+1', '1,000', '1 0', '.5', '5.', '1..5', 'abc', '1.2.3'])(
    '指数・符号・桁区切り・不正な形式(%s)は拒否する(5.3)',
    (value) => {
      expect(errorsOf(build(), { qty: value })).toEqual({ qty: formatMessage });
    },
  );

  it('整数桁の超過は拒否し、ちょうどは受け付ける(5.3)', () => {
    expect(errorsOf(build(), { qty: '12345' })).toEqual({ qty: formatMessage });
    expect(errorsOf(build(), { qty: '12345.5' })).toEqual({ qty: formatMessage });
    expect(errorsOf(build(), { qty: '9999' })).toBeNull();
  });

  it('小数桁の超過は拒否し、ちょうどは受け付ける(5.3)', () => {
    expect(errorsOf(build(), { qty: '1.234' })).toEqual({ qty: formatMessage });
    expect(errorsOf(build(), { qty: '1.23' })).toBeNull();
  });

  it('先頭ゼロは整数桁数に数える(00012 は 5 桁)', () => {
    expect(errorsOf(build(), { qty: '00012' })).toEqual({ qty: formatMessage });
    expect(errorsOf(build(), { qty: '0012' })).toBeNull();
  });

  describe('小数桁数 0(5.4)', () => {
    const schema = build({ fracDigits: 0 });
    const integerMessage = '数量は 4 桁以内の整数で入力してください。';

    it('整数は受け付ける', () => {
      expect(schema.parse({ qty: '1234' })).toEqual({ qty: '1234' });
    });

    it.each(['1.0', '1.5', '1.', '0.0'])('小数点を含む値(%s)は拒否する', (value) => {
      expect(errorsOf(schema, { qty: value })).toEqual({ qty: integerMessage });
    });

    it('整数桁の超過は拒否する', () => {
      expect(errorsOf(schema, { qty: '12345' })).toEqual({ qty: integerMessage });
    });
  });

  describe('必須と任意', () => {
    it.each(['', '   ', '　', undefined, null])(
      '必須(既定)の空(%j)は未入力エラーにする',
      (value) => {
        expect(errorsOf(build(), { qty: value })).toEqual({ qty: '数量を入力してください。' });
      },
    );

    it.each(['', '   ', undefined, null])(
      'required が false のとき空(%j)は null にする',
      (value) => {
        expect(build({ required: false }).parse({ qty: value })).toEqual({ qty: null });
      },
    );

    it('required が false でも値があれば検証する', () => {
      expect(errorsOf(build({ required: false }), { qty: '-1' })).toEqual({ qty: formatMessage });
      expect(build({ required: false }).parse({ qty: '1.5' })).toEqual({ qty: '1.5' });
    });
  });

  describe('下限(含まない)', () => {
    const schema = build({ exclusiveMin: dt('0') });
    const minMessage = '数量は 0 より大きい値で入力してください。';

    it.each(['0', '0.0', '0.00', '000'])('下限と等しい値(%s)は拒否する', (value) => {
      expect(errorsOf(schema, { qty: value })).toEqual({ qty: minMessage });
    });

    it.each(['0.01', '1', '1234.56'])('下限より大きい値(%s)は受け付ける', (value) => {
      expect(schema.parse({ qty: value })).toEqual({ qty: value });
    });

    it('小数の下限も比較できる', () => {
      const decimalMin = build({ exclusiveMin: dt('1.5') });
      expect(errorsOf(decimalMin, { qty: '1.50' })).toEqual({
        qty: '数量は 1.5 より大きい値で入力してください。',
      });
      expect(errorsOf(decimalMin, { qty: '1.51' })).toBeNull();
    });

    it('形式の誤りは下限エラーではなく形式エラーにする', () => {
      expect(errorsOf(schema, { qty: '-1' })).toEqual({ qty: formatMessage });
    });

    it('任意項目の空は下限の対象にしない', () => {
      expect(build({ exclusiveMin: dt('0'), required: false }).parse({ qty: '' })).toEqual({
        qty: null,
      });
    });
  });

  describe('表示した保存値の許容(5.9)と新規入力の上限(5.10)', () => {
    const schema = build({ fracDigits: 2, unchangedFrom: dt('3.145') });

    it('保存値のまま(文字列として一致)なら、その表示桁まで有効', () => {
      expect(schema.parse({ qty: '3.145' })).toEqual({ qty: '3.145' });
    });

    it('保存値の末尾の 0 も表示桁として許容する', () => {
      const trailing = build({ fracDigits: 2, unchangedFrom: dt('3.1450') });
      expect(trailing.parse({ qty: '3.1450' })).toEqual({ qty: '3.1450' });
    });

    it('保存値を 1 桁でも変えたら、表示桁の許容は外れる(3.1451 は無効)', () => {
      expect(errorsOf(schema, { qty: '3.1451' })).toEqual({ qty: formatMessage });
    });

    it('保存値と異なる新規入力は、ビンの小数桁が上限(3.145 と等価でも文字列が違えば超過)', () => {
      expect(errorsOf(build({ fracDigits: 2 }), { qty: '3.145' })).toEqual({ qty: formatMessage });
      expect(errorsOf(schema, { qty: '3.1450' })).toEqual({ qty: formatMessage });
    });

    it('保存値と異なる値でも、ビンの小数桁以内なら有効', () => {
      expect(schema.parse({ qty: '3.14' })).toEqual({ qty: '3.14' });
    });

    it('保存値が null なら許容は働かない', () => {
      expect(errorsOf(build({ unchangedFrom: null }), { qty: '3.145' })).toEqual({
        qty: formatMessage,
      });
    });

    it('保存値の許容があっても整数桁の上限は変わらない', () => {
      const wide = build({ fracDigits: 2, unchangedFrom: dt('12345.145') });
      expect(errorsOf(wide, { qty: '12345.145' })).toEqual({ qty: formatMessage });
    });

    it('保存値のままでも下限は適用する', () => {
      const withMin = build({ unchangedFrom: dt('0.000'), exclusiveMin: dt('0') });
      expect(errorsOf(withMin, { qty: '0.000' })).toEqual({
        qty: '数量は 0 より大きい値で入力してください。',
      });
    });

    it('小数桁数 0 の項目でも、保存値のままなら表示桁まで有効', () => {
      const integer = build({ fracDigits: 0, unchangedFrom: dt('5.0') });
      expect(integer.parse({ qty: '5.0' })).toEqual({ qty: '5.0' });
      expect(errorsOf(integer, { qty: '5.5' })).toEqual({
        qty: '数量は 4 桁以内の整数で入力してください。',
      });
    });
  });
});

describe('toFieldErrors', () => {
  const schema = z.object({
    name: fields.requiredText('名前', { max: 3 }),
    code: fields.codeText('コード', { max: 5 }),
    kind: fields.requiredSelect('種別'),
    memo: fields.optionalText('備考', { max: 2 }),
  });

  it('誤りのある項目だけに、その項目のメッセージを結び付ける', () => {
    const errors = errorsOf(schema, { name: 'ok', code: 'A_1', kind: '', memo: 'ab' });
    expect(errors).toEqual({
      code: 'コードは半角英数字とハイフンで入力してください。',
      kind: '種別を選んでください。',
    });
  });

  it('全項目の誤りを一括で返す', () => {
    const errors = errorsOf(schema, { name: '', code: '', kind: '', memo: 'abc' });
    expect(errors).toEqual({
      name: '名前を入力してください。',
      code: 'コードを入力してください。',
      kind: '種別を選んでください。',
      memo: '備考は 2 文字以内で入力してください。',
    });
  });

  it('同じ項目に複数の誤りがあれば最初のメッセージを採る', () => {
    const multi = z.object({ code: fields.codeText('コード', { max: 2 }) });
    expect(errorsOf(multi, { code: 'A_BCD' })).toEqual({
      code: 'コードは 2 文字以内で入力してください。',
    });
  });

  it('項目を持たないルート直下の誤りは、項目に結び付けず無視する', () => {
    const result = z.string().safeParse(1);
    expect(result.success).toBe(false);
    if (!result.success) expect(toFieldErrors(result.error)).toEqual({});
  });
});
