/**
 * 描画命令の型と、単位・文字幅・縮小の共通処理。
 * 長さは u(1/100 インチ)、文字の大きさは pt。PDF にするときだけ u を pt に直す。
 */

export type Align = 'left' | 'center' | 'right';

export interface TextCommand {
  readonly kind: 'text';
  readonly text: string;
  /** 文字を置く枠の左端(u) */
  readonly x: number;
  readonly y: number;
  /** 枠の幅(u)。揃えの基準 */
  readonly width: number;
  /** 枠の高さ(u)。縦は常に中央 */
  readonly height: number;
  readonly align: Align;
  /** pt。縮小済みの最終値 */
  readonly fontSize: number;
  readonly bold: boolean;
}

export interface LineCommand {
  readonly kind: 'line';
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** u */
  readonly lineWidth: number;
  readonly dashed: boolean;
}

export interface RectCommand {
  readonly kind: 'rect';
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** u */
  readonly lineWidth: number;
}

export type DrawCommand = TextCommand | LineCommand | RectCommand;

export interface PageDrawing {
  readonly widthU: number;
  readonly heightU: number;
  readonly commands: readonly DrawCommand[];
}

export interface FittedText {
  readonly fontSize: number;
  readonly textWidth: number;
}

/** 1u(1/100 インチ)= 0.72pt */
const PT_PER_U = 0.72;
const POINTS_PER_INCH = 72;
const U_PER_INCH = 100;

const HALF_WIDTH_RATIO = 0.5;
const FULL_WIDTH_RATIO = 1;

const ASCII_FIRST = 0x20;
const ASCII_LAST = 0x7e;
const HALF_KANA_FIRST = 0xff61;
const HALF_KANA_LAST = 0xff9f;

export function uToPt(u: number): number {
  return u * PT_PER_U;
}

function isHalfWidth(code: number): boolean {
  return (
    (code >= ASCII_FIRST && code <= ASCII_LAST) ||
    (code >= HALF_KANA_FIRST && code <= HALF_KANA_LAST)
  );
}

/** 全角は文字サイズ、半角(半角カナを含む)はその半分として見積もった幅(u)。 */
export function estimateWidth(text: string, fontSizePt: number): number {
  let em = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    em += isHalfWidth(code) ? HALF_WIDTH_RATIO : FULL_WIDTH_RATIO;
  }
  return ((em * fontSizePt) / POINTS_PER_INCH) * U_PER_INCH;
}

/**
 * 枠に収める 1 回だけの比例縮小。下限を下回らない(収まらなければはみ出す)。
 * 空文字・幅 0 以下の枠は縮めず、幅 0 を返す。
 */
export function fitText(
  text: string,
  fontSizePt: number,
  widthU: number,
  minSizePt: number,
): FittedText {
  if (text === '' || widthU <= 0) {
    return { fontSize: fontSizePt, textWidth: 0 };
  }
  const textWidth = estimateWidth(text, fontSizePt);
  if (textWidth <= widthU) {
    return { fontSize: fontSizePt, textWidth };
  }
  const fontSize = Math.max(minSizePt, (fontSizePt * widthU) / textWidth);
  return { fontSize, textWidth: estimateWidth(text, fontSize) };
}
