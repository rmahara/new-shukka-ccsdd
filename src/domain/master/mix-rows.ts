import { toDecimal, type DecimalText } from '@/domain/numeric/decimal';
import { err, ok, type FieldErrors, type Result } from '@/domain/result';
import type { MaterialKind } from '@/domain/master/material-kind';
import { fields } from '@/domain/validation';

const AMOUNT_INT_DIGITS = 5;
/** ビンの小数桁の最大値(bin.ts の上限と同じ)。配合表単位量の小数桁の上限に使う。 */
const MAX_WEIGH_DECIMALS = 4;
const RATIO_INT_DIGITS = 3;
const RATIO_FRAC_DIGITS = 1;
const RATIO_MIN_EXCLUSIVE = '0' as DecimalText;
const RATIO_MAX = '100';
const RATIO_RANGE_MESSAGE = '比率は 0 より大きく 100 以下の値で入力してください。';

/** フォームの 1 ビン分の入力。すべて文字列で、空欄は ''。 */
export interface MixRowInput {
  readonly binNo: number;
  readonly inputAmount: string;
  readonly ratio: string;
  readonly unitAmount: string;
}

/** 保存済みの 1 ビン分。ui が props で使うため domain に置く。 */
export interface MixRowStored {
  readonly binNo: number;
  readonly inputAmount: DecimalText | null;
  readonly ratio: DecimalText | null;
  readonly unitAmount: DecimalText | null;
}

/** 検証に必要なビンの情報。 */
export interface MixBinInfo {
  readonly binNo: number;
  readonly materialKind: MaterialKind;
  readonly weighDecimals: number;
  readonly isActive: boolean;
}

/** 検証済みの 1 ビン分。空欄は null。 */
export interface ValidMixRow {
  readonly binNo: number;
  readonly inputAmount: DecimalText | null;
  readonly ratio: DecimalText | null;
  readonly unitAmount: DecimalText | null;
}

type FieldResult =
  | { readonly ok: true; readonly value: DecimalText | null }
  | { readonly ok: false; readonly message: string };

/** 項目のスキーマで 1 つの値を検査する。 */
function parseField(schema: ReturnType<typeof fields.decimalText>, value: string): FieldResult {
  const parsed = schema.safeParse(value);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, message: parsed.error.issues.map((issue) => issue.message).join('\n') };
}

/**
 * 単位量系の項目。整数 5 桁、小数は fracDigits 以内。保存値のままなら表示桁まで。
 * 配合表単位量は形式のみ検査する(反映結果との一致は 2.6 の checkReflected が確認する)。
 */
function parseAmount(
  label: string,
  value: string,
  fracDigits: number,
  storedValue: DecimalText | null,
): FieldResult {
  return parseField(
    fields.decimalText(label, {
      intDigits: AMOUNT_INT_DIGITS,
      fracDigits,
      required: false,
      unchangedFrom: storedValue,
    }),
    value,
  );
}

/** 比率。空欄可、0 より大きく 100 以下、整数 3 桁・小数 1 桁以内。 */
function parseRatio(label: string, value: string): FieldResult {
  const parsed = parseField(
    fields.decimalText(label, {
      intDigits: RATIO_INT_DIGITS,
      fracDigits: RATIO_FRAC_DIGITS,
      required: false,
      exclusiveMin: RATIO_MIN_EXCLUSIVE,
    }),
    value,
  );
  if (parsed.ok && parsed.value !== null && toDecimal(parsed.value).greaterThan(RATIO_MAX)) {
    return { ok: false, message: RATIO_RANGE_MESSAGE };
  }
  return parsed;
}

/** 1 行を検査し、誤りは errors に項目別で追記する。誤りがあれば undefined。 */
function validateRow(
  bin: MixBinInfo,
  stored: MixRowStored | undefined,
  input: MixRowInput,
  errors: Record<string, string>,
): ValidMixRow | undefined {
  const results = {
    inputAmount: parseAmount(
      `ビン${bin.binNo}の単位量`,
      input.inputAmount,
      bin.weighDecimals,
      stored?.inputAmount ?? null,
    ),
    ratio: parseRatio(`ビン${bin.binNo}の比率`, input.ratio),
    unitAmount: parseAmount(
      `ビン${bin.binNo}の配合表単位量`,
      input.unitAmount,
      MAX_WEIGH_DECIMALS,
      stored?.unitAmount ?? null,
    ),
  };
  let isValid = true;
  for (const [name, result] of Object.entries(results)) {
    if (result.ok) continue;
    errors[`${bin.binNo}.${name}`] = result.message;
    isValid = false;
  }
  if (!isValid || !results.inputAmount.ok || !results.ratio.ok || !results.unitAmount.ok) {
    return undefined;
  }
  return {
    binNo: bin.binNo,
    inputAmount: results.inputAmount.value,
    ratio: results.ratio.value,
    unitAmount: results.unitAmount.value,
  };
}

/**
 * ビンごとの単位量・比率・配合表単位量の行を検証する(7.3〜7.5)。
 * - 使用中でないビンの行は受け取るが検査せず、結果にも含めない(登録時に取り除く。HG-08)。
 * - ビン一覧にない・重複したビン番号の行は `<binNo>.binNo` の誤りにする。
 * - 配合表単位量は形式のみ検査する(整数 5 桁・小数は最大 4 桁。保存値のままなら表示桁まで)。
 *   反映結果との一致は 2.6 の checkReflected が確認する。反映の最後のビンは 8.8 でビンの小数桁を超えうる。
 * - 誤りは `<binNo>.inputAmount` / `<binNo>.ratio` / `<binNo>.unitAmount` で全件返す。
 */
export function validateMixRows(
  bins: readonly MixBinInfo[],
  stored: readonly MixRowStored[],
  rows: readonly MixRowInput[],
): Result<readonly ValidMixRow[]> {
  const binByNo = new Map(bins.map((bin) => [bin.binNo, bin]));
  const storedByNo = new Map(stored.map((row) => [row.binNo, row]));
  const seen = new Set<number>();
  const errors: Record<string, string> = {};
  const valid: ValidMixRow[] = [];

  for (const input of rows) {
    const bin = binByNo.get(input.binNo);
    if (bin === undefined || seen.has(input.binNo)) {
      errors[`${input.binNo}.binNo`] = `ビン${input.binNo}の行が正しくありません。`;
      continue;
    }
    seen.add(input.binNo);
    if (!bin.isActive) continue;
    const row = validateRow(bin, storedByNo.get(input.binNo), input, errors);
    if (row !== undefined) valid.push(row);
  }

  const fieldErrors: FieldErrors = errors;
  return Object.keys(fieldErrors).length > 0 ? err({ kind: 'validation', fieldErrors }) : ok(valid);
}
