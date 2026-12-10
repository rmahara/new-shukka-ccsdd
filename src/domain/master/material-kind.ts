import type { MaterialKind } from '@/domain/settings/keys';

export type { MaterialKind };

/** ビン番号の上限(区分ごとのビン数上限の合計と一致する)。 */
export const MAX_BIN_NO = 13;

export interface MaterialKindInfo {
  readonly kind: MaterialKind;
  readonly name: string;
  readonly label: string;
  readonly maxBins: number;
}

/** 材料区分の一覧。1〜6 の順。label は画面表示用で、混和材と混和剤を区別する。 */
export const MATERIAL_KINDS: readonly MaterialKindInfo[] = [
  { kind: 1, name: 'セメント', label: 'セメント', maxBins: 1 },
  { kind: 2, name: '混和材', label: '混和材(粉体)', maxBins: 2 },
  { kind: 3, name: '水', label: '水', maxBins: 1 },
  { kind: 4, name: '細骨材', label: '細骨材', maxBins: 3 },
  { kind: 5, name: '粗骨材', label: '粗骨材', maxBins: 3 },
  { kind: 6, name: '混和剤', label: '混和剤(液体)', maxBins: 3 },
];

function infoOf(kind: MaterialKind): MaterialKindInfo {
  const info = MATERIAL_KINDS.find((k) => k.kind === kind);
  if (!info) {
    throw new RangeError(`材料区分は 1〜6 の整数で指定してください: ${String(kind)}`);
  }
  return info;
}

/** 材料区分の名称(エラー文言などで使う)。 */
export function materialName(kind: MaterialKind): string {
  return infoOf(kind).name;
}

/** 画面の表示ラベル。 */
export function materialLabel(kind: MaterialKind): string {
  return infoOf(kind).label;
}

/** 区分内に置けるビン数の上限。 */
export function maxBinsOf(kind: MaterialKind): number {
  return infoOf(kind).maxBins;
}

export function isMaterialKind(n: number): n is MaterialKind {
  return MATERIAL_KINDS.some((k) => k.kind === n);
}
