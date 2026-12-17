import { describe, expect, it } from 'vitest';
import type { DrawCommand, LineCommand, RectCommand, TextCommand } from '@/domain/report/draw';
import { layoutNonyusho } from '@/domain/report/nonyusho-layout';
import type { NonyushoData } from '@/domain/report/nonyusho-types';

// 現行 NonyushoLayout.Keisan の座標を手計算した期待値で固定する(実装関数で期待値を作らない)。
// 内側 (35,30)〜(792,553) 幅 757。タイトル (35,30,757,36) → 下端 66。
// 右上枠 y = 66 + 4 = 70、x = 792 − (90 + 170) = 532、高さ 22 × 2 = 44 → 下端 114。
// 表の上端 = 114 + 8 = 122。行: 製造 122(28)、納入場所 150(28)、運搬 178(28)、容積 206(28)、
// 呼び方 234(22 + 28 = 50)、配合表 284(50)、比 334(28)、備考 362(40) → 下端 402。
// 認印 y = 402 + 10 = 412(見出し 18、枠 50)。

const MIX_HEADINGS = [
  'セメント',
  '混和材①',
  '混和材②',
  '水',
  '細骨材①',
  '細骨材②',
  '細骨材③',
  '粗骨材①',
  '粗骨材②',
  '粗骨材③',
  '混和剤①',
  '混和剤②',
  '混和剤③',
];

const SAMPLE: NonyushoData = {
  no: '001-02-02',
  deliveryDate: '2026年12月1日',
  addressee: '架空開発株式会社 殿',
  makerName: '架空生コンクリート株式会社　架空工場',
  place: '架空中央倉庫新築工事',
  vehicleNo: '702',
  departureTime: '09:30',
  arrivalTime: '',
  volume: '3.50 m³',
  cumulative: '7.50',
  nominal: { symbol: '普通', strength: '24', slump: '18', maxAggregate: '20', cementSymbol: 'N' },
  mixColumns: MIX_HEADINGS.map((heading, i) => ({
    heading,
    value: i === 0 ? '320' : i === 3 ? '165' : '',
  })),
  waterCementRatio: '51.6',
  waterBinderRatio: '',
  fineAggregateRatio: '47.5',
  sludgeRatio: '',
  remarks: ['配合の種別: 標準配合', '冬期配合'],
};

const page = (patch: Partial<NonyushoData> = {}) =>
  layoutNonyusho({ data: { ...SAMPLE, ...patch } });

const rects = (commands: readonly DrawCommand[]): RectCommand[] =>
  commands.filter((c): c is RectCommand => c.kind === 'rect');
const texts = (commands: readonly DrawCommand[]): TextCommand[] =>
  commands.filter((c): c is TextCommand => c.kind === 'text');
const lines = (commands: readonly DrawCommand[]): LineCommand[] =>
  commands.filter((c): c is LineCommand => c.kind === 'line');

const textAt = (commands: readonly DrawCommand[], text: string): TextCommand => {
  const found = texts(commands).filter((t) => t.text === text);
  expect(found).toHaveLength(1);
  return found[0] as TextCommand;
};
const rectAt = (commands: readonly DrawCommand[], x: number, y: number): RectCommand => {
  const found = rects(commands).filter((r) => Math.abs(r.x - x) < 1e-9 && Math.abs(r.y - y) < 1e-9);
  expect(found.length).toBeGreaterThan(0);
  return found[0] as RectCommand;
};

