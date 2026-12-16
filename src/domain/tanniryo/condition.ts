import type { DecimalText } from '@/domain/numeric/decimal';
import { parseGosaInjiKeta, parseHanteiKijun } from '@/domain/settings/rules';
import type { MaterialKind } from '@/domain/settings/keys';
import { isValidDateText } from '@/domain/shukka/dates';
import { tanniryoMessages } from './messages';
import { compareShipNoRange } from './ticket-filter';
import {
  CONDITION_FIELD_KEYS,
  KIJUN_FIELD_KEYS,
  type ConditionFieldKey,
  type GosaDigits,
  type JudgeSettings,
  type TanniryoCondition,
} from './types';

// 出力条件の検証と、検索条件(URL の searchParams)との相互変換。
// 基準・差の桁の検証は設定値の既存関数を使い、出荷No の大小は ticket-filter の比較を使う。

/** 項目別の誤り(誤りのある項目だけがキーを持つ)。 */
export type ConditionErrors = Readonly<Partial<Record<ConditionFieldKey, string>>>;

export type ConditionResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: ConditionErrors };

type KijunFieldKey = (typeof KIJUN_FIELD_KEYS)[number];

/** 入力欄の生の値(未検証)。 */
export interface RawCondition {
  readonly shipDateFrom: string;
  readonly shipDateTo: string;
  readonly shipNoFrom: string;
  readonly shipNoTo: string;
  readonly kijun1: string;
  readonly kijun2: string;
  readonly kijun3: string;
  readonly kijun4: string;
  readonly kijun5: string;
  readonly kijun6: string;
  readonly gosaDigits: string;
  readonly showKijun: boolean;
}

/** 保存の入口が検証する項目(基準 6 区分と差の桁)。 */
export type RawJudgeSettings = Pick<RawCondition, KijunFieldKey | 'gosaDigits'>;

/** 検索条件の値(Next.js の searchParams と同じ形)。 */
export type SearchParamsInput = Readonly<Record<string, string | readonly string[] | undefined>>;

/** 出荷No: 3 桁の数字に、「-」と 2〜3 桁の数字を 0〜2 組続けた形(要件 1.6)。 */
const SHIP_NO_PATTERN = /^[0-9]{3}(-[0-9]{2,3}){0,2}$/;

const SHOW_KIJUN_PARAM = 'showKijun';
const SHOW_KIJUN_ON = '1';
const SHOW_KIJUN_OFF = '0';

const KIND_BY_KIJUN_KEY: Readonly<Record<KijunFieldKey, MaterialKind>> = {
  kijun1: 1,
  kijun2: 2,
  kijun3: 3,
  kijun4: 4,
  kijun5: 5,
  kijun6: 6,
};

type ErrorMap = Partial<Record<ConditionFieldKey, string>>;

function isShipNoShapeValid(text: string): boolean {
  return text === '' || SHIP_NO_PATTERN.test(text);
}

function validateShipDates(raw: RawCondition, errors: ErrorMap): void {
  const fromValid = isValidDateText(raw.shipDateFrom);
  const toValid = isValidDateText(raw.shipDateTo);
  if (!fromValid) errors.shipDateFrom = tanniryoMessages.shipDateFormat;
  if (!toValid) errors.shipDateTo = tanniryoMessages.shipDateFormat;
  // yyyy-MM-dd は文字列の大小が日付の大小と一致する
  if (fromValid && toValid && raw.shipDateFrom > raw.shipDateTo) {
    errors.shipDateFrom = tanniryoMessages.shipDateRange;
  }
}

function validateShipNos(raw: RawCondition, errors: ErrorMap): void {
  const fromValid = isShipNoShapeValid(raw.shipNoFrom);
  const toValid = isShipNoShapeValid(raw.shipNoTo);
  if (!fromValid) errors.shipNoFrom = tanniryoMessages.shipNoFormat;
  if (!toValid) errors.shipNoTo = tanniryoMessages.shipNoFormat;
  const bothSpecified = raw.shipNoFrom !== '' && raw.shipNoTo !== '';
  if (
    fromValid &&
    toValid &&
    bothSpecified &&
    compareShipNoRange(raw.shipNoFrom, raw.shipNoTo) > 0
  ) {
    errors.shipNoFrom = tanniryoMessages.shipNoRange;
  }
}

/** 判定基準と差の桁を検証する。誤りは errors に足し、正しければ設定値を返す。 */
function checkJudgeSettings(raw: RawJudgeSettings, errors: ErrorMap): JudgeSettings | null {
  const kijun: Partial<Record<MaterialKind, DecimalText>> = {};
  let hasError = false;
  for (const key of KIJUN_FIELD_KEYS) {
    const kind = KIND_BY_KIJUN_KEY[key];
    const parsed = parseHanteiKijun(raw[key]);
    if (parsed.ok) {
      kijun[kind] = parsed.value;
    } else {
      errors[key] = tanniryoMessages.kijunInvalid(kind);
      hasError = true;
    }
  }
  const digits = parseGosaInjiKeta(raw.gosaDigits);
  if (!digits.ok) {
    errors.gosaDigits = tanniryoMessages.gosaDigitsInvalid;
    return null;
  }
  if (hasError) return null;
  return {
    kijunByKind: kijun as Readonly<Record<MaterialKind, DecimalText>>,
    gosaDigits: digits.value,
  };
}

