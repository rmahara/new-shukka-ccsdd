import { describe, expect, it } from 'vitest';
import {
  contentDisposition,
  nonyushoFileName,
  sanitizeFileNamePart,
  tanniryoFileName,
  withPdfExtension,
} from './file-names';

describe('sanitizeFileNamePart', () => {
  it('ファイル名に使えない文字をすべて _ に置き換える', () => {
    expect(sanitizeFileNamePart('a\\b/c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
  });

  it('制御文字(U+0000〜U+001F、U+007F)を _ に置き換える', () => {
    expect(sanitizeFileNamePart('a\u0000b\u001fc\u007fd\ne\r\tf')).toBe('a_b_c_d_e__f');
  });

  it('日本語や通常の文字はそのまま残す', () => {
    expect(sanitizeFileNamePart('納入書 2026-12-01.x')).toBe('納入書 2026-12-01.x');
  });

  it('パス区切りが残らない(../ など)', () => {
    expect(sanitizeFileNamePart('../x')).toBe('.._x');
    expect(sanitizeFileNamePart('..\\..\\x')).toBe('.._.._x');
  });

  it('先頭が . の名前は(区切りが無いので)そのまま返す', () => {
    expect(sanitizeFileNamePart('.hidden')).toBe('.hidden');
  });
});

describe('tanniryoFileName', () => {
  it('開始日と終了日が異なる例', () => {
    expect(tanniryoFileName('2026-12-01', '2026-12-15')).toBe(
      '単位量計量印字記録_2026-12-01_2026-12-15.pdf',
    );
  });

  it('開始日と終了日が同じでも同じ形にする', () => {
    expect(tanniryoFileName('2026-12-01', '2026-12-01')).toBe(
      '単位量計量印字記録_2026-12-01_2026-12-01.pdf',
    );
  });

  it('入力にパス区切りや : が入っても結果に残らない', () => {
    const name = tanniryoFileName('../x', 'a:b');
    expect(name).toBe('単位量計量印字記録_.._x_a_b.pdf');
    expect(name).not.toMatch(/[\\/:]/);
  });
});

describe('nonyushoFileName', () => {
  it('現行の例のとおりにする', () => {
    expect(nonyushoFileName('2026-12-01', '001-01', 2)).toBe('納入書_2026-12-01_001-01_2.pdf');
  });

  it('入力にパス区切りや : が入っても結果に残らない', () => {
    const name = nonyushoFileName('a:b', '../x', 3);
    expect(name).toBe('納入書_a_b_.._x_3.pdf');
    expect(name).not.toMatch(/[\\/:]/);
  });

  it('出荷No に引用符や制御文字が入っても置き換わる', () => {
    expect(nonyushoFileName('2026-12-01', '"a"\n', 1)).toBe('納入書_2026-12-01__a___1.pdf');
  });
});

describe('withPdfExtension', () => {
  it('拡張子が無ければ .pdf を付ける', () => {
    expect(withPdfExtension('report')).toBe('report.pdf');
  });

  it('すでに .pdf で終わるなら重ねない', () => {
    expect(withPdfExtension('report.pdf')).toBe('report.pdf');
  });

  it('.PDF(大文字)も .pdf として扱い重ねない', () => {
    expect(withPdfExtension('report.PDF')).toBe('report.PDF');
  });

  it('ほかの拡張子はその後ろに .pdf を足す', () => {
    expect(withPdfExtension('x.bat')).toBe('x.bat.pdf');
  });

  it('途中に .pdf を含むだけの名前には足す', () => {
    expect(withPdfExtension('a.pdf.exe')).toBe('a.pdf.exe.pdf');
  });
});

describe('contentDisposition', () => {
  it('inline の形: ASCII 代替名と filename* を併記する', () => {
    expect(contentDisposition('report.pdf', 'inline')).toBe(
      `inline; filename="report.pdf"; filename*=UTF-8''report.pdf`,
    );
  });

  it('attachment も同じ形にする', () => {
    expect(contentDisposition('report.pdf', 'attachment')).toBe(
      `attachment; filename="report.pdf"; filename*=UTF-8''report.pdf`,
    );
  });

  it('日本語名は UTF-8 のパーセントエンコードにし、ASCII 代替は _ にする', () => {
    expect(contentDisposition('納入書_2026-12-01_001-01_2.pdf', 'inline')).toBe(
      `inline; filename="____2026-12-01_001-01_2.pdf"; ` +
        `filename*=UTF-8''%E7%B4%8D%E5%85%A5%E6%9B%B8_2026-12-01_001-01_2.pdf`,
    );
  });

  it('ASCII 代替名に " ・ \\ ・制御文字・非 ASCII が残らない', () => {
    const header = contentDisposition('a"b\\c\u0001d\u007fe納', 'attachment');
    const match = /filename="([^;]*)";/.exec(header);
    expect(match?.[1]).toBe('a_b_c_d_e_');
  });

  it('サロゲートペアの文字は 1 文字ぶんの _ に置き換え、エンコードは 4 バイトにする', () => {
    expect(contentDisposition('\u{20BB7}.pdf', 'inline')).toBe(
      `inline; filename="_.pdf"; filename*=UTF-8''%F0%A0%AE%B7.pdf`,
    );
  });

  it("filename* は RFC 5987 の属性文字以外(' ( ) * 空白 など)をエンコードする", () => {
    expect(contentDisposition("a b'(c)*.pdf", 'inline')).toContain(
      `filename*=UTF-8''a%20b%27%28c%29%2A.pdf`,
    );
  });

  it('ヘッダとして安全(改行を含まない)で、入力に改行があっても注入できない', () => {
    const header = contentDisposition('a\r\nSet-Cookie: x=1.pdf', 'inline');
    expect(header).not.toMatch(/[\r\n]/);
    expect(header).toBe(
      `inline; filename="a__Set-Cookie_ x=1.pdf"; filename*=UTF-8''a%0D%0ASet-Cookie%3A%20x%3D1.pdf`,
    );
  });

  it('拡張子の付与はしない(.pdf で終わらなくても変換しない)', () => {
    expect(contentDisposition('x.bat', 'inline')).toBe(
      `inline; filename="x.bat"; filename*=UTF-8''x.bat`,
    );
  });

  it('対になっていないサロゲートがあっても例外にしない', () => {
    expect(() => contentDisposition('a\uD800b.pdf', 'inline')).not.toThrow();
  });
});
