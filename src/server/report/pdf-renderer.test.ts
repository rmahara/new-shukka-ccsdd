import { describe, expect, it } from 'vitest';
import type {
  DrawCommand,
  LineCommand,
  PageDrawing,
  RectCommand,
  TextCommand,
} from '@/domain/report/draw';
import { uToPt } from '@/domain/report/draw';
import { createFontLoader, loadFonts, type FontSet } from './font-files';
import { renderPdf } from './pdf-renderer';

// pdfjs-dist(legacy ビルド)を worker なしで開き、PDF の中身を検査する補助
type PdfjsModule = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
type PdfDocument = Awaited<ReturnType<PdfjsModule['getDocument']>['promise']>;

interface TextItemInfo {
  readonly str: string;
  readonly x: number;
  readonly baselineY: number;
  readonly width: number;
  readonly fontName: string;
}

async function openPdf(bytes: Buffer): Promise<{ pdfjs: PdfjsModule; doc: PdfDocument }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // isEvalSupported は型定義に無いが実行時の設定なので、変数を介して渡す
  const params = {
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  };
  const doc = await pdfjs.getDocument(params).promise;
  return { pdfjs, doc };
}

/** ページ上のテキストを、上端原点の y(ベースライン)つきで取り出す。fontName は pdfjs 内の識別子。 */
async function readTexts(doc: PdfDocument, pageNumber: number): Promise<readonly TextItemInfo[]> {
  const page = await doc.getPage(pageNumber);
  const height = page.view[3] ?? 0;
  const content = await page.getTextContent();
  const items: TextItemInfo[] = [];
  for (const item of content.items) {
    if (!('str' in item) || item.str === '') continue;
    items.push({
      str: item.str,
      x: item.transform[4] as number,
      baselineY: height - (item.transform[5] as number),
      width: item.width,
      fontName: item.fontName,
    });
  }
  return items;
}

function text(overrides: Partial<TextCommand> = {}): TextCommand {
  return {
    kind: 'text',
    text: 'テスト',
    x: 100,
    y: 200,
    width: 300,
    height: 40,
    align: 'left',
    fontSize: 10,
    bold: false,
    ...overrides,
  };
}

function line(overrides: Partial<LineCommand> = {}): LineCommand {
  return {
    kind: 'line',
    x1: 10,
    y1: 10,
    x2: 200,
    y2: 10,
    lineWidth: 1,
    dashed: false,
    ...overrides,
  };
}

function page(commands: readonly DrawCommand[], widthU = 827, heightU = 1169): PageDrawing {
  return { widthU, heightU, commands };
}

const INFO = { title: 'テスト帳票' };

describe('renderPdf: ページ', () => {
  it('%PDF で始まる Buffer を返し、ページ数が命令のページ数と一致する', async () => {
    const bytes = await renderPdf([page([]), page([]), page([], 827, 583)], INFO);
    const { doc } = await openPdf(bytes);

    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(doc.numPages).toBe(3);
  });

  it('A4 縦(827×1169u)と A5 横(827×583u)のページの大きさを pt に換算する', async () => {
    const bytes = await renderPdf([page([]), page([], 827, 583)], INFO);
    const { doc } = await openPdf(bytes);

    const a4 = (await doc.getPage(1)).view;
    const a5 = (await doc.getPage(2)).view;
    expect(a4[2]! - a4[0]!).toBeCloseTo(595.44, 2);
    expect(a4[3]! - a4[1]!).toBeCloseTo(841.68, 2);
    expect(a5[2]! - a5[0]!).toBeCloseTo(595.44, 2);
    expect(a5[3]! - a5[1]!).toBeCloseTo(419.76, 2);
  });

  it('ページが 0 件でも PDF にできない場合は例外を伝える(空の PDF を黙って返さない)', async () => {
    await expect(renderPdf([], INFO)).rejects.toThrow();
  });

  it('メタデータの Title を設定し、作成者などの個人情報を入れない', async () => {
    const { doc } = await openPdf(await renderPdf([page([])], INFO));
    const meta = (await doc.getMetadata()).info as Record<string, unknown>;

    expect(meta['Title']).toBe('テスト帳票');
    expect(meta['Author']).toBeUndefined();
  });
});

