import { describe, expect, it } from 'vitest';
import { toFieldErrors, type FieldErrors } from '@/domain/validation';
import {
  batchHeaderSchema,
  shouldCheckDailySeq,
  toBatchRow,
  type BatchFormContext,
  type BatchRegisterOutcome,
  type BatchRow,
} from './batch';

const valid = {
  mode: 'new',
  ticketKey: '2026-12-01|1|1|2',
  dailyBatchSeq: '3',
  batchNo: '1',
  weighTime: '09:30',
  batchVolume: '1.50',
};

const withField = (key: string, value: unknown): Record<string, unknown> => ({
  ...valid,
  [key]: value,
});

const errorsOf = (input: Record<string, unknown>): FieldErrors | null => {
  const result = batchHeaderSchema.safeParse(input);
  return result.success ? null : toFieldErrors(result.error);
};

describe('batchHeaderSchema(7.3, 7.10)', () => {
  it('正しい新規の入力は受け付け、伝票のキーを分解して batchKey は null にする', () => {
    expect(batchHeaderSchema.parse(valid)).toEqual({
      mode: 'new',
      dailyBatchSeq: 3,
      batchNo: 1,
      weighTime: '09:30',
      batchVolume: '1.50',
      ticketKey: { shipDate: '2026-12-01', shipNo: 1, branchNo: 1, ticketSeq: 2 },
      batchKey: null,
    });
  });

  describe('当日累計バッチ数', () => {
    const tooLarge = { dailyBatchSeq: '当日累計バッチ数は 3 桁以内の整数で入力してください。' };

    it.each(['1', '999'])('%s は受け付ける', (v) => {
      expect(errorsOf(withField('dailyBatchSeq', v))).toBeNull();
    });

    it('0 は「0 より大きい」エラーにする', () => {
      expect(errorsOf(withField('dailyBatchSeq', '0'))).toEqual({
        dailyBatchSeq: '当日累計バッチ数は 0 より大きい値で入力してください。',
      });
    });

    it.each(['1000', '-1', '1.5', 'abc'])('範囲外・形式違反(%s)は形式エラーにする', (v) => {
      expect(errorsOf(withField('dailyBatchSeq', v))).toEqual(tooLarge);
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('dailyBatchSeq', v))).toEqual({
        dailyBatchSeq: '当日累計バッチ数を入力してください。',
      });
    });

    it('文字列でも数値でも受け付け、数に直す', () => {
      expect(batchHeaderSchema.parse(withField('dailyBatchSeq', ' 12 '))).toMatchObject({
        dailyBatchSeq: 12,
      });
    });
  });

  describe('バッチ数', () => {
    it.each(['1', '99'])('%s は受け付ける', (v) => {
      expect(errorsOf(withField('batchNo', v))).toBeNull();
    });

    it('0 は「0 より大きい」エラーにする', () => {
      expect(errorsOf(withField('batchNo', '0'))).toEqual({
        batchNo: 'バッチ数は 0 より大きい値で入力してください。',
      });
    });

    it.each(['100', '-1', '1.5'])('範囲外・形式違反(%s)は形式エラーにする', (v) => {
      expect(errorsOf(withField('batchNo', v))).toEqual({
        batchNo: 'バッチ数は 2 桁以内の整数で入力してください。',
      });
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('batchNo', v))).toEqual({
        batchNo: 'バッチ数を入力してください。',
      });
    });
  });

  describe('計量時刻', () => {
    it.each(['00:00', '23:59'])('%s は受け付ける', (v) => {
      expect(errorsOf(withField('weighTime', v))).toBeNull();
    });

    it.each(['24:00', '12:60', '9:00'])('不正な時刻(%s)は形式エラーにする', (v) => {
      expect(errorsOf(withField('weighTime', v))).toEqual({
        weighTime: '計量時刻は HH:mm の形で入力してください(例: 08:30)。',
      });
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('weighTime', v))).toEqual({
        weighTime: '計量時刻を入力してください。',
      });
    });
  });

  describe('練量', () => {
    it.each(['99.99', '99', '0.01', '1.5'])('%s は受け付ける', (v) => {
      expect(errorsOf(withField('batchVolume', v))).toBeNull();
    });

    it.each(['100', '1.234', '-1', 'abc'])('桁超過・負数(%s)は形式エラー', (v) => {
      expect(errorsOf(withField('batchVolume', v))).toEqual({
        batchVolume: '練量は整数 2 桁、小数 2 桁以内の数値で入力してください。',
      });
    });

    it.each(['0', '0.00'])('0(%s)は「0 より大きい」エラーにする', (v) => {
      expect(errorsOf(withField('batchVolume', v))).toEqual({
        batchVolume: '練量は 0 より大きい値で入力してください。',
      });
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('batchVolume', v))).toEqual({
        batchVolume: '練量を入力してください。',
      });
    });
  });

  it('必須項目が全部ない新規の入力は項目別にエラーを返す', () => {
    expect(errorsOf({ mode: 'new', ticketKey: valid.ticketKey })).toEqual({
      dailyBatchSeq: '当日累計バッチ数を入力してください。',
      batchNo: 'バッチ数を入力してください。',
      weighTime: '計量時刻を入力してください。',
      batchVolume: '練量を入力してください。',
    });
  });

  it('mode が new / update 以外ならエラーにする', () => {
    expect(errorsOf(withField('mode', 'x'))).toHaveProperty('mode');
  });

  describe('新規は伝票のキーが必要', () => {
    it.each([undefined, '', 'abc', '2026-12-01|1|1', '2026-12-01|1|1|0', '2026-12-01|1|1|1|1'])(
      '伝票のキー(%j)が無効なら ticketKey のエラーにする',
      (v) => {
        expect(errorsOf(withField('ticketKey', v))).toEqual({
          ticketKey: '伝票を選んでください。',
        });
      },
    );

    it('バッチのキーが渡されても無視する', () => {
      expect(batchHeaderSchema.parse({ ...valid, batchKey: '2026-12-01|1|1|2|1' })).toMatchObject({
        batchKey: null,
      });
    });
  });

  describe('更新はバッチのキーが必要', () => {
    const update = {
      ...valid,
      mode: 'update',
      ticketKey: undefined,
      batchKey: '2026-12-01|1|1|2|1',
    };

    it('バッチのキーを分解して受け付け、ticketKey は null にする', () => {
      expect(batchHeaderSchema.parse(update)).toMatchObject({
        mode: 'update',
        ticketKey: null,
        batchKey: { shipDate: '2026-12-01', shipNo: 1, branchNo: 1, ticketSeq: 2, batchNo: 1 },
      });
    });

    it.each([
      undefined,
      '',
      'abc',
      '2026-12-01|1|1|2',
      '2026-12-01|1|1|2|0',
      '2026-12-01|1|1|2|100',
    ])('バッチのキー(%j)が無効なら batchKey のエラーにする', (v) => {
      expect(errorsOf({ ...update, batchKey: v })).toEqual({
        batchKey: 'バッチを選んでください。',
      });
    });

    it('伝票のキーだけでは更新できない', () => {
      expect(
        errorsOf({ ...update, batchKey: undefined, ticketKey: valid.ticketKey }),
      ).toHaveProperty('batchKey');
    });
  });
});

