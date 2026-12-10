import { z } from 'zod';
import { toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import { fields } from '@/domain/validation';

const MIX_NO_MAX = 10;
const NOMINAL_NAME_MAX = 30;
const CEMENT_TYPE_MAX = 30;
const REMARKS_MAX = 200;
const INTEGER_FIELD_INT_DIGITS = 3;
const VOLUME_FACTOR_INT_DIGITS = 1;
const VOLUME_FACTOR_FRAC_DIGITS = 3;
const RATIO_INT_DIGITS = 3;
const RATIO_FRAC_DIGITS = 1;
const RATIO_MAX = '100';
const RATIO_LABEL = '細骨材率';

/** 新規登録時の容積割増の初期値(6.4)。 */
export const DEFAULT_VOLUME_FACTOR = '1.015';

/** 画面と repo が共有する配合ヘッダの行。ui が import するため domain に置く。 */
export interface MixHeaderRow {
  readonly mixNo: string;
  readonly nominalName: string | null;
  readonly nominalStrength: number | null;
  readonly slumpCm: number | null;
  readonly maxAggregateMm: number | null;
  readonly cementType: string | null;
  readonly volumeFactor: DecimalText | null;
  readonly fineAggregateRatio: DecimalText | null;
  readonly remarks: string | null;
}

/** 配合の登録結果。保存した配合ヘッダを返す。 */
export type MixRegisterOutcome = { readonly status: 'saved'; readonly header: MixHeaderRow };

/** 任意の整数(3 桁以内)。空は null、値は数値にする。小数は不可。 */
const optionalInteger = (label: string): z.ZodType<number | null> =>
  fields
    .decimalText(label, { intDigits: INTEGER_FIELD_INT_DIGITS, fracDigits: 0, required: false })
    .transform((value) => (value === null ? null : Number(value)));

/** 細骨材率。空欄可、0〜100(100 を含む)、整数 3 桁・小数 1 桁以内。 */
const fineAggregateRatioField: z.ZodType<DecimalText | null> = fields
  .decimalText(RATIO_LABEL, {
    intDigits: RATIO_INT_DIGITS,
    fracDigits: RATIO_FRAC_DIGITS,
    required: false,
  })
  .refine((value) => value === null || !toDecimal(value).greaterThan(RATIO_MAX), {
    message: `${RATIO_LABEL}は 0〜${RATIO_MAX} の範囲で入力してください。`,
  });

/**
 * 配合ヘッダの入力スキーマ。キーは FormData のフィールド名と同じ。
 * 任意項目は空のとき null になる。
 */
export const mixHeaderSchema = z.object({
  mixNo: fields.codeText('配合番号', { max: MIX_NO_MAX }),
  nominalName: fields.requiredText('呼び方', { max: NOMINAL_NAME_MAX }),
  nominalStrength: optionalInteger('呼び強度'),
  slumpCm: optionalInteger('スランプ'),
  maxAggregateMm: optionalInteger('最大寸法'),
  cementType: fields.optionalText('セメントの種類', { max: CEMENT_TYPE_MAX }),
  volumeFactor: fields.decimalText('容積割増', {
    intDigits: VOLUME_FACTOR_INT_DIGITS,
    fracDigits: VOLUME_FACTOR_FRAC_DIGITS,
    required: true,
    exclusiveMin: '0' as DecimalText,
  }),
  fineAggregateRatio: fineAggregateRatioField,
  remarks: fields.optionalText('備考', { max: REMARKS_MAX }),
});

/** 検証済みの配合ヘッダの入力。 */
export type MixHeaderInput = z.output<typeof mixHeaderSchema>;

/** 検証済みの入力を行の型にする。 */
export const toMixHeaderRow = (input: MixHeaderInput): MixHeaderRow => ({
  mixNo: input.mixNo,
  nominalName: input.nominalName,
  nominalStrength: input.nominalStrength,
  slumpCm: input.slumpCm,
  maxAggregateMm: input.maxAggregateMm,
  cementType: input.cementType,
  volumeFactor: input.volumeFactor,
  fineAggregateRatio: input.fineAggregateRatio,
  remarks: input.remarks,
});
