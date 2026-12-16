import { z } from 'zod';
import type { DecimalText } from '@/domain/numeric/decimal';
import { fields, messages } from '@/domain/validation';
import { BATCH_NO_MAX, parseBatchKey, parseTicketKey } from './keys';
import type { BatchKey, TicketKey } from './keys';

const DAILY_BATCH_SEQ_DIGITS = 3;
const BATCH_NO_DIGITS = String(BATCH_NO_MAX).length;
const VOLUME_INT_DIGITS = 2;
const VOLUME_FRAC_DIGITS = 2;

/** 一覧が共有するバッチの行(バッチごとに 1 行。ヘッダの値と伝票のキー)。weighTime / batchVolume は未登録なら null。 */
export interface BatchRow extends BatchKey {
  readonly dailyBatchSeq: number;
  readonly weighTime: string | null;
  readonly batchVolume: string | null;
}

/** バッチの登録結果(伝票のキーとバッチ数)。 */
export interface BatchRegisterOutcome {
  readonly ticketKey: TicketKey;
  readonly batchNo: number;
}

/** バッチの画面で選べる、その日の伝票の 1 件。ticketKey は `ticketKeyToString` の文字列。 */
export interface BatchTicketOption {
  readonly ticketKey: string;
  readonly planNo: string;
  readonly ticketSeq: number;
  readonly contractCode: string;
  readonly mixNo: string;
  readonly vehicleNo: string;
  readonly siteName: string | null;
  readonly callName: string | null;
  /** この伝票の次のバッチ数(目安)。 */
  readonly nextBatchNo: number;
}

/** サーバーから画面に渡す文脈。Map を使わない単純なオブジェクトと配列(JSON で往復できる)。 */
export interface BatchFormContext {
  readonly date: string;
  readonly tickets: readonly BatchTicketOption[];
  /** その日の次の当日累計バッチ数(目安)。 */
  readonly nextDailyBatchSeq: number;
}

const rawKey = z.string().nullish();

/** 1 以上・digits 桁以内の整数項目。検証後は数にする。 */
const positiveInteger = (label: string, digits: number): z.ZodType<number> =>
  fields
    .decimalText(label, { intDigits: digits, fracDigits: 0, exclusiveMin: '0' as DecimalText })
    .transform((value) => Number(value));

const batchHeaderBaseSchema = z.object({
  mode: z.enum(['new', 'update']),
  dailyBatchSeq: positiveInteger('当日累計バッチ数', DAILY_BATCH_SEQ_DIGITS),
  batchNo: positiveInteger('バッチ数', BATCH_NO_DIGITS),
  weighTime: fields.timeText('計量時刻'),
  batchVolume: fields.decimalText('練量', {
    intDigits: VOLUME_INT_DIGITS,
    fracDigits: VOLUME_FRAC_DIGITS,
    exclusiveMin: '0' as DecimalText,
  }) as z.ZodType<DecimalText>,
  ticketKey: rawKey,
  batchKey: rawKey,
});

/**
 * バッチのヘッダの登録の入力(FormData)。mode=new では ticketKey(伝票のキー文字列)、
 * mode=update では batchKey(バッチのキー文字列)でキーを特定し、使わない側は null にする。
 * キーが無い・形式違反のときは項目別エラー。
 */
export const batchHeaderSchema = batchHeaderBaseSchema
  .superRefine((input, ctx) => {
    if (input.mode === 'new' && parseTicketKey(input.ticketKey?.trim() ?? '') === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['ticketKey'],
        message: messages.selectRequired('伝票'),
      });
    }
    if (input.mode === 'update' && parseBatchKey(input.batchKey?.trim() ?? '') === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['batchKey'],
        message: messages.selectRequired('バッチ'),
      });
    }
  })
  .transform((input) => ({
    ...input,
    ticketKey: input.mode === 'new' ? parseTicketKey(input.ticketKey?.trim() ?? '') : null,
    batchKey: input.mode === 'update' ? parseBatchKey(input.batchKey?.trim() ?? '') : null,
  }));

/** 検証済みのバッチのヘッダの入力。 */
export type BatchHeaderInput = z.output<typeof batchHeaderSchema>;

/** 検証済みの入力と確定したバッチのキーから、行の型を作る。 */
export const toBatchRow = (input: BatchHeaderInput, key: BatchKey): BatchRow => ({
  shipDate: key.shipDate,
  shipNo: key.shipNo,
  branchNo: key.branchNo,
  ticketSeq: key.ticketSeq,
  batchNo: key.batchNo,
  dailyBatchSeq: input.dailyBatchSeq,
  weighTime: input.weighTime,
  batchVolume: input.batchVolume,
});

/**
 * 当日累計バッチ数の重複を調べる必要があるか(7.5, 7.6)。
 * 新規は常に調べる。更新は、保存済みの値から変えたときだけ調べる。
 */
export function shouldCheckDailySeq(
  mode: 'new' | 'update',
  storedSeq: number | null,
  inputSeq: number,
): boolean {
  return mode === 'new' || storedSeq !== inputSeq;
}