describe('shouldCheckDailySeq(7.5, 7.6)', () => {
  it.each([
    ['new', null, 3, true],
    ['new', 3, 3, true],
    ['update', 3, 3, false],
    ['update', 3, 4, true],
    ['update', null, 3, true],
  ] as const)('mode=%s 保存済み=%s 入力=%s なら %s', (mode, stored, input, expected) => {
    expect(shouldCheckDailySeq(mode, stored, input)).toBe(expected);
  });
});

describe('toBatchRow / 行・登録結果・画面の文脈の型', () => {
  it('バッチのキーと入力と伝票の情報から BatchRow を作る', () => {
    const input = batchHeaderSchema.parse({
      ...valid,
      mode: 'update',
      ticketKey: undefined,
      batchKey: '2026-12-01|1|1|2|1',
    });
    const row: BatchRow = toBatchRow(input, {
      shipDate: '2026-12-01',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 2,
      batchNo: 1,
    });
    expect(row).toEqual({
      shipDate: '2026-12-01',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 2,
      batchNo: 1,
      dailyBatchSeq: 3,
      weighTime: '09:30',
      batchVolume: '1.50',
    });
  });

  it('BatchRegisterOutcome は伝票のキーとバッチ数を持つ', () => {
    const outcome: BatchRegisterOutcome = {
      ticketKey: { shipDate: '2026-12-01', shipNo: 1, branchNo: 1, ticketSeq: 2 },
      batchNo: 4,
    };
    expect(outcome.batchNo).toBe(4);
  });

  it('BatchFormContext は Map を使わず JSON で往復できる', () => {
    const context: BatchFormContext = {
      date: '2026-12-01',
      tickets: [
        {
          ticketKey: '2026-12-01|1|1|2',
          planNo: '001-01',
          ticketSeq: 2,
          contractCode: 'C-001',
          mixNo: 'M1',
          vehicleNo: '1234',
          siteName: null,
          callName: null,
          nextBatchNo: 3,
        },
      ],
      nextDailyBatchSeq: 8,
    };
    expect(JSON.parse(JSON.stringify(context))).toEqual(context);
  });
});
