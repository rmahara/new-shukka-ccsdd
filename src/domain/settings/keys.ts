/** 設定(M_SETTEI 相当)のキー。会社名・工場名は読み出しのみで、編集画面は作らない(要件 6.6)。 */
export const SETTING_KEYS = {
  companyName: 'KAISHA_MEI',
  factoryName: 'KOJO_MEI',
  gosaDigits: 'GOSA_INJI_KETA',
} as const;

export type MaterialKind = 1 | 2 | 3 | 4 | 5 | 6;

const MATERIAL_KIND_MIN = 1;
const MATERIAL_KIND_MAX = 6;
const HANTEI_KIJUN_KEY_PREFIX = 'HANTEI_KIJUN_';

/** 材料区分ごとの合否判定基準のキー。1〜6 の整数以外は RangeError(要件 6.3)。 */
export function hanteiKijunKey(kind: number): string {
  if (!Number.isInteger(kind) || kind < MATERIAL_KIND_MIN || kind > MATERIAL_KIND_MAX) {
    throw new RangeError(`材料区分は 1〜6 の整数で指定してください: ${String(kind)}`);
  }
  return `${HANTEI_KIJUN_KEY_PREFIX}${kind}`;
}
