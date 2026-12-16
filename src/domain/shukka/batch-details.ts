import type { DecimalText } from '@/domain/numeric/decimal';
import { displayDigits } from '@/domain/numeric/format';
import type { MaterialKind } from '@/domain/master/material-kind';
import { err, ok, type FieldErrors, type Result } from '@/domain/result';
import { fields } from '@/domain/validation';
import { shukkaMessages } from './messages';

const AMOUNT_INT_DIGITS = 5;
const SURFACE_WATER_INT_DIGITS = 2;
const SURFACE_WATER_FRAC_DIGITS = 1;
const FINE_AGGREGATE: MaterialKind = 4;
const COARSE_AGGREGATE: MaterialKind = 5;
/** 全ビン空欄のエラーを載せる項目キー(8.8)。 */
export const ROWS_ERROR_KEY = 'rows';

/** フォームの 1 ビン分の入力。すべて文字列で、空欄は ''。 */
export interface BatchDetailInput {
  readonly binNo: number;
  readonly setValue: string;
  readonly measuredValue: string;
  readonly surfaceWaterRate: string;
}

/** 保存済みの 1 ビン分(表示した値)。空欄は ''。 */
export type BatchDetailStored = BatchDetailInput;

/** 明細に表示するビン(使用中 + 登録済み)。label は画面・エラー文言の表示名。 */
export interface BatchDetailBin {
  readonly binNo: number;
  readonly weighDecimals: number;
  readonly materialKind: MaterialKind;
  readonly label: string;
}

/** 検証済みの 1 ビン分。値は入力のままの文字列(計算しない。8.11)。 */
export interface ValidBatchDetail {
  readonly binNo: number;
  readonly setValue: DecimalText;
  readonly measuredValue: DecimalText;
  readonly surfaceWaterRate: DecimalText | null;
}

/** 表面水率を入力できる材料区分(4 細骨材・5 粗骨材。8.7)。 */
export function allowsSurfaceWater(kind: MaterialKind): boolean {
  return kind === FINE_AGGREGATE || kind === COARSE_AGGREGATE;
}

/** 保存済みの値を表示する小数桁。ビンの桁と保存値の桁の大きいほうで、保存値は丸めない(8.13)。 */
export function detailDisplayDigits(bin: BatchDetailBin, storedValue: string): number {
  const saved = storedValue.trim();
  return displayDigits(bin.weighDecimals, saved === '' ? null : (saved as DecimalText));
}

type FieldResult =
  | { readonly ok: true; readonly value: DecimalText | null }
  | { readonly ok: false; readonly message: string };

const parseAmount = (
  label: string,
  bin: BatchDetailBin,
  value: string,
  storedValue: string,
): FieldResult => {
  const saved = storedValue.trim();
  const parsed = fields
    .decimalText(label, {
      intDigits: AMOUNT_INT_DIGITS,
      fracDigits: bin.weighDecimals,
      required: false,
      unchangedFrom: saved === '' ? null : (saved as DecimalText),
    })
    .safeParse(value);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, message: parsed.error.issues.map((issue) => issue.message).join('\n') };
};

const parseSurfaceWater = (label: string, value: string): FieldResult => {
  const parsed = fields
    .decimalText(label, {
      intDigits: SURFACE_WATER_INT_DIGITS,
      fracDigits: SURFACE_WATER_FRAC_DIGITS,
      required: false,
    })
    .safeParse(value);
  return parsed.success
    ? { ok: true, value: parsed.data }
    : { ok: false, message: parsed.error.issues.map((issue) => issue.message).join('\n') };
};