/** 保存の操作が使う入口。判定基準 6 区分と差の桁だけを検証する(出荷日・出荷No は見ない)。 */
export function validateJudgeSettings(raw: RawJudgeSettings): ConditionResult<JudgeSettings> {
  const errors: ErrorMap = {};
  const settings = checkJudgeSettings(raw, errors);
  return settings === null ? { ok: false, errors } : { ok: true, value: settings };
}

/** 出力条件のすべての項目を検証する。誤りは項目ごとにすべて返す(要件 1.12)。 */
export function validateCondition(raw: RawCondition): ConditionResult<TanniryoCondition> {
  const errors: ErrorMap = {};
  validateShipDates(raw, errors);
  validateShipNos(raw, errors);
  const settings = checkJudgeSettings(raw, errors);
  if (settings === null || Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      shipDateFrom: raw.shipDateFrom,
      shipDateTo: raw.shipDateTo,
      shipNoFrom: raw.shipNoFrom,
      shipNoTo: raw.shipNoTo,
      kijunByKind: settings.kijunByKind,
      gosaDigits: settings.gosaDigits,
      showKijun: raw.showKijun,
    },
  };
}

// ---------------------------------------------------------------------------
// 検索条件との相互変換
// ---------------------------------------------------------------------------

/** 条件 → 入力欄の生の値。 */
export function conditionToRaw(condition: TanniryoCondition): RawCondition {
  const { kijunByKind } = condition;
  return {
    shipDateFrom: condition.shipDateFrom,
    shipDateTo: condition.shipDateTo,
    shipNoFrom: condition.shipNoFrom,
    shipNoTo: condition.shipNoTo,
    kijun1: kijunByKind[1],
    kijun2: kijunByKind[2],
    kijun3: kijunByKind[3],
    kijun4: kijunByKind[4],
    kijun5: kijunByKind[5],
    kijun6: kijunByKind[6],
    gosaDigits: String(condition.gosaDigits satisfies GosaDigits),
    showKijun: condition.showKijun,
  };
}

function pickText(params: SearchParamsInput, key: string, fallback: string): string {
  const value = params[key];
  if (value === undefined) return fallback;
  return typeof value === 'string' ? value : (value[0] ?? fallback);
}

/**
 * 検索条件 → 入力欄の生の値。未指定の項目は defaults(保存済みの設定値や初期の出荷日)を使う。
 * 空文字の指定は「空」として扱い、既定値に置き換えない。
 */
export function searchParamsToRaw(params: SearchParamsInput, defaults: RawCondition): RawCondition {
  const text = (key: ConditionFieldKey): string => pickText(params, key, defaults[key]);
  const showKijunText = pickText(params, SHOW_KIJUN_PARAM, '');
  const hasShowKijun = params[SHOW_KIJUN_PARAM] !== undefined;
  return {
    shipDateFrom: text('shipDateFrom'),
    shipDateTo: text('shipDateTo'),
    shipNoFrom: text('shipNoFrom'),
    shipNoTo: text('shipNoTo'),
    kijun1: text('kijun1'),
    kijun2: text('kijun2'),
    kijun3: text('kijun3'),
    kijun4: text('kijun4'),
    kijun5: text('kijun5'),
    kijun6: text('kijun6'),
    gosaDigits: text('gosaDigits'),
    showKijun: hasShowKijun ? showKijunText === SHOW_KIJUN_ON : defaults.showKijun,
  };
}

/** 検索条件を条件にする(未指定は既定値で補い、検証する)。 */
export function parseCondition(
  params: SearchParamsInput,
  defaults: RawCondition,
): ConditionResult<TanniryoCondition> {
  return validateCondition(searchParamsToRaw(params, defaults));
}

/**
 * 入力欄の生の値 → 検索条件。検証は通さない(誤った入力でも URL にし、
 * サーバー側の検証で項目別の誤りを出すため)。showKijun は 1/0 で必ず出す。
 */
export function rawToSearchParams(raw: RawCondition): URLSearchParams {
  const params = new URLSearchParams();
  for (const key of CONDITION_FIELD_KEYS) {
    params.set(key, raw[key]);
  }
  params.set(SHOW_KIJUN_PARAM, raw.showKijun ? SHOW_KIJUN_ON : SHOW_KIJUN_OFF);
  return params;
}

/** 条件 → 検索条件。すべての項目を出力するので、往復しても同じ条件になる。 */
export function conditionToSearchParams(condition: TanniryoCondition): URLSearchParams {
  return rawToSearchParams(conditionToRaw(condition));
}
