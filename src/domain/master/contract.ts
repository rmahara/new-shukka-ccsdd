import { z } from 'zod';
import { fields } from '@/domain/validation';

const CONTRACT_CODE_MAX = 10;
const NAME_MAX = 50;
const ADDRESS_MAX = 100;
const PHONE_MAX = 20;
const REMARKS_MAX = 200;
const PHONE_PATTERN = /^[0-9-]+$/;
const PHONE_LABEL = '電話番号';

/** 画面と repo が共有する契約の行。ui が import するため domain に置く。 */
export interface ContractRow {
  readonly contractCode: string;
  readonly contractorName: string | null;
  readonly siteName: string | null;
  readonly siteAddress: string | null;
  readonly phone: string | null;
  readonly remarks: string | null;
}

/**
 * 契約の入力スキーマ。キーは FormData のフィールド名と同じ。
 * 任意項目は空のとき null になる。電話番号は空でなければ半角数字とハイフンのみ。
 */
export const contractSchema = z.object({
  contractCode: fields.codeText('契約コード', { max: CONTRACT_CODE_MAX }),
  contractorName: fields.requiredText('施工者名', { max: NAME_MAX }),
  siteName: fields.requiredText('現場名', { max: NAME_MAX }),
  siteAddress: fields.optionalText('現場住所', { max: ADDRESS_MAX }),
  phone: fields
    .optionalText(PHONE_LABEL, { max: PHONE_MAX })
    .refine((value) => value === null || PHONE_PATTERN.test(value), {
      message: `${PHONE_LABEL}は半角数字とハイフンで入力してください。`,
    }),
  remarks: fields.optionalText('備考', { max: REMARKS_MAX }),
});

/** 検証済みの契約の入力。 */
export type ContractInput = z.output<typeof contractSchema>;

/** 検証済みの入力を行の型にする。 */
export const toContractRow = (input: ContractInput): ContractRow => ({
  contractCode: input.contractCode,
  contractorName: input.contractorName,
  siteName: input.siteName,
  siteAddress: input.siteAddress,
  phone: input.phone,
  remarks: input.remarks,
});