/** 1 ビンを検査し、誤りは errors に項目別で追記する。入力がない・誤りがあるときは undefined。 */
function validateRow(
  bin: BatchDetailBin,
  stored: BatchDetailStored | undefined,
  input: BatchDetailInput,
  errors: Record<string, string>,
): ValidBatchDetail | undefined {
  const key = (name: string): string => `${bin.binNo}.${name}`;
  const setValue = parseAmount(`${bin.label}の設定値`, bin, input.setValue, stored?.setValue ?? '');
  const measured = parseAmount(
    `${bin.label}の計量値`,
    bin,
    input.measuredValue,
    stored?.measuredValue ?? '',
  );
  const water = parseSurfaceWater(`${bin.label}の表面水率`, input.surfaceWaterRate);

  const before = Object.keys(errors).length;
  if (!setValue.ok) errors[key('setValue')] = setValue.message;
  if (!measured.ok) errors[key('measuredValue')] = measured.message;

  const hasSet = input.setValue.trim() !== '';
  const hasMeasured = input.measuredValue.trim() !== '';
  const hasWater = input.surfaceWaterRate.trim() !== '';
  if (hasSet && !hasMeasured && measured.ok) {
    errors[key('measuredValue')] = shukkaMessages.weighRequired;
  }
  if (!hasSet && hasMeasured && setValue.ok) {
    errors[key('setValue')] = shukkaMessages.settingRequired;
  }
  if (hasWater) {
    if (!allowsSurfaceWater(bin.materialKind)) {
      errors[key('surfaceWaterRate')] = shukkaMessages.surfaceWaterNotAggregate;
    } else if (!water.ok) {
      errors[key('surfaceWaterRate')] = water.message;
    } else if (!hasSet && !hasMeasured) {
      errors[key('surfaceWaterRate')] = shukkaMessages.surfaceWaterOnly;
    }
  }

  if (Object.keys(errors).length > before) return undefined;
  if (!setValue.ok || !measured.ok || !water.ok) return undefined;
  if (setValue.value === null || measured.value === null) return undefined;
  return {
    binNo: bin.binNo,
    setValue: setValue.value,
    measuredValue: measured.value,
    surfaceWaterRate: water.value,
  };
}

const isBlankRow = (input: BatchDetailInput): boolean =>
  input.setValue.trim() === '' &&
  input.measuredValue.trim() === '' &&
  input.surfaceWaterRate.trim() === '';

/**
 * ビンごとの設定値・計量値・表面水率を検証する(8.2〜8.8, 8.11, 8.13)。
 * - 設定値と計量値は両方入れるか両方空。整数 5 桁、小数はビンの桁以内(保存値のまま変えていない値は、その桁まで)。
 * - 表面水率は空欄可・整数 2 桁・小数 1 桁。骨材以外のビンへの入力と、表面水率だけの入力は誤り。
 * - 入力のあるビンだけを保存対象として返す。全ビン空欄なら `rows` の誤り。
 * - ビン一覧にない・重複したビン番号の行は `<binNo>.binNo` の誤り。
 * - 誤りは `<binNo>.setValue` / `<binNo>.measuredValue` / `<binNo>.surfaceWaterRate` で全件返す。
 */
export function validateBatchDetails(
  bins: readonly BatchDetailBin[],
  stored: readonly BatchDetailStored[],
  inputs: readonly BatchDetailInput[],
): Result<readonly ValidBatchDetail[]> {
  const binByNo = new Map(bins.map((bin) => [bin.binNo, bin]));
  const storedByNo = new Map(stored.map((row) => [row.binNo, row]));
  const seen = new Set<number>();
  const errors: Record<string, string> = {};
  const valid: ValidBatchDetail[] = [];
  let hasAnyInput = false;

  for (const input of inputs) {
    const bin = binByNo.get(input.binNo);
    if (bin === undefined || seen.has(input.binNo)) {
      errors[`${input.binNo}.binNo`] = `ビン${input.binNo}の行が正しくありません。`;
      continue;
    }
    seen.add(input.binNo);
    if (isBlankRow(input)) continue;
    hasAnyInput = true;
    const row = validateRow(bin, storedByNo.get(input.binNo), input, errors);
    if (row !== undefined) valid.push(row);
  }

  if (!hasAnyInput && Object.keys(errors).length === 0) {
    errors[ROWS_ERROR_KEY] = shukkaMessages.allBinsBlank;
  }
  const fieldErrors: FieldErrors = errors;
  return Object.keys(fieldErrors).length > 0 ? err({ kind: 'validation', fieldErrors }) : ok(valid);
}
