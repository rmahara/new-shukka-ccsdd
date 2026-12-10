import { describe, expect, it } from 'vitest';
import { contractSchema, toContractRow, type ContractRow } from '@/domain/master/contract';
import { toFieldErrors, type FieldErrors } from '@/domain/validation';

const valid = {
  contractCode: 'C-001',
  contractorName: '架空建設',
  siteName: '架空ビル新築工事',
  siteAddress: '架空県架空市1-2-3',
  phone: '000-123-4567',
  remarks: '備考',
};

const errorsOf = (input: Record<string, unknown>): FieldErrors | null => {
  const result = contractSchema.safeParse(input);
  return result.success ? null : toFieldErrors(result.error);
};

const withField = (key: string, value: unknown): Record<string, unknown> => ({
  ...valid,
  [key]: value,
});

describe('contractSchema(1.1, 1.2)', () => {
  it('すべて正しい入力は受け付ける', () => {
    expect(contractSchema.parse(valid)).toEqual(valid);
  });

  it('任意項目が未入力でも受け付け、null にする', () => {
    const parsed = contractSchema.parse({
      contractCode: 'A1',
      contractorName: 'x',
      siteName: 'y',
    });
    expect(parsed).toEqual({
      contractCode: 'A1',
      contractorName: 'x',
      siteName: 'y',
      siteAddress: null,
      phone: null,
      remarks: null,
    });
  });

  describe('契約コード', () => {
    it('10 文字ちょうどは受け付け、11 文字は桁数エラーにする', () => {
      expect(errorsOf(withField('contractCode', 'A'.repeat(10)))).toBeNull();
      expect(errorsOf(withField('contractCode', 'A'.repeat(11)))).toEqual({
        contractCode: '契約コードは 10 文字以内で入力してください。',
      });
    });

    it.each(['', '  ', undefined])('未入力(%j)は必須エラーにする', (value) => {
      expect(errorsOf(withField('contractCode', value))).toEqual({
        contractCode: '契約コードを入力してください。',
      });
    });

    it.each(['A_1', 'Ａ１', 'あ', 'A 1'])('形式違反(%s)は形式エラーにする', (value) => {
      expect(errorsOf(withField('contractCode', value))).toEqual({
        contractCode: '契約コードは半角英数字とハイフンで入力してください。',
      });
    });
  });

  describe.each([
    ['contractorName', '施工者名'],
    ['siteName', '現場名'],
  ])('%s(%s)', (key, label) => {
    it('50 文字ちょうどは受け付け、51 文字は桁数エラーにする', () => {
      expect(errorsOf(withField(key, 'あ'.repeat(50)))).toBeNull();
      expect(errorsOf(withField(key, 'あ'.repeat(51)))).toEqual({
        [key]: `${label}は 50 文字以内で入力してください。`,
      });
    });

    it.each(['', '   ', undefined])('未入力(%j)は必須エラーにする', (value) => {
      expect(errorsOf(withField(key, value))).toEqual({ [key]: `${label}を入力してください。` });
    });
  });

  describe.each([
    ['siteAddress', '現場住所', 100],
    ['remarks', '備考', 200],
  ])('%s(%s)', (key, label, max) => {
    it('上限ちょうどは受け付け、超過は桁数エラーにする', () => {
      expect(errorsOf(withField(key, 'あ'.repeat(max)))).toBeNull();
      expect(errorsOf(withField(key, 'あ'.repeat(max + 1)))).toEqual({
        [key]: `${label}は ${max} 文字以内で入力してください。`,
      });
    });

    it('空は受け付けて null にする', () => {
      expect(contractSchema.parse(withField(key, ''))).toMatchObject({ [key]: null });
    });
  });

  describe('電話番号', () => {
    const formatError = { phone: '電話番号は半角数字とハイフンで入力してください。' };

    it('20 文字ちょうどは受け付け、21 文字は桁数エラーにする', () => {
      expect(errorsOf(withField('phone', '1'.repeat(20)))).toBeNull();
      expect(errorsOf(withField('phone', '1'.repeat(21)))).toEqual({
        phone: '電話番号は 20 文字以内で入力してください。',
      });
    });

    it.each(['0123456789', '03-1234-5678', '090-0000-0000'])(
      '半角数字とハイフン(%s)は受け付ける',
      (v) => {
        expect(errorsOf(withField('phone', v))).toBeNull();
      },
    );

    it.each(['０３-１２３４-５６７８', '03-1234-ABCD', 'abc', '03 1234', '(03)1234', '+8190'])(
      '全角・英字・その他の記号(%s)は形式エラーにする',
      (v) => {
        expect(errorsOf(withField('phone', v))).toEqual(formatError);
      },
    );

    it('ハイフンだけの入力は文字種の規則を満たすため受け付ける', () => {
      expect(errorsOf(withField('phone', '---'))).toBeNull();
    });

    it.each(['', '   ', undefined, null])('空(%j)は受け付けて null にする', (v) => {
      expect(contractSchema.parse(withField('phone', v))).toMatchObject({ phone: null });
    });
  });

  it('複数の誤りは項目別に返す', () => {
    expect(
      errorsOf({ contractCode: '', contractorName: '', siteName: 'ok', phone: 'abc' }),
    ).toEqual({
      contractCode: '契約コードを入力してください。',
      contractorName: '施工者名を入力してください。',
      phone: '電話番号は半角数字とハイフンで入力してください。',
    });
  });
});

describe('toContractRow', () => {
  it('parse 後の値を ContractRow にする(空の任意項目は null)', () => {
    const row: ContractRow = toContractRow(
      contractSchema.parse({ contractCode: 'A1', contractorName: 'x', siteName: 'y' }),
    );
    expect(row).toEqual({
      contractCode: 'A1',
      contractorName: 'x',
      siteName: 'y',
      siteAddress: null,
      phone: null,
      remarks: null,
    });
  });
});