describe('layoutNonyusho: 用紙・外枠・線幅 (8.1, 8.2, 8.8, 8.10)', () => {
  it('A5 横 827×583 の 1 ページ', () => {
    const drawing = page();
    expect(drawing.widthU).toBe(827);
    expect(drawing.heightU).toBe(583);
  });

  it('表の外枠は (35,122,757,280) の太線 1.6', () => {
    const outer = rects(page().commands).filter((r) => r.lineWidth === 1.6);
    expect(outer).toContainEqual({
      kind: 'rect',
      x: 35,
      y: 122,
      width: 757,
      height: 280,
      lineWidth: 1.6,
    });
  });

  it('右上枠は (532,70,260,44) の太線 1.6。太線はこの 2 つだけ', () => {
    const thick = rects(page().commands).filter((r) => r.lineWidth === 1.6);
    expect(thick).toHaveLength(2);
    expect(thick).toContainEqual({
      kind: 'rect',
      x: 532,
      y: 70,
      width: 260,
      height: 44,
      lineWidth: 1.6,
    });
  });

  it('そのほかの枠は線幅 0.7 で 71 個(枠のあるセルの数)', () => {
    // 右上 4 + 製造 2 + 納入場所 2 + 運搬 7 + 容積 4 + 呼び方 1+5×2 + 配合表 1+13×2
    // + 比 4×2 + 備考 2 + 認印 2×2 = 4+2+2+7+4+11+27+8+2+4 = 71
    const thin = rects(page().commands).filter((r) => r.lineWidth === 0.7);
    expect(thin).toHaveLength(71);
    expect(rects(page().commands)).toHaveLength(73);
  });

  it('宛先の下線は y=114、x 35〜512(右上枠の左 532 − 20)、線幅 0.7 の実線', () => {
    expect(lines(page().commands)).toEqual([
      { kind: 'line', x1: 35, y1: 114, x2: 512, y2: 114, lineWidth: 0.7, dashed: false },
    ]);
  });

  it('すべての命令が用紙 (0,0)〜(827,583) の内側にある', () => {
    for (const c of page().commands) {
      if (c.kind === 'line') {
        for (const [px, py] of [
          [c.x1, c.y1],
          [c.x2, c.y2],
        ] as const) {
          expect(px).toBeGreaterThanOrEqual(0);
          expect(px).toBeLessThanOrEqual(827);
          expect(py).toBeGreaterThanOrEqual(0);
          expect(py).toBeLessThanOrEqual(583);
        }
      } else {
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.x + c.width).toBeLessThanOrEqual(827 + 1e-9);
        expect(c.y + c.height).toBeLessThanOrEqual(583);
      }
    }
  });
});

describe('layoutNonyusho: タイトル・宛先・右上 (8.2, 8.3, 8.4)', () => {
  it('タイトルは 14pt で (35,30,757,36) の中央(余白 3 を引いた x=38、幅 751)', () => {
    const title = textAt(page().commands, 'レディーミクストコンクリート納入書');
    expect(title).toMatchObject({
      x: 38,
      y: 30,
      width: 751,
      height: 36,
      align: 'center',
      fontSize: 14,
    });
  });

  it('宛先は 12pt 左寄せ、(35,70) から幅 477(512 − 35)、高さ 44。余白 3 で x=38、幅 471', () => {
    const t = textAt(page().commands, '架空開発株式会社 殿');
    expect(t).toMatchObject({ x: 38, y: 70, width: 471, height: 44, align: 'left', fontSize: 12 });
  });

  it('右上の 2 行: 項目名 90・値 170、各 22。値は左寄せ', () => {
    const c = page().commands;
    expect(rectAt(c, 532, 70)).toMatchObject({ width: 90, height: 22 });
    expect(rectAt(c, 622, 70)).toMatchObject({ width: 170, height: 22 });
    expect(rectAt(c, 532, 92)).toMatchObject({ width: 90, height: 22 });
    expect(rectAt(c, 622, 92)).toMatchObject({ width: 170, height: 22 });
    expect(textAt(c, '001-02-02')).toMatchObject({ x: 625, y: 70, width: 164, align: 'left' });
    expect(textAt(c, '2026年12月1日')).toMatchObject({ x: 625, y: 92, width: 164, fontSize: 9 });
    expect(textAt(c, '納入年月日')).toMatchObject({ x: 535, y: 92, width: 84, fontSize: 8 });
  });
});

