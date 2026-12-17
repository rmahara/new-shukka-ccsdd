import { readFileSync } from 'node:fs';
import path from 'node:path';

/** 帳票に使う同梱フォント(BIZ UDGothic)。 */
export interface FontSet {
  readonly regular: Buffer;
  readonly bold: Buffer;
}

export interface FontLoaderOptions {
  /** フォントのあるフォルダ。省略時は `process.cwd()` 基準の `assets/fonts`(読み込みのたびでなく初回に解決する)。 */
  readonly fontDir?: string;
  /** ファイルの読み込み(テストで呼び出し回数を数えるための差し込み口)。 */
  readonly readFile?: (filePath: string) => Buffer;
}

export const REGULAR_FONT_FILE = 'BIZUDGothic-Regular.ttf';
export const BOLD_FONT_FILE = 'BIZUDGothic-Bold.ttf';

function readFontFile(readFile: (filePath: string) => Buffer, filePath: string): Buffer {
  try {
    return readFile(filePath);
  } catch (cause) {
    throw new Error(`帳票フォントを読み込めません: ${filePath}`, { cause });
  }
}

/**
 * フォントを 1 回だけ読み、以後はキャッシュを返す関数を作る。
 * 読み込みに失敗したときは(原因つきの)エラーを投げ、失敗はキャッシュしない。ログは出さない。
 */
export function createFontLoader(options: FontLoaderOptions = {}): () => FontSet {
  const readFile = options.readFile ?? ((filePath: string): Buffer => readFileSync(filePath));
  let cached: FontSet | null = null;
  return () => {
    if (cached !== null) return cached;
    const fontDir = options.fontDir ?? path.join(process.cwd(), 'assets', 'fonts');
    const loaded: FontSet = {
      regular: readFontFile(readFile, path.join(fontDir, REGULAR_FONT_FILE)),
      bold: readFontFile(readFile, path.join(fontDir, BOLD_FONT_FILE)),
    };
    cached = loaded;
    return loaded;
  };
}

/** assets/fonts/ の TTF を process.cwd() 基準で読み、プロセス内でキャッシュする。 */
export const loadFonts: () => FontSet = createFontLoader();
