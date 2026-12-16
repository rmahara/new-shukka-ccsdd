import { describe, expect, it } from 'vitest';
import { toFieldErrors, type FieldErrors } from '@/domain/validation';
import {
  ticketSchema,
  toTicketRow,
  type TicketFormContext,
  type TicketRegisterOutcome,
  type TicketRow,
} from './ticket';

const valid = {
  mode: 'new',
  planKey: '2026-12-01|1|1',
  vehicleNo: '1234',
  producedQuantity: '3.30',
  departureTime: '09:00',
};

const withField = (key: string, value: unknown): Record<string, unknown> => ({
  ...valid,
  [key]: value,
});

const errorsOf = (input: Record<string, unknown>): FieldErrors | null => {
  const result = ticketSchema.safeParse(input);
  return result.success ? null : toFieldErrors(result.error);
};

describe('ticketSchema(4.6, 4.7)', () => {
  it('正しい新規の入力は受け付け、予定のキーを分解して ticketKey は null にする', () => {
    expect(ticketSchema.parse(valid)).toEqual({
      mode: 'new',
      vehicleNo: '1234',
      producedQuantity: '3.30',
      departureTime: '09:00',
      planKey: { shipDate: '2026-12-01', shipNo: 1, branchNo: 1 },
      ticketKey: null,
    });
  });

  describe('車番', () => {
    it('10 文字は受け付け、11 文字は桁数エラーにする', () => {
      expect(errorsOf(withField('vehicleNo', 'A'.repeat(10)))).toBeNull();
      expect(errorsOf(withField('vehicleNo', 'A'.repeat(11)))).toEqual({
        vehicleNo: '車番は 10 文字以内で入力してください。',
      });
    });

    it.each(['', '  ', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('vehicleNo', v))).toEqual({
        vehicleNo: '車番を入力してください。',
      });
    });
  });

  describe('製造量', () => {
    const formatError = {
      producedQuantity: '製造量は整数 2 桁、小数 2 桁以内の数値で入力してください。',
    };

    it.each(['99.99', '99', '0.01', '1', '3.3'])('%s は受け付ける', (v) => {
      expect(errorsOf(withField('producedQuantity', v))).toBeNull();
    });

    it.each(['100', '100.00', '1.234', '-1', 'abc'])(
      '桁超過・小数超過・負数(%s)は形式エラー',
      (v) => {
        expect(errorsOf(withField('producedQuantity', v))).toEqual(formatError);
      },
    );

    it.each(['0', '0.00'])('0(%s)は「0 より大きい」エラーにする', (v) => {
      expect(errorsOf(withField('producedQuantity', v))).toEqual({
        producedQuantity: '製造量は 0 より大きい値で入力してください。',
      });
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('producedQuantity', v))).toEqual({
        producedQuantity: '製造量を入力してください。',
      });
    });
  });

  describe('発時刻', () => {
    it.each(['00:00', '23:59'])('%s は受け付ける', (v) => {
      expect(errorsOf(withField('departureTime', v))).toBeNull();
    });

    it.each(['24:00', '12:60', '9:00'])('不正な時刻(%s)は形式エラーにする', (v) => {
      expect(errorsOf(withField('departureTime', v))).toEqual({
        departureTime: '発時刻は HH:mm の形で入力してください(例: 08:30)。',
      });
    });

    it.each(['', undefined])('未入力(%j)は必須エラーにする', (v) => {
      expect(errorsOf(withField('departureTime', v))).toEqual({
        departureTime: '発時刻を入力してください。',
      });
    });
  });

  it('必須項目が全部ない新規の入力は項目別にエラーを返す', () => {
    expect(errorsOf({ mode: 'new', planKey: valid.planKey })).toEqual({
      vehicleNo: '車番を入力してください。',
      producedQuantity: '製造量を入力してください。',
      departureTime: '発時刻を入力してください。',
    });
  });

  it('mode が new / update 以外ならエラーにする', () => {
    expect(errorsOf(withField('mode', 'x'))).toHaveProperty('mode');
  });

  describe('新規は予定のキーが必要', () => {
    it.each([undefined, '', 'abc', '2026-12-01|0|1', '2026-12-01|1|1|1'])(
      '予定のキー(%j)が無効なら planKey のエラーにする',
      (v) => {
        expect(errorsOf(withField('planKey', v))).toEqual({
          planKey: '予定を選んでください。',
        });
      },
    );

    it('伝票のキーが渡されても無視する', () => {
      expect(ticketSchema.parse({ ...valid, ticketKey: '2026-12-01|1|1|2' })).toMatchObject({
        ticketKey: null,
      });
    });
  });

  describe('更新は伝票のキーが必要', () => {
    const update = { ...valid, mode: 'update', planKey: undefined, ticketKey: '2026-12-01|1|1|2' };

    it('伝票のキーを分解して受け付け、planKey は null にする', () => {
      expect(ticketSchema.parse(update)).toMatchObject({
        mode: 'update',
        planKey: null,
        ticketKey: { shipDate: '2026-12-01', shipNo: 1, branchNo: 1, ticketSeq: 2 },
      });
    });

    it.each([undefined, '', 'abc', '2026-12-01|1|1', '2026-12-01|1|1|0'])(
      '伝票のキー(%j)が無効なら ticketKey のエラーにする',
      (v) => {
        expect(errorsOf({ ...update, ticketKey: v })).toEqual({
          ticketKey: '伝票を選んでください。',
        });
      },
    );

    it('予定のキーだけでは更新できない', () => {
      expect(errorsOf({ ...update, ticketKey: undefined, planKey: valid.planKey })).toHaveProperty(
        'ticketKey',
      );
    });
  });
});

describe('toTicketRow / 行・登録結果・画面の文脈の型', () => {
  it('伝票のキー・入力・予定の契約と配合・名称から TicketRow を作る', () => {
    const input = ticketSchema.parse({
      ...valid,
      mode: 'update',
      planKey: undefined,
      ticketKey: '2026-12-01|1|1|2',
    });
    const row: TicketRow = toTicketRow(
      input,
      { shipDate: '2026-12-01', shipNo: 1, branchNo: 1, ticketSeq: 2 },
      {
        contractCode: 'C-001',
        mixNo: 'M1',
        dailyTicketSeq: 5,
        siteName: null,
        callName: '呼び方',
      },
    );
    expect(row).toEqual({
      shipDate: '2026-12-01',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 2,
      contractCode: 'C-001',
      mixNo: 'M1',
      vehicleNo: '1234',
      producedQuantity: '3.30',
      departureTime: '09:00',
      dailyTicketSeq: 5,
      siteName: null,
      callName: '呼び方',
    });
  });

  it('TicketRegisterOutcome は予定のキー・伝票No・当日伝票累計台数を持つ', () => {
    const outcome: TicketRegisterOutcome = {
      planKey: { shipDate: '2026-12-01', shipNo: 1, branchNo: 1 },
      ticketSeq: 2,
      dailyTicketSeq: 5,
    };
    expect(outcome.dailyTicketSeq).toBe(5);
  });

  it('TicketFormContext は Map を使わず JSON で往復できる', () => {
    const context: TicketFormContext = {
      date: '2026-12-01',
      plans: [
        {
          planKey: '2026-12-01|1|1',
          planNo: '001-01',
          contractCode: 'C-001',
          mixNo: 'M1',
          siteName: null,
          callName: null,
          nextTicketSeq: 3,
        },
      ],
      nextDailyTicketSeq: 7,
    };
    expect(JSON.parse(JSON.stringify(context))).toEqual(context);
  });
});