describe('layoutNonyusho: 表の行の y・高さ・x・幅・寄せ (8.5)', () => {
  const c = page().commands;

  it('製造会社名・工場名と納入場所(項目名 120、値は右端まで左寄せ)', () => {
    expect(rectAt(c, 35, 122)).toMatchObject({ width: 120, height: 28 });
    expect(rectAt(c, 155, 122)).toMatchObject({ width: 637, height: 28 });
    expect(textAt(c, '製造会社名・工場名')).toMatchObject({ y: 122, align: 'left' });
    expect(textAt(c, '架空生コンクリート株式会社　架空工場')).toMatchObject({
      x: 158,
      y: 122,
      width: 631,
      align: 'left',
      fontSize: 9,
    });
    expect(rectAt(c, 35, 150)).toMatchObject({ width: 120, height: 28 });
    expect(textAt(c, '架空中央倉庫新築工事')).toMatchObject({ x: 158, y: 150, align: 'left' });
  });

  it('運搬車番号・納入時刻: x は 35, 155, 305, 395, 425, 515, 545(着の値は右端 792 まで)', () => {
    // 35 + 120 = 155、+150 = 305、+90 = 395、+30 = 425、+90 = 515、+30 = 545、残り 792 − 545 = 247
    expect(rectAt(c, 35, 178)).toMatchObject({ width: 120, height: 28 });
    expect(rectAt(c, 155, 178)).toMatchObject({ width: 150 });
    expect(rectAt(c, 305, 178)).toMatchObject({ width: 90 });
    expect(rectAt(c, 395, 178)).toMatchObject({ width: 30 });
    expect(rectAt(c, 425, 178)).toMatchObject({ width: 90 });
    expect(rectAt(c, 515, 178)).toMatchObject({ width: 30 });
    expect(rectAt(c, 545, 178)).toMatchObject({ width: 247 });
    expect(textAt(c, '702')).toMatchObject({ x: 158, width: 144, align: 'left' });
    expect(textAt(c, '発')).toMatchObject({ x: 398, width: 24, align: 'center' });
    expect(textAt(c, '着')).toMatchObject({ x: 518, align: 'center' });
    expect(textAt(c, '09:30')).toMatchObject({ x: 428, width: 84, align: 'center' });
  });

  it('納入容積・累計: 値 150 は左寄せ、累計の項目名 90、値は右端まで左寄せ', () => {
    expect(rectAt(c, 35, 206)).toMatchObject({ width: 120, height: 28 });
    expect(rectAt(c, 155, 206)).toMatchObject({ width: 150 });
    expect(rectAt(c, 305, 206)).toMatchObject({ width: 90 });
    // 395 から右端 792 まで 397
    expect(rectAt(c, 395, 206)).toMatchObject({ width: 397 });
    expect(textAt(c, '3.50 m³')).toMatchObject({ x: 158, y: 206, align: 'left' });
    expect(textAt(c, '7.50 m³')).toMatchObject({ x: 398, y: 206, width: 391, align: 'left' });
  });

  it('呼び方: 見出し 22 + 値 28 を 1 つの項目名(高さ 50)が貫く', () => {
    expect(rectAt(c, 35, 234)).toMatchObject({ width: 120, height: 50 });
    expect(textAt(c, '呼び方')).toMatchObject({ y: 234, height: 50 });
    expect(rectAt(c, 155, 234)).toMatchObject({ height: 22 });
    expect(rectAt(c, 155, 256)).toMatchObject({ height: 28 });
  });

  it('配合表: 項目名「配合表(kg/m³)」が高さ 50 を貫く。見出し 7pt 中央、値 9pt', () => {
    expect(rectAt(c, 35, 284)).toMatchObject({ width: 120, height: 50 });
    expect(textAt(c, '配合表(kg/m³)')).toMatchObject({ fontSize: 8, align: 'left' });
    expect(textAt(c, 'セメント')).toMatchObject({
      y: 284,
      height: 22,
      align: 'center',
      fontSize: 7,
    });
    expect(textAt(c, '320')).toMatchObject({ y: 306, height: 28, align: 'right', fontSize: 9 });
  });

  it('比の 4 組と備考: y=334(28)・362(40)', () => {
    expect(rectAt(c, 35, 334)).toMatchObject({ width: 120, height: 28 });
    expect(rectAt(c, 35, 362)).toMatchObject({ width: 120, height: 40 });
    expect(rectAt(c, 155, 362)).toMatchObject({ width: 637, height: 40 });
  });
});

