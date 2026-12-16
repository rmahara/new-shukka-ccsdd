import { describe, expect, it } from 'vitest';
import { toFieldErrors, type FieldErrors } from '@/domain/validation';
import { planSchema, toPlanRow, type PlanRegisterOutcome, type PlanRow } from './plan';

const valid = {
  mode: 'new',
  shipDate: '2026-12-01',
  contractCode: 'C-001',
  mixNo: 'M1',
  plannedQuantity: '12.50',
  startTime: '08:30',
  remarks: '備考',
};

const withField = (key: string, value: unknown): Record<string, unknown> => ({
  ...valid,
  [key]: value,
});

const errorsOf = (input: Record<string, unknown>): FieldErrors | null => {
  const result = planSchema.safeParse(input);
  return result.success ? null : toFieldErrors(result.error);
};

describe('planSchema(1.1, 1.2)', () => {
  it('すべて正しい新規の入力は受け付け、キーは null にする', () => {
    expect(planSchema.parse(valid)).toEqual({ ...valid, shipNo: null, branchNo: null });
  });

  it('備考が未入力でも受け付け、null にする', () => {
    const rest = withField('remarks', undefined);
    expect(planSchema.parse(rest)).toMatchObject({ remarks: null });
  });

  it('新規では shipNo / branchNo が渡されても無視する', () => {
    expect(planSchema.parse({ ...valid, shipNo: '5', branchNo: 'x' })).toMatchObject({
      shipNo: null,
      branchNo: null,
    });
  });

  describe('出荷日', () => {
    it.each(['2000-01-01', '2099-12-31', '2028-02-29'])('%s は受け付ける', (v) => {
      expect(errorsOf(withField('shipDate', v))).toBeNull();
    });

    it.each(['1999-12-31', '2100-01-01'])('範囲外の年(%s)は年範囲エラーにする', (v) => {
      expect(errorsOf(withField('shipDate', v))).toEqual({
        shipDate: '出荷日の年は 2000〜2099 の範囲で入力してください(例: 2026-12-01)。',
      });
    });

    it.each(['2026-02-30', '2026/12/01', 'abc'])('不正な日付(%s)は形式エラーにする', (v) => {
      expect(errorsOf(withField('shipDate', v))).toEqual({
        shipDate: '出荷日は yyyy-MM-dd の形で入力してください(例: 2026-12-01)。',
      });
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('shipDate', v))).toEqual({
        shipDate: '出荷日を入力してください。',
      });
    });
  });

  describe.each([
    ['contractCode', '契約'],
    ['mixNo', '配合'],
  ])('%s(%s)', (key, label) => {
    it('10 文字は受け付け、11 文字は桁数エラーにする', () => {
      expect(errorsOf(withField(key, 'A'.repeat(10)))).toBeNull();
      expect(errorsOf(withField(key, 'A'.repeat(11)))).toEqual({
        [key]: `${label}は 10 文字以内で入力してください。`,
      });
    });

    it.each(['', '  ', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField(key, v))).toEqual({ [key]: `${label}を入力してください。` });
    });

    it('形式違反は形式エラーにする', () => {
      expect(errorsOf(withField(key, 'あ'))).toEqual({
        [key]: `${label}は半角英数字とハイフンで入力してください。`,
      });
    });
  });

  describe('予定数量', () => {
    const formatError = {
      plannedQuantity: '予定数量は整数 3 桁、小数 2 桁以内の数値で入力してください。',
    };

    it.each(['999.99', '999', '0.01', '1', '12.5'])('%s は受け付ける', (v) => {
      expect(planSchema.parse(withField('plannedQuantity', v))).toMatchObject({
        plannedQuantity: v,
      });
    });

    it.each(['1000', '1000.00', '1.234', '-1', 'abc', '1.'])(
      '桁超過・小数超過・不正(%s)は形式エラーにする',
      (v) => {
        expect(errorsOf(withField('plannedQuantity', v))).toEqual(formatError);
      },
    );

    it.each(['0', '0.00'])('0(%s)は「0 より大きい」エラーにする', (v) => {
      expect(errorsOf(withField('plannedQuantity', v))).toEqual({
        plannedQuantity: '予定数量は 0 より大きい値で入力してください。',
      });
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('plannedQuantity', v))).toEqual({
        plannedQuantity: '予定数量を入力してください。',
      });
    });
  });

  describe('開始時刻', () => {
    it.each(['00:00', '23:59', '08:30'])('%s は受け付ける', (v) => {
      expect(errorsOf(withField('startTime', v))).toBeNull();
    });

    it.each(['24:00', '12:60', '8:30', '0830'])('不正な時刻(%s)は形式エラーにする', (v) => {
      expect(errorsOf(withField('startTime', v))).toEqual({
        startTime: '開始時刻は HH:mm の形で入力してください(例: 08:30)。',
      });
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('startTime', v))).toEqual({
        startTime: '開始時刻を入力してください。',
      });
    });
  });

  describe('備考', () => {
    it('200 文字は受け付け、201 文字は桁数エラーにする', () => {
      expect(errorsOf(withField('remarks', 'あ'.repeat(200)))).toBeNull();
      expect(errorsOf(withField('remarks', 'あ'.repeat(201)))).toEqual({
        remarks: '備考は 200 文字以内で入力してください。',
      });
    });

    it.each(['', '  ', null])('空(%j)は null にする', (v) => {
      expect(planSchema.parse(withField('remarks', v))).toMatchObject({ remarks: null });
    });
  });

  it('必須項目が全部ない入力は項目別にエラーを返す', () => {
    expect(errorsOf({ mode: 'new' })).toEqual({
      shipDate: '出荷日を入力してください。',
      contractCode: '契約を入力してください。',
      mixNo: '配合を入力してください。',
      plannedQuantity: '予定数量を入力してください。',
      startTime: '開始時刻を入力してください。',
    });
  });

  it('mode が new / update 以外ならエラーにする', () => {
    expect(errorsOf(withField('mode', 'x'))).toHaveProperty('mode');
    expect(errorsOf({ ...valid, mode: undefined })).toHaveProperty('mode');
  });

  describe('更新(mode=update)', () => {
    const update = { ...valid, mode: 'update' };

    it('shipNo / branchNo を数にして受け付ける(文字列・数のどちらも)', () => {
      expect(planSchema.parse({ ...update, shipNo: '12', branchNo: '3' })).toMatchObject({
        shipNo: 12,
        branchNo: 3,
      });
      expect(planSchema.parse({ ...update, shipNo: 999, branchNo: 99 })).toMatchObject({
        shipNo: 999,
        branchNo: 99,
      });
    });

    it('shipNo / branchNo がなければ項目別エラーにする', () => {
      expect(errorsOf(update)).toEqual({
        shipNo: '出荷Noを入力してください。',
        branchNo: '枝番を入力してください。',
      });
      expect(errorsOf({ ...update, shipNo: '', branchNo: '1' })).toEqual({
        shipNo: '出荷Noを入力してください。',
      });
    });

    it.each(['0', '1000', '-1', '1.5', 'abc'])('範囲外の shipNo(%s)はエラーにする', (v) => {
      expect(errorsOf({ ...update, shipNo: v, branchNo: '1' })).toEqual({
        shipNo: '出荷Noを入力してください。',
      });
    });

    it.each(['0', '100', 'abc'])('範囲外の branchNo(%s)はエラーにする', (v) => {
      expect(errorsOf({ ...update, shipNo: '1', branchNo: v })).toEqual({
        branchNo: '枝番を入力してください。',
      });
    });
  });
});

describe('toPlanRow / 行・登録結果の型', () => {
  it('検証済みの入力と現場名・呼び方から PlanRow を作る(空は null)', () => {
    const input = planSchema.parse(valid);
    const row: PlanRow = toPlanRow(
      input,
      { shipNo: 2, branchNo: 1 },
      { siteName: null, callName: null },
    );
    expect(row).toEqual({
      shipDate: '2026-12-01',
      shipNo: 2,
      branchNo: 1,
      contractCode: 'C-001',
      mixNo: 'M1',
      plannedQuantity: '12.50',
      startTime: '08:30',
      remarks: '備考',
      siteName: null,
      callName: null,
    });
  });

  it('PlanRegisterOutcome は出荷日・出荷No・枝番を持つ', () => {
    const outcome: PlanRegisterOutcome = { shipDate: '2026-12-01', shipNo: 1, branchNo: 1 };
    expect(outcome.shipNo).toBe(1);
  });
});
