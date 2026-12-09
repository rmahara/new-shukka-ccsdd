import { z } from 'zod';
import { toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import { countFracDigits } from '@/domain/numeric/decimal-text';
import { dateText, timeText } from './date-time-fields';
import { messages } from './messages';

const CODE_PATTERN = /^[A-Za-z0-9-]+$/;

interface MaxOption {
  readonly max: number;
}

/** 必須の文字列。前後の空白を除いた値を返し、桁数も空白を除いて数える。 */
const requiredString = (label: string, max: number): z.ZodString =>
  z
    .string({ error: messages.required(label) })
    .trim()
    .min(1, messages.required(label))
    .max(max, messages.maxLength(label, max));

const requiredText = (label: string, { max }: MaxOption): z.ZodType<string> =>
  requiredString(label, max);

/** 任意の文字列。空(空白のみ・未指定・null)は null にする。 */
const optionalText = (label: string, { max }: MaxOption): z.ZodType<string | null> =>
  z
    .string()
    .nullish()
    .transform((value) => {
      const trimmed = value?.trim() ?? '';
      return trimmed === '' ? null : trimmed;
    })
    .pipe(z.string().max(max, messages.maxLength(label, max)).nullable());

/** コード項目(契約コード・配合番号など)。半角英数字とハイフンのみ。 */
const codeText = (label: string, { max }: MaxOption): z.ZodType<string> =>
  requiredString(label, max).regex(CODE_PATTERN, messages.codeFormat(label));

/** 必須の選択。未選択(空・未指定・null)を拒否する。 */
const requiredSelect = (label: string): z.ZodType<string> =>
  z
    .string({ error: messages.selectRequired(label) })
    .trim()
    .min(1, messages.selectRequired(label));

interface DecimalTextOptions {
  readonly intDigits: number;
  /** 0 のとき小数点も不可。 */
  readonly fracDigits: number;
  /** false のとき空は null にする。既定は必須。 */
  readonly required?: boolean;
  /** この値より大きいこと(この値は含まない)。 */
  readonly exclusiveMin?: DecimalText;
  /** 表示した保存値。入力が文字列として一致する間は、その実際の小数桁数まで許容する(5.9)。 */
  readonly unchangedFrom?: DecimalText | null;
}

/** 半角数字だけの非負小数。パターンは `^[0-9]{1,a}(\.[0-9]{1,b})?$`(b が 0 なら小数点なし)。 */
const decimalPattern = (intDigits: number, fracDigits: number): RegExp =>
  new RegExp(
    fracDigits === 0
      ? `^[0-9]{1,${intDigits}}$`
      : `^[0-9]{1,${intDigits}}(\\.[0-9]{1,${fracDigits}})?$`,
  );

/**
 * 数値項目。文字列のまま検証し、検証済みの文字列(DecimalText)を返す。
 * 前後の空白は除く。先頭ゼロは整数桁数に数える。
 * 入力が unchangedFrom と文字列として一致するときだけ、その小数桁数まで許容する。
 */
const decimalText = (
  label: string,
  {
    intDigits,
    fracDigits,
    required = true,
    exclusiveMin,
    unchangedFrom = null,
  }: DecimalTextOptions,
): z.ZodType<DecimalText | null> =>
  z
    .string({ error: messages.required(label) })
    .nullish()
    .transform((value, ctx): DecimalText | null => {
      const text = value?.trim() ?? '';
      const fail = (message: string): typeof z.NEVER => {
        ctx.issues.push({ code: 'custom', message, input: value });
        return z.NEVER;
      };
      if (text === '') return required ? fail(messages.required(label)) : null;

      const allowedFracDigits =
        unchangedFrom !== null && text === unchangedFrom
          ? Math.max(fracDigits, countFracDigits(unchangedFrom))
          : fracDigits;
      if (!decimalPattern(intDigits, allowedFracDigits).test(text)) {
        return fail(messages.decimalFormat(label, intDigits, fracDigits));
      }
      const decimal = text as DecimalText;
      if (exclusiveMin !== undefined && !toDecimal(decimal).greaterThan(toDecimal(exclusiveMin))) {
        return fail(messages.decimalGreaterThan(label, exclusiveMin));
      }
      return decimal;
    });

export const fields = {
  requiredText,
  optionalText,
  decimalText,
  dateText,
  timeText,
  codeText,
  requiredSelect,
};
