import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BOLD_FONT_FILE, createFontLoader, loadFonts, REGULAR_FONT_FILE } from './font-files';

const DIR = path.join('x', 'fonts');

function fakeReader(): ReturnType<typeof vi.fn<(filePath: string) => Buffer>> {
  return vi.fn((filePath: string) => Buffer.from(filePath));
}

describe('createFontLoader', () => {
  it('Regular と Bold をそれぞれのファイルから読む', () => {
    const readFile = fakeReader();
    const fonts = createFontLoader({ fontDir: DIR, readFile })();

    expect(fonts.regular.toString()).toBe(path.join(DIR, REGULAR_FONT_FILE));
    expect(fonts.bold.toString()).toBe(path.join(DIR, BOLD_FONT_FILE));
  });

  it('2 回目以降はファイルを読まず、同じ内容を返す', () => {
    const readFile = fakeReader();
    const load = createFontLoader({ fontDir: DIR, readFile });

    const first = load();
    const second = load();

    expect(readFile).toHaveBeenCalledTimes(2);
    expect(second).toBe(first);
  });

  it('ファイルが無いときは、パスと原因つきのエラーにする', () => {
    const load = createFontLoader({ fontDir: path.join('no', 'such', 'dir') });

    let thrown: unknown;
    try {
      load();
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    const error = thrown as Error;
    expect(error.message).toContain('帳票フォントを読み込めません');
    expect(error.message).toContain(REGULAR_FONT_FILE);
    expect((error.cause as NodeJS.ErrnoException).code).toBe('ENOENT');
  });

  it('失敗はキャッシュせず、次の呼び出しで読み直す', () => {
    const readFile = vi
      .fn<(filePath: string) => Buffer>()
      .mockImplementationOnce(() => {
        throw new Error('一時的な失敗');
      })
      .mockImplementation((filePath: string) => Buffer.from(filePath));
    const load = createFontLoader({ fontDir: DIR, readFile });

    expect(() => load()).toThrow('帳票フォントを読み込めません');
    expect(load().regular.length).toBeGreaterThan(0);
  });

  it('Bold だけ読めないときも、Bold のパスを示す', () => {
    const readFile = vi.fn((filePath: string) => {
      if (filePath.endsWith(BOLD_FONT_FILE)) throw new Error('壊れている');
      return Buffer.from('ok');
    });

    expect(() => createFontLoader({ fontDir: DIR, readFile })()).toThrow(BOLD_FONT_FILE);
  });
});

describe('loadFonts(同梱フォント)', () => {
  it('cwd 基準の assets/fonts の実ファイルを読み、同じ参照を返す', () => {
    const fonts = loadFonts();

    expect(fonts.regular.equals(readFileSync('assets/fonts/BIZUDGothic-Regular.ttf'))).toBe(true);
    expect(fonts.bold.equals(readFileSync('assets/fonts/BIZUDGothic-Bold.ttf'))).toBe(true);
    expect(loadFonts()).toBe(fonts);
  });
});
