import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// 同梱フォント(assets/fonts)が README.md の記載どおりであることを確認する。
const FONT_DIR = path.join(process.cwd(), 'assets', 'fonts');
const TTF_FILES = ['BIZUDGothic-Regular.ttf', 'BIZUDGothic-Bold.ttf'] as const;

type FontRecord = { readonly size: number; readonly sha256: string };

// README の表の行 `| <ファイル名> | <サイズ> | <SHA-256> |` を読む。サイズはカンマ区切りも許す
function readFontRecord(fileName: string): FontRecord {
  const readme = readFileSync(path.join(FONT_DIR, 'README.md'), 'utf8');
  const row = readme
    .split('\n')
    .map((line) => line.split('|').map((cell) => cell.trim()))
    .find((cells) => cells[1] === fileName);
  if (!row) throw new Error(`README.md に ${fileName} の行がありません`);
  return { size: Number(row[2]?.replaceAll(',', '')), sha256: row[3] ?? '' };
}

describe('同梱フォント', () => {
  it.each(TTF_FILES)('%s が存在し、サイズが README の記載と一致する', (fileName) => {
    const filePath = path.join(FONT_DIR, fileName);

    expect(existsSync(filePath)).toBe(true);
    expect(statSync(filePath).size).toBe(readFontRecord(fileName).size);
  });

  it.each(TTF_FILES)('%s の SHA-256 が README の記載と一致する', (fileName) => {
    const actual = createHash('sha256')
      .update(readFileSync(path.join(FONT_DIR, fileName)))
      .digest('hex');

    expect(actual).toBe(readFontRecord(fileName).sha256);
  });

  it('OFL.txt が存在し、ライセンス全文を含む', () => {
    const filePath = path.join(FONT_DIR, 'OFL.txt');

    expect(existsSync(filePath)).toBe(true);
    const text = readFileSync(filePath, 'utf8');
    expect(text).toContain('SIL OPEN FONT LICENSE');
    // 再配布の条件は著作権表示の同梱。表示そのものが消えていないことも確認する
    expect(text).toContain('Copyright');
    expect(text).toContain('BIZ UDGothic Project Authors');
  });
});
