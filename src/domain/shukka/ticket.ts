import { z } from 'zod';
import type { DecimalText } from '@/domain/numeric/decimal';
import { fields, messages } from '@/domain/validation';
import { parsePlanKey, parseTicketKey } from './keys';
import type { PlanKey, TicketKey } from './keys';

const VEHICLE_NO_MAX = 10;
const QUANTITY_INT_DIGITS = 2;
const QUANTITY_FRAC_DIGITS = 2;

/** 一覧と画面が共有する伝票の行。現場名・呼び方はマスタに無ければ null(ui は server を import できないため domain に置く)。 */
export interface TicketRow extends TicketKey {
  readonly contractCode: string;
  readonly mixNo: string;
  readonly vehicleNo: string;
  readonly producedQuantity: string;
  readonly departureTime: string;
  readonly dailyTicketSeq: number;
  readonly siteName: string | null;
  readonly callName: string | null;
}

/** 伝票の登録結果(予定のキー・採番した伝票No・当日伝票累計台数)。 */
export interface TicketRegisterOutcome {
  readonly planKey: PlanKey;
  readonly ticketSeq: number;
  readonly dailyTicketSeq: number;
}

/** 伝票の画面で選べる、その日の予定の 1 件。planKey は `planKeyToString` の文字列。 */
export interface TicketPlanOption {
  readonly planKey: string;
  readonly planNo: string;
  readonly contractCode: string;
  readonly mixNo: string;
  readonly siteName: string | null;
  readonly callName: string | null;
  /** この予定の次の伝票No(目安)。 */
  readonly nextTicketSeq: number;
}

/** サーバーから画面に渡す文脈。Map を使わない単純なオブジェクトと配列(JSON で往復できる)。 */
export interface TicketFormContext {
  readonly date: string;
  readonly plans: readonly TicketPlanOption[];
  /** その日の次の当日伝票累計台数(目安)。 */
  readonly nextDailyTicketSeq: number;
}

const rawKey = z.string().nullish();

const ticketBaseSchema = z.object({
  mode: z.enum(['new', 'update']),
  vehicleNo: fields.requiredText('車番', { max: VEHICLE_NO_MAX }),
  producedQuantity: fields.decimalText('製造量', {
    intDigits: QUANTITY_INT_DIGITS,
    fracDigits: QUANTITY_FRAC_DIGITS,
    exclusiveMin: '0' as DecimalText,
  }) as z.ZodType<DecimalText>,
  departureTime: fields.timeText('発時刻'),
  planKey: rawKey,
  ticketKey: rawKey,
});

/**
 * 伝票の登録の入力(FormData)。mode=new では planKey(予定のキー文字列)、
 * mode=update では ticketKey(伝票のキー文字列)でキーを特定し、使わない側は null にする。
 * キーが無い・形式違反のときは項目別エラー。
 */
export const ticketSchema = ticketBaseSchema
  .superRefine((input, ctx) => {
    if (input.mode === 'new' && parsePlanKey(input.planKey?.trim() ?? '') === null) {
      ctx.addIssue({ code: 'custom', path: ['planKey'], message: messages.selectRequired('予定') });
    }
    if (input.mode === 'update' && parseTicketKey(input.ticketKey?.trim() ?? '') === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['ticketKey'],
        message: messages.selectRequired('伝票'),
      });
    }
  })
  .transform((input) => ({
    ...input,
    planKey: input.mode === 'new' ? parsePlanKey(input.planKey?.trim() ?? '') : null,
    ticketKey: input.mode === 'update' ? parseTicketKey(input.ticketKey?.trim() ?? '') : null,
  }));

/** 検証済みの伝票の入力。 */
export type TicketInput = z.output<typeof ticketSchema>;

/** 検証済みの入力・確定した伝票のキー・予定とマスタから決まる値から、行の型を作る。 */
export const toTicketRow = (
  input: TicketInput,
  key: TicketKey,
  derived: Pick<TicketRow, 'contractCode' | 'mixNo' | 'dailyTicketSeq' | 'siteName' | 'callName'>,
): TicketRow => ({
  shipDate: key.shipDate,
  shipNo: key.shipNo,
  branchNo: key.branchNo,
  ticketSeq: key.ticketSeq,
  contractCode: derived.contractCode,
  mixNo: derived.mixNo,
  vehicleNo: input.vehicleNo,
  producedQuantity: input.producedQuantity,
  departureTime: input.departureTime,
  dailyTicketSeq: derived.dailyTicketSeq,
  siteName: derived.siteName,
  callName: derived.callName,
});