describe('layoutNonyusho: 呼び方 5 列 (8.6)', () => {
  const c = page().commands;
  // 幅 637 = 792 − 155。比 150:100:100:137:150(合計 637)なので幅は 150, 100, 100, 137, 150。
  // x = 155, 305, 405, 505, 642(最後の列は右端 792 まで)
  const columns = [
    { x: 155, width: 150, heading: 'コンクリートの種類による記号', value: '普通' },
    { x: 305, width: 100, heading: '呼び強度', value: '24' },
    { x: 405, width: 100, heading: 'スランプ(cm)', value: '18' },
    { x: 505, width: 137, heading: '粗骨材の最大寸法(mm)', value: '20' },
    { x: 642, width: 150, heading: 'セメントの種類による記号', value: 'N' },
  ];

  it.each(columns)('列 x=$x の枠の幅は $width', ({ x, width }) => {
    expect(rectAt(c, x, 234).width).toBeCloseTo(width, 9);
    expect(rectAt(c, x, 256).width).toBeCloseTo(width, 9);
  });

  it.each(columns)('見出し「$heading」は 7pt 中央、値「$value」は 9pt 中央', (col) => {
    expect(textAt(c, col.heading)).toMatchObject({ y: 234, height: 22, align: 'center' });
    expect(textAt(c, col.value)).toMatchObject({ y: 256, height: 28, align: 'center' });
    expect(textAt(c, col.value).fontSize).toBe(9);
  });

  it('最後の列の右端は表の右端 792 に一致する', () => {
    const last = rectAt(c, 642, 234);
    expect(last.x + last.width).toBeCloseTo(792, 9);
  });
});

describe('layoutNonyusho: 配合表 13 列 (8.5)', () => {
  const c = page().commands;
  // (757 − 120) / 13 = 637 / 13 = 49。x_i = 155 + 49 i(i = 0〜12)、最後の列(x=743)は右端 792 まで(幅 49)
  it('13 列の x と幅は 155 + 49i、幅 49', () => {
    for (let i = 0; i < 13; i += 1) {
      const heading = rectAt(c, 155 + 49 * i, 284);
      expect(heading.width).toBeCloseTo(49, 9);
      expect(heading.height).toBe(22);
      expect(rectAt(c, 155 + 49 * i, 306)).toMatchObject({ height: 28 });
    }
    const last = rectAt(c, 743, 284);
    expect(last.x + last.width).toBeCloseTo(792, 9);
  });

  it('列数が 13 でなくても等分し、最後の列は右端まで', () => {
    // 3 列: 637 / 3 = 212.333…、x = 155, 367.333…, 579.666…、最後の右端は 792
    const three = page({
      mixColumns: [
        { heading: 'a', value: '1' },
        { heading: 'b', value: '2' },
        { heading: 'c', value: '3' },
      ],
    }).commands;
    const lastRect = rects(three).find((r) => r.y === 284 && r.x > 570 && r.height === 22);
    expect(lastRect).toBeDefined();
    expect((lastRect?.x ?? 0) + (lastRect?.width ?? 0)).toBeCloseTo(792, 9);
    expect(lastRect?.x).toBeCloseTo(155 + (637 / 3) * 2, 9);
  });

  it('列が 0 件でも落ちず、項目名だけが描かれる', () => {
    const none = page({ mixColumns: [] }).commands;
    expect(textAt(none, '配合表(kg/m³)')).toBeDefined();
  });
});

describe('layoutNonyusho: 比の 4 組 (8.7)', () => {
  const c = page().commands;
  // 幅 757 / 4 = 189.25。組の左端 = 35, 224.25, 413.5, 602.75。項目名 120、値は残り
  // 値の左端 = 155, 344.25, 533.5, 722.75。値の幅 = 69.25(最後は右端 792 まで: 792 − 722.75 = 69.25)
  const groups = [
    { left: 35, label: '水セメント比(%)', value: '51.6' },
    { left: 224.25, label: '水結合材比(%)', value: '' },
    { left: 413.5, label: '細骨材率(%)', value: '47.5' },
    { left: 602.75, label: 'スラッジ固形分率(%)', value: '' },
  ];

  it.each(groups)('組 x=$left の項目名枠 120、値枠 69.25', ({ left }) => {
    expect(rectAt(c, left, 334).width).toBeCloseTo(120, 9);
    const valueRect = rectAt(c, left + 120, 334);
    expect(valueRect.width).toBeCloseTo(69.25, 9);
    expect(valueRect.height).toBe(28);
  });

  it('項目名は左寄せ 8pt、値は右寄せ 9pt。空の値は文字を描かない', () => {
    expect(textAt(c, '水セメント比(%)')).toMatchObject({ align: 'left', fontSize: 8 });
    expect(textAt(c, '51.6')).toMatchObject({ align: 'right', fontSize: 9, y: 334 });
    expect(textAt(c, '47.5')).toMatchObject({ align: 'right', x: 536.5 });
    expect(texts(c).some((t) => t.text === '')).toBe(false);
  });

  it('最後の組の右端は 792', () => {
    const r = rectAt(c, 722.75, 334);
    expect(r.x + r.width).toBeCloseTo(792, 9);
  });
});

