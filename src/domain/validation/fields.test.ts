import { describe, expect, it } from 'vitest';
import { z } from 'zod';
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
