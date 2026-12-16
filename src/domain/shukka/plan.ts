import { z } from 'zod';
import type { DecimalText } from '@/domain/numeric/decimal';
import { fields, messages } from '@/domain/validation';
import { BRANCH_NO_MAX, SHIP_NO_MAX } from './keys';
import type { PlanKey } from './keys';

const CODE_MAX = 10;
const REMARKS_MAX = 200;
const QUANTITY_INT_DIGITS = 3;
const QUANTITY_FRAC_DIGITS = 2;
const POSITIVE_INTEGER = /^[1-9]\d*$/;

/** 一覧と画面が共有する予定の行。現場名・呼び方はマスタに無ければ null(ui は server を import できないため domain に置く)。 */
export interface PlanRow extends PlanKey {
  readonly contractCode: string;
  readonly mixNo: string;
  readonly plannedQuantity: string;
  readonly startTime: string;
  readonly remarks: string | null;
  readonly siteName: string | null;
  readonly callName: string | null;
}

/** 予定の登録結果(採番した出荷日・出荷No・枝番)。 */
export type PlanRegisterOutcome = PlanKey;

/** FormData の文字列または数を、1 以上 max 以下の整数にする。それ以外は null。 */
const toKeyNumber = (raw: string | number | null | undefined, max: number): number | null => {
  const text = typeof raw === 'number' ? String(raw) : (raw?.trim() ?? '');
  if (!POSITIVE_INTEGER.test(text)) return null;
  const value = Number(text);
  return value <= max ? value : null;
};

const rawKeyNumber = z.union([z.string(), z.number()]).nullish();

const planBaseSchema = z.object({
  mode: z.enum(['new', 'update']),
  shipDate: fields.dateText('出荷日'),
  contractCode: fields.codeText('契約', { max: CODE_MAX }),
  mixNo: fields.codeText('配合', { max: CODE_MAX }),
  plannedQuantity: fields.decimalText('予定数量', {
    intDigits: QUANTITY_INT_DIGITS,
    fracDigits: QUANTITY_FRAC_DIGITS,
    exclusiveMin: '0' as DecimalText,
  }) as z.ZodType<DecimalText>,
  startTime: fields.timeText('開始時刻'),
  remarks: fields.optionalText('備考', { max: REMARKS_MAX }),
  shipNo: rawKeyNumber,
  branchNo: rawKeyNumber,
});

/**
 * 予定の登録の入力(FormData)。mode=update では shipNo / branchNo でキーを特定する。
 * 新規では shipNo / branchNo は無視して null にする。更新で欠けた・範囲外のときは項目別エラー。
 */
export const planSchema = planBaseSchema
  .superRefine((input, ctx) => {
    if (input.mode !== 'update') return;
    if (toKeyNumber(input.shipNo, SHIP_NO_MAX) === null) {
      ctx.addIssue({ code: 'custom', path: ['shipNo'], message: messages.required('出荷No') });
    }
    if (toKeyNumber(input.branchNo, BRANCH_NO_MAX) === null) {
      ctx.addIssue({ code: 'custom', path: ['branchNo'], message: messages.required('枝番') });
    }
  })
  .transform((input) => ({
    ...input,
    shipNo: input.mode === 'update' ? toKeyNumber(input.shipNo, SHIP_NO_MAX) : null,
    branchNo: input.mode === 'update' ? toKeyNumber(input.branchNo, BRANCH_NO_MAX) : null,
  }));

/** 検証済みの予定の入力。 */
export type PlanInput = z.output<typeof planSchema>;

/** 検証済みの入力と確定したキー・マスタの名称から、行の型を作る。 */
export const toPlanRow = (
  input: PlanInput,
  key: Pick<PlanKey, 'shipNo' | 'branchNo'>,
  names: Pick<PlanRow, 'siteName' | 'callName'>,
): PlanRow => ({
  shipDate: input.shipDate,
  shipNo: key.shipNo,
  branchNo: key.branchNo,
  contractCode: input.contractCode,
  mixNo: input.mixNo,
  plannedQuantity: input.plannedQuantity,
  startTime: input.startTime,
  remarks: input.remarks,
  siteName: names.siteName,
  callName: names.callName,
});