describe('layoutNonyusho: 備考と認印 (8.5)', () => {
  const c = page().commands;

  it('備考の 2 行は 40 を等分(各 20)した左寄せの枠なし文字', () => {
    expect(textAt(c, '配合の種別: 標準配合')).toMatchObject({
      x: 158,
      y: 362,
      width: 631,
      height: 20,
      align: 'left',
      fontSize: 9,
    });
    expect(textAt(c, '冬期配合')).toMatchObject({ x: 158, y: 382, height: 20 });
  });

  it('認印: x = 792 − 220 = 572 と 792 − 110 = 682、y = 412、見出し 18・枠 50', () => {
    expect(rectAt(c, 572, 412)).toMatchObject({ width: 110, height: 18, lineWidth: 0.7 });
    expect(rectAt(c, 572, 430)).toMatchObject({ width: 110, height: 50 });
    expect(rectAt(c, 682, 412)).toMatchObject({ width: 110, height: 18 });
    expect(rectAt(c, 682, 430)).toMatchObject({ width: 110, height: 50 });
    expect(textAt(c, '荷受職員認印')).toMatchObject({
      x: 575,
      y: 412,
      align: 'center',
      fontSize: 8,
    });
    expect(textAt(c, '出荷係')).toMatchObject({ x: 685, y: 412, align: 'center' });
  });
});

describe('layoutNonyusho: 値の縮小・空の値・m³ (8.9)', () => {
  it('長い値は枠に収まるよう縮む。70 全角 × 12.5 = 875 → 9 × 631 / 875 = 6.4903', () => {
    // 9pt の全角 1 字は 9 / 72 × 100 = 12.5u。枠 637 − 6 = 631
    const place = '工'.repeat(70);
    const t = textAt(page({ place }).commands, place);
    expect(t.fontSize).toBeCloseTo((9 * 631) / 875, 9);
  });

  it('縮小は下限 5pt で止まる(100 字は 5pt のまま、はみ出す)', () => {
    const place = '工'.repeat(100);
    expect(textAt(page({ place }).commands, place).fontSize).toBe(5);
  });

  it('収まる値は縮まない', () => {
    expect(textAt(page().commands, '702').fontSize).toBe(9);
  });

  it('空の値は文字を描かず、枠は描く', () => {
    const c = page({ place: '' }).commands;
    expect(texts(c).filter((t) => t.y === 150 && t.x === 158)).toHaveLength(0);
    expect(rectAt(c, 155, 150)).toMatchObject({ width: 637, height: 28 });
  });

  it('累計は空でなければ " m³" を付ける。空なら文字を描かない', () => {
    expect(textAt(page({ cumulative: '9.50' }).commands, '9.50 m³').y).toBe(206);
    const empty = texts(page({ cumulative: '' }).commands).filter(
      (t) => t.x === 398 && t.y === 206,
    );
    expect(empty).toHaveLength(0);
  });

  it('納入容積はデータの時点で " m³" 付きなので二重に付けない', () => {
    const t = texts(page().commands).filter((x) => x.text.startsWith('3.50'));
    expect(t.map((x) => x.text)).toEqual(['3.50 m³']);
  });

  it('納入容積が空なら何も描かない', () => {
    const c = texts(page({ volume: '' }).commands).filter((t) => t.x === 158 && t.y === 206);
    expect(c).toHaveLength(0);
  });
});