describe('renderPdf: テキスト', () => {
  it('全角・半角カナ・〔A〕〔B〕・m³・「不合格」を取り出せる', async () => {
    const strings = ['全角ひらがな漢字', 'ｱｲｳｴｵ ﾊﾝｶｸ', '〔A〕〔B〕', '0.5 m³', '不合格'];
    const commands = strings.map((value, index) => text({ text: value, y: 100 + index * 50 }));
    const { doc } = await openPdf(await renderPdf([page(commands)], INFO));

    const extracted = (await readTexts(doc, 1)).map((item) => item.str);

    for (const value of strings) {
      expect(extracted.join('\n')).toContain(value);
    }
  });

  it('左寄せ: 枠の左端が x になり、ベースラインが枠の縦中央に対応する', async () => {
    const command = text({ x: 100, y: 200, width: 300, height: 40, fontSize: 10 });
    const { doc } = await openPdf(await renderPdf([page([command])], INFO));

    const [item] = await readTexts(doc, 1);

    expect(item!.x).toBeCloseTo(uToPt(100), 1);
    // BIZ UDGothic は ascent 0.88 / descent 0.12(em)。行の高さ = 1.0 em = 10pt の
    // 行を枠の縦中央に置くと、ベースライン = 枠の上端 + (枠の高さ − 行の高さ) / 2 + ascent
    const expected = uToPt(200) + (uToPt(40) - 10) / 2 + 8.8;
    expect(Math.abs(item!.baselineY - expected)).toBeLessThan(0.3);
  });

  it('中央寄せ・右寄せ: 文字の幅を使って枠の中央・右端に揃う', async () => {
    const frame = { x: 100, y: 200, width: 300, height: 40, fontSize: 10 };
    const commands = [
      text({ ...frame, text: '中央寄せ', align: 'center' }),
      text({ ...frame, text: '右寄せ', align: 'right', y: 300 }),
    ];
    const { doc } = await openPdf(await renderPdf([page(commands)], INFO));

    const items = await readTexts(doc, 1);
    const centered = items.find((item) => item.str === '中央寄せ')!;
    const right = items.find((item) => item.str === '右寄せ')!;

    const frameLeft = uToPt(100);
    const frameWidth = uToPt(300);
    expect(centered.x + centered.width / 2).toBeCloseTo(frameLeft + frameWidth / 2, 0);
    expect(right.x + right.width).toBeCloseTo(frameLeft + frameWidth, 0);
  });

  it('全角と半角の幅が 2:1 になる', async () => {
    const commands = [
      text({ text: '全全全全', y: 100, fontSize: 12 }),
      text({ text: 'AAAA', y: 200, fontSize: 12 }),
      text({ text: 'ｱｱｱｱ', y: 300, fontSize: 12 }),
    ];
    const { doc } = await openPdf(await renderPdf([page(commands)], INFO));

    const items = await readTexts(doc, 1);
    const full = items.find((item) => item.str === '全全全全')!.width;
    const half = items.find((item) => item.str === 'AAAA')!.width;
    const kana = items.find((item) => item.str === 'ｱｱｱｱ')!.width;

    expect(full).toBeCloseTo(48, 1);
    expect(full / half).toBeCloseTo(2, 2);
    expect(full / kana).toBeCloseTo(2, 2);
  });

  it('枠からはみ出す長い文字列も折り返さず 1 行で描く(クリップしない)', async () => {
    const long = 'あ'.repeat(40);
    const command = text({ text: long, width: 50, height: 20, fontSize: 10 });
    const { doc } = await openPdf(await renderPdf([page([command])], INFO));

    const items = await readTexts(doc, 1);

    // pdfjs は長い文字列を複数の塊に分けて返すことがある。つなぐと元の文字列で、全部が同じベースライン
    expect(items.map((item) => item.str).join('')).toBe(long);
    expect(new Set(items.map((item) => item.baselineY.toFixed(2))).size).toBe(1);
    expect(items.reduce((sum, item) => sum + item.width, 0)).toBeCloseTo(400, 0);
    expect(items.reduce((sum, item) => sum + item.width, 0)).toBeGreaterThan(uToPt(50));
  });

  it('太字は Bold フォント、そうでなければ Regular フォントで描く', async () => {
    const commands = [
      text({ text: '通常', y: 100, bold: false }),
      text({ text: '不合格', y: 200, bold: true }),
    ];
    const bytes = await renderPdf([page(commands)], INFO);
    const { doc } = await openPdf(bytes);

    const items = await readTexts(doc, 1);

    // 2 つの文字列は別のフォントで描かれ、PDF には両方のフォントが埋め込まれる
    expect(items.find((item) => item.str === '通常')!.fontName).not.toBe(
      items.find((item) => item.str === '不合格')!.fontName,
    );
    expect(bytes.toString('latin1')).toMatch(/\+BIZUDGothic-Regular/);
    expect(bytes.toString('latin1')).toMatch(/\+BIZUDGothic-Bold/);
  });

  it('太字を使わなければ Bold フォントを埋め込まない', async () => {
    const bytes = await renderPdf([page([text({ bold: false })])], INFO);

    expect(bytes.toString('latin1')).not.toContain('BIZUDGothic-Bold');
  });

  it('標準フォント(Helvetica)を使わない', async () => {
    const commands = [text({ text: 'Abc 123' }), text({ text: '', y: 300 })];
    const bytes = await renderPdf([page(commands)], INFO);

    expect(bytes.toString('latin1')).not.toContain('Helvetica');
  });

  it('文字の大きさは fontSize(pt)に従う', async () => {
    const commands = [text({ text: '大', fontSize: 20 })];
    const { doc } = await openPdf(await renderPdf([page(commands)], INFO));

    const [item] = await readTexts(doc, 1);

    expect(item!.width).toBeCloseTo(20, 1);
  });

  it('空の文字列・極端な座標・0 幅の枠でも例外にならない', async () => {
    const commands = [
      text({ text: '' }),
      text({ text: '範囲外', x: -5000, y: 99999 }),
      text({ text: '幅 0', width: 0, height: 0 }),
      text({ text: '巨大', fontSize: 500 }),
    ];

    const bytes = await renderPdf([page(commands)], INFO);
    const { doc } = await openPdf(bytes);

    expect(doc.numPages).toBe(1);
  });
});

