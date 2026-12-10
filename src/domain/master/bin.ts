import { z } from 'zod';
import { isMaterialKind, maxBinsOf, MAX_BIN_NO } from '@/domain/master/material-kind';
import type { MaterialKind } from '@/domain/master/material-kind';
import { masterMessages } from '@/domain/master/messages';
import { fields, messages } from '@/domain/validation';

const MATERIAL_NAME_MAX = 20;
const MIN_BIN_NO = 1;
const MIN_WEIGH_DECIMALS = 0;
const MAX_WEIGH_DECIMALS = 4;
const BIN_SYMBOL_PATTERN = /^[0-9A-Za-z]{1,5}$/;
const INTEGER_PATTERN = /^[0-9]+$/;
const BIN_SYMBOL_MESSAGE = 'ビン記号は半角英数字 1〜5 文字で入力してください。';
const TRUE_TEXTS: ReadonlySet<string> = new Set(['true', 'on', '1']);

/** 画面と repo が共有するビンの行。ui が import するため domain に置く。 */
export interface BinRow {
  readonly binNo: number;
  readonly materialKind: MaterialKind;
  readonly materialName: string | null;
  readonly weighDecimals: number;
  readonly isActive: boolean;
  readonly binSymbol: string | null;
}

/** ビン登録の結果。小数桁を減らす変更は確認を求め、保存しない。 */
export type BinRegisterOutcome =
  | { readonly status: 'saved'; readonly row: BinRow }
  | { readonly status: 'needs_confirmation'; readonly message: string };

/** 未送信のキー(FormData に無い項目)も受け取って各項目の検証に渡す。 */
const looseInput = z.unknown().optional();

/** 入力(文字列・数値)を前後の空白を除いた文字列にする。それ以外は空文字。 */
const toTrimmedText = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

/**
 * 範囲つきの非負整数項目。半角数字だけを受け付け、数値を返す。
 * 未入力は「を入力してください。」、形式・範囲の誤りは範囲を示す文言にする。
 */
const boundedInteger = (label: string, min: number, max: number): z.ZodType<number> =>
  looseInput.transform((value, ctx): number => {
    const text = toTrimmedText(value);
    const fail = (message: string): typeof z.NEVER => {
      ctx.issues.push({ code: 'custom', message, input: value });
      return z.NEVER;
    };
    if (text === '') return fail(messages.required(label));
    const parsed = Number(text);
    if (!INTEGER_PATTERN.test(text) || parsed < min || parsed > max) {
      return fail(`${label}は ${min}〜${max} の整数で入力してください。`);
    }
    return parsed;
  });

/** 材料区分。未選択と 1〜6 以外は「を選んでください。」。 */
const materialKindField = looseInput.transform((value, ctx): MaterialKind => {
  const text = toTrimmedText(value);
  const parsed = Number(text);
  if (text === '' || !INTEGER_PATTERN.test(text) || !isMaterialKind(parsed)) {
    ctx.issues.push({ code: 'custom', message: messages.selectRequired('材料区分'), input: value });
    return z.NEVER;
  }
  return parsed;
});

/** ビン記号。半角英数字 1〜5 文字(現行 BN-03 の `^[0-9A-Za-z]{1,5}$`)。空もエラー。 */
const binSymbolField = looseInput.transform((value, ctx): string => {
  const text = toTrimmedText(value);
  if (!BIN_SYMBOL_PATTERN.test(text)) {
    ctx.issues.push({ code: 'custom', message: BIN_SYMBOL_MESSAGE, input: value });
    return z.NEVER;
  }
  return text;
});

/** チェックボックス。true / on / 1(または真偽値の true)だけが真で、未送信・空・その他は偽。 */
const checkboxField = looseInput.transform(
  (value): boolean => value === true || TRUE_TEXTS.has(toTrimmedText(value)),
);

/**
 * ビンの入力スキーマ。キーは FormData のフィールド名と同じ。
 * confirmedDecimalsReduction は「小数桁を減らす確認に同意した」印で、再送信のときだけ付く。
 */
export const binSchema = z.object({
  binNo: boundedInteger('ビン番号', MIN_BIN_NO, MAX_BIN_NO),
  materialKind: materialKindField,
  materialName: fields.requiredText('材料名', { max: MATERIAL_NAME_MAX }),
  binSymbol: binSymbolField,
  weighDecimals: boundedInteger('計量値の小数桁', MIN_WEIGH_DECIMALS, MAX_WEIGH_DECIMALS),
  isActive: checkboxField,
  confirmedDecimalsReduction: checkboxField,
});

/** 検証済みのビンの入力。 */
export type BinInput = z.output<typeof binSchema>;

/** 検証済みの入力を行の型にする(確認済みの印は行に含めない)。 */
export const toBinRow = (input: BinInput): BinRow => ({
  binNo: input.binNo,
  materialKind: input.materialKind,
  materialName: input.materialName,
  weighDecimals: input.weighDecimals,
  isActive: input.isActive,
  binSymbol: input.binSymbol,
});

export type KindLimitCheck =
  { readonly ok: true } | { readonly ok: false; readonly max: number; readonly message: string };

/**
 * 区分内のビン数が上限に達しているかを調べる(3.5)。
 * otherBinCount は登録するビン以外の同区分のビン数(未使用も含める。3.6)。
 */
export function checkKindLimit(kind: MaterialKind, otherBinCount: number): KindLimitCheck {
  const max = maxBinsOf(kind);
  if (otherBinCount < max) return { ok: true };
  return { ok: false, max, message: masterMessages.binKindLimitReached(kind, max) };
}

/**
 * 使用中のビンの小数桁を減らす変更か(4.1)。
 * usageTotal は配合表単位量と動荷重で使われている件数の合計。
 */
export function isDecimalsReduction(
  currentDecimals: number,
  newDecimals: number,
  usageTotal: number,
): boolean {
  return usageTotal > 0 && newDecimals < currentDecimals;
}