describe('layoutNonyusho: 現行と同じ座標になる具体例 (9.2)', () => {
  it('サンプルの伝票の主な文字が現行の座標・寄せ・大きさで並ぶ', () => {
    const c = page().commands;
    // 値の枠 (155,122,637,28) → 余白 3 で x=158、幅 631
    // 呼び方の値「24」は列 (305,256,100,28) → x=308、幅 94、中央
    expect(textAt(c, '24')).toEqual({
      kind: 'text',
      text: '24',
      x: 308,
      y: 256,
      width: 94,
      height: 28,
      align: 'center',
      fontSize: 9,
      bold: false,
    });
    // 配合表の「水」の値 165 は列 3: x = 155 + 49 × 3 = 302 → 文字 x=305、幅 43、y=306、右寄せ
    expect(textAt(c, '165')).toEqual({
      kind: 'text',
      text: '165',
      x: 305,
      y: 306,
      width: 43,
      height: 28,
      align: 'right',
      fontSize: 9,
      bold: false,
    });
    // 運搬車番号の項目名 (35,178,120,28) → x=38、幅 114、8pt 左寄せ
    expect(textAt(c, '運搬車番号')).toEqual({
      kind: 'text',
      text: '運搬車番号',
      x: 38,
      y: 178,
      width: 114,
      height: 28,
      align: 'left',
      fontSize: 8,
      bold: false,
    });
  });

  it('入力を変更しない', () => {
    const frozen = Object.freeze({ ...SAMPLE });
    expect(() => layoutNonyusho({ data: frozen })).not.toThrow();
  });
});

describe('layoutNonyusho: 固定の項目名・見出しの文言(現行 NonyushoLayout.cs のとおり)', () => {
  const c = page().commands;

  it.each([
    ['No.', 535, 70, 84, 'left', 8],
    ['納入年月日', 535, 92, 84, 'left', 8],
    ['製造会社名・工場名', 38, 122, 114, 'left', 8],
    ['納入場所', 38, 150, 114, 'left', 8],
    ['運搬車番号', 38, 178, 114, 'left', 8],
    ['納入時刻', 308, 178, 84, 'left', 8],
    ['発', 398, 178, 24, 'center', 8],
    ['着', 518, 178, 24, 'center', 8],
    ['納入容積', 38, 206, 114, 'left', 8],
    ['累計', 308, 206, 84, 'left', 8],
    ['呼び方', 38, 234, 114, 'left', 8],
    ['配合表(kg/m³)', 38, 284, 114, 'left', 8],
    ['水セメント比(%)', 38, 334, 114, 'left', 8],
    ['水結合材比(%)', 227.25, 334, 114, 'left', 8],
    ['細骨材率(%)', 416.5, 334, 114, 'left', 8],
    ['スラッジ固形分率(%)', 605.75, 334, 114, 'left', 8],
    ['備考', 38, 362, 114, 'left', 8],
    ['荷受職員認印', 575, 412, 104, 'center', 8],
    ['出荷係', 685, 412, 104, 'center', 8],
  ] as const)('「%s」は x=%s, y=%s, 幅 %s, %s, %spt', (text, x, y, width, align, fontSize) => {
    expect(textAt(c, text)).toMatchObject({ x, y, width, align, fontSize });
  });

  it('呼び方 5 列の見出しは 7pt 中央(列の x と幅から余白 3 を引く)', () => {
    // 列 x = 155, 305, 405, 505, 642、幅 150, 100, 100, 137, 150
    const headings = [
      ['コンクリートの種類による記号', 158, 144],
      ['呼び強度', 308, 94],
      ['スランプ(cm)', 408, 94],
      ['粗骨材の最大寸法(mm)', 508, 131],
      ['セメントの種類による記号', 645, 144],
    ] as const;
    for (const [text, x, width] of headings) {
      expect(textAt(c, text)).toMatchObject({
        x,
        y: 234,
        width,
        height: 22,
        align: 'center',
        fontSize: 7,
      });
    }
  });

  it('配合表の見出し(13 列)は 7pt 中央で、枠(上段 22)に入る', () => {
    MIX_HEADINGS.forEach((heading, i) => {
      expect(textAt(c, heading)).toMatchObject({
        x: 155 + 49 * i + 3,
        y: 284,
        width: 43,
        height: 22,
        align: 'center',
        fontSize: 7,
      });
    });
  });

  it('備考の枠は (155,362,637,40)、項目名の枠は (35,362,120,40)', () => {
    expect(rectAt(c, 155, 362)).toEqual({
      kind: 'rect',
      x: 155,
      y: 362,
      width: 637,
      height: 40,
      lineWidth: 0.7,
    });
    expect(rectAt(c, 35, 362)).toMatchObject({ width: 120, height: 40, lineWidth: 0.7 });
    expect(textAt(c, '備考')).toMatchObject({ y: 362, height: 40 });
  });
});
