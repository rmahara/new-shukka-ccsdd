import { z } from 'zod';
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

export const fields = { requiredText, optionalText, codeText, requiredSelect };