describe('renderPdf: 線と矩形', () => {
  async function operators(
    commands: readonly DrawCommand[],
  ): Promise<{ names: string[]; dashes: unknown[][] }> {
    const { pdfjs, doc } = await openPdf(await renderPdf([page(commands)], INFO));
    const list = await (await doc.getPage(1)).getOperatorList();
    const opNames = new Map(Object.entries(pdfjs.OPS).map(([name, code]) => [code, name]));
    // pdfjs 6 は path の描画(stroke / fill)を constructPath の最初の引数にまとめる
    const names = list.fnArray.flatMap((code, index) => {
      const name = opNames.get(code) ?? String(code);
      if (code !== pdfjs.OPS.constructPath) return [name];
      return [name, opNames.get((list.argsArray[index] as number[])[0] as number) ?? ''];
    });
    const dashes = list.fnArray.flatMap((code, index) =>
      code === pdfjs.OPS.setDash ? [list.argsArray[index] as unknown[]] : [],
    );
    return { names, dashes };
  }

  it('実線は線として描き、点線の模様を付けない(setDash は空)', async () => {
    const { names, dashes } = await operators([line()]);

    expect(names).toContain('stroke');
    for (const dash of dashes) expect((dash[0] as number[]).length).toBe(0);
  });

  it('点線は線幅の 2 倍の線と空き(pt)で描き、描いたあとに解除する', async () => {
    // 線幅 5u = 3.6pt → 線 7.2pt・空き 7.2pt
    const { dashes } = await operators([
      line({ lineWidth: 5, dashed: true }),
      line({ y1: 50, y2: 50 }),
    ]);

    const patterns = dashes.map((dash) => dash[0] as number[]);
    const dashed = patterns.find((pattern) => pattern.length > 0)!;
    expect(dashed[0]).toBeCloseTo(7.2, 2);
    expect(dashed[1]).toBeCloseTo(7.2, 2);
    // 後続の実線には模様が残らない
    expect(patterns[patterns.length - 1]).toEqual([]);
  });

  it('矩形は線だけで描き、塗りつぶさない', async () => {
    const rect: RectCommand = { kind: 'rect', x: 20, y: 20, width: 100, height: 50, lineWidth: 2 };
    const { names } = await operators([rect]);

    expect(names).toContain('stroke');
    expect(names.some((name) => name.toLowerCase().includes('fill'))).toBe(false);
  });
});

describe('renderPdf: サイズとエラー', () => {
  it('サブセット埋め込みなので PDF は数十 KB 程度に収まる', async () => {
    const commands = Array.from({ length: 30 }, (_, index) =>
      text({ text: `行${index} 全角ｶﾅ〔A〕m³ 不合格`, y: 50 + index * 20, bold: index % 2 === 0 }),
    );

    const bytes = await renderPdf([page(commands)], INFO);

    expect(bytes.length).toBeGreaterThan(1_000);
    expect(bytes.length).toBeLessThan(200_000);
  });

  it('フォントが読めないときは握りつぶさず reject にする', async () => {
    const loadMissing = createFontLoader({ fontDir: 'no-such-dir' });

    await expect(renderPdf([page([text()])], INFO, loadMissing)).rejects.toThrow(
      '帳票フォントを読み込めません',
    );
  });

  it('壊れたフォントのデータでも reject にして伝える', async () => {
    const broken: FontSet = { regular: Buffer.from('not a font'), bold: Buffer.from('nope') };

    await expect(renderPdf([page([text()])], INFO, () => broken)).rejects.toThrow();
  });

  it('描画中の例外も握りつぶさず reject にする', async () => {
    const invalid = { kind: 'bogus' } as unknown as DrawCommand;

    await expect(renderPdf([page([invalid])], INFO)).rejects.toThrow();
  });

  it('既定では同梱フォントのキャッシュを使う', async () => {
    const fonts = loadFonts();

    const bytes = await renderPdf([page([text()])], INFO);

    expect(fonts.regular.length).toBeGreaterThan(0);
    expect(bytes.length).toBeGreaterThan(0);
  });
});
