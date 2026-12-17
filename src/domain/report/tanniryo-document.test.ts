import { describe, expect, it } from 'vitest';
import type {
  ColumnIndex,
  PrintCell,
  PrintColumn,
  PrintHeader,
  PrintRow,
  PrintTable,
} from '@/domain/tanniryo/types';
import type { DrawCommand, PageDrawing, TextCommand } from './draw';
import { drawFormula, layoutTanniryoDocument } from './tanniryo-document';

// 期待値は現行 TanniryoPrint.DrawPage / DrawShiki と TanniryoLayout.MakeShiki の式から手計算した値。
// 内側の領域は (40, 35)〜(787, 1134)、幅 747。列見出しの上端 = 35 + 36 + 16×4 + 6 = 141、下端 = 171。
// 行の高さは 13.5(縦の縮小率 1)。計算式の枠の高さ = 14 + ceil(件数 / 2) × 11、top = 最終表ページの下端 + 8。
// 計算式の列: 幅 haba = 747 / 2 = 373.5。左列 x = 40 + 3 = 43、右列 x = 40 + 373.5 + 3 = 416.5、
// 各行の幅 = 373.5 − 6 = 367.5、高さ 11。行 i は列 = floor(i / 行数)、段 = i % 行数。

const HEADER: PrintHeader = {
  shipDate: '',
  shipNoBranch: '',
  ticketNo: '',
  contractorName: '',
  siteName: '',
  callName: '',
  vehicleNo: '',
  producedQuantity: '',
  volumeFactor: '',
  mixNo: '',
  departureTime: '',
  batchTimes: [],
};

const COMPANY = '会社名';
const FORMULA_22 = Array.from({ length: 22 }, (_, i) => ({ symbol: `s${i}`, text: `t${i}` }));

function cell(text: string): PrintCell {
  return { text, colSpan: 1, covered: false, failed: false };
}

function rowOf(n: number): PrintRow {
  return { id: 'c', title: '配合', unit: 'kg/m3', batchNo: null, cells: [cell(`v${n}`)] };
}

/** 材料 1 列、同じ種類の行 rowCount 行(= 1 ブロック)の表。 */
function tableOf(rowCount: number): PrintTable {
  const column: PrintColumn = { index: 1 as ColumnIndex, kind: 1, heading: '材料名', symbol: '' };
  return {
    header: HEADER,
    columns: [column],
    blocks: [{ kind: 'forward', rows: Array.from({ length: rowCount }, (_, n) => rowOf(n)) }],
    warnings: [],
    verdict: 'none',
  };
}

function texts(page: PageDrawing): readonly TextCommand[] {
  return page.commands.filter((c): c is TextCommand => c.kind === 'text');
}

function textsOf(page: PageDrawing, text: string): readonly TextCommand[] {
  return texts(page).filter((c) => c.text === text);
}

function pageLabel(page: PageDrawing): string {
  return texts(page).find((c) => /^P\. \d+$/.test(c.text))?.text ?? '';
}

function hasTable(page: PageDrawing): boolean {
  return textsOf(page, '材料名').length > 0;
}

function ruleCount(commands: readonly DrawCommand[]): number {
  return commands.filter((c) => c.kind === 'line' || c.kind === 'rect').length;
}

function document(
  tables: readonly PrintTable[],
  formulaLines = FORMULA_22,
): readonly PageDrawing[] {
  return layoutTanniryoDocument({ tables, companyName: COMPANY, formulaLines });
}

// 1 行の表: 最終行の下端 = 171 + 13.5 = 184.5。計算式 top = 192.5、高さ = 14 + 11 × 11 = 135 → 327.5 <= 1134 で同じページ。
const ONE_PAGE_TABLE = tableOf(1);
// 100 行: 必要 = 1350 > 空き 963 → 縦の縮小率 = max(0.8, 963 / 1350 = 0.7133) = 0.8、行の高さ 10.8。
// 1 ページに入る行 = 89(171 + 89 × 10.8 = 1132.2、90 行目は 1143 > 1134.01)。残り 11 行は 2 ページ目
// (下端 = 171 + 11 × 10.8 = 289.8)。計算式 top = 297.8、+ 135 = 432.8 → 2 ページ目に入る。
const TWO_PAGE_TABLE = tableOf(100);
// 70 行: 必要 = 945 <= 空き 963 で縮小なし。下端 = 171 + 70 × 13.5 = 1116。
// 計算式 top = 1124、+ 135 = 1259 > 1134.01 → 入らず次ページ(列見出しの上端 141 から)。
const FORMULA_SPILL_TABLE = tableOf(70);

describe('layoutTanniryoDocument', () => {
  it('伝票が 0 件なら空配列を返す', () => {
    expect(document([])).toEqual([]);
  });

  it('総ページ数は各伝票のページ数の合計で、用紙は 827×1169 になる', () => {
    // 1 + 2 + 1 = 4 ページ
    const pages = document([ONE_PAGE_TABLE, TWO_PAGE_TABLE, ONE_PAGE_TABLE]);
    expect(pages).toHaveLength(4);
    for (const page of pages) {
      expect(page.widthU).toBe(827);
      expect(page.heightU).toBe(1169);
    }
  });

  it('各伝票は新しいページから始まり、P. n は伝票をまたいで 1 から連続する', () => {
    const pages = document([ONE_PAGE_TABLE, TWO_PAGE_TABLE, ONE_PAGE_TABLE]);
    expect(pages.map(pageLabel)).toEqual(['P. 1', 'P. 2', 'P. 3', 'P. 4']);
  });

  it('タイトルの「(つづき)」は伝票の 2 ページ目以降だけに付く', () => {
    const pages = document([ONE_PAGE_TABLE, TWO_PAGE_TABLE, ONE_PAGE_TABLE]);
    const titleOf = (page: PageDrawing): string =>
      texts(page)
        .map((c) => c.text)
        .find((t) => t.startsWith('単位量計量印字記録')) ?? '';
    expect(pages.map(titleOf)).toEqual([
      '単位量計量印字記録', // 伝票 1 の 1 ページ目
      '単位量計量印字記録', // 伝票 2 の 1 ページ目
      '単位量計量印字記録（つづき）', // 伝票 2 の 2 ページ目
      '単位量計量印字記録', // 伝票 3 の 1 ページ目(新しいページから、つづきでない)
    ]);
  });

  it('会社名を全ページの右上に描く', () => {
    const pages = document([ONE_PAGE_TABLE, TWO_PAGE_TABLE]);
    expect(pages.map((p) => textsOf(p, COMPANY).length)).toEqual([1, 1, 1]);
  });

  it('計算式が最終表ページの下に入る伝票は、同じページに計算式を描く', () => {
    const [page] = document([ONE_PAGE_TABLE]);
    expect(hasTable(page!)).toBe(true);
    const heading = textsOf(page!, '計算式');
    expect(heading).toHaveLength(1);
    expect(heading[0]!.y).toBe(192.5);
  });

  it('2 ページの伝票では、計算式は 2 ページ目の表の下(top = 297.8)に描く', () => {
    const pages = document([TWO_PAGE_TABLE]);
    expect(pages).toHaveLength(2);
    expect(textsOf(pages[0]!, '計算式')).toHaveLength(0);
    const heading = textsOf(pages[1]!, '計算式');
    expect(heading).toHaveLength(1);
    expect(heading[0]!.y).toBeCloseTo(297.8, 6);
    // 各ページの行が正しいページに描かれる(89 行と 11 行)
    const rowTexts = (page: PageDrawing): number =>
      texts(page).filter((c) => /^v\d+$/.test(c.text)).length;
    expect([rowTexts(pages[0]!), rowTexts(pages[1]!)]).toEqual([89, 11]);
  });

  it('計算式が入らない伝票は次ページに計算式だけを描き(ページ数 +1)、タイトルは「(つづき)」になる', () => {
    const pages = document([FORMULA_SPILL_TABLE]);
    expect(pages).toHaveLength(2);
    expect(hasTable(pages[0]!)).toBe(true);
    expect(textsOf(pages[0]!, '計算式')).toHaveLength(0);

    const spill = pages[1]!;
    expect(hasTable(spill)).toBe(false);
    expect(texts(spill).some((c) => /^v\d+$/.test(c.text))).toBe(false);
    expect(textsOf(spill, '単位量計量印字記録（つづき）')).toHaveLength(1);
    expect(pageLabel(spill)).toBe('P. 2');
    const heading = textsOf(spill, '計算式');
    expect(heading).toHaveLength(1);
    expect(heading[0]!.y).toBe(141); // 列見出しの上端
  });

  it('罫線は表ページにだけ付き、計算式だけのページには付かない', () => {
    const pages = document([FORMULA_SPILL_TABLE]);
    expect(ruleCount(pages[0]!.commands)).toBeGreaterThan(0);
    expect(ruleCount(pages[1]!.commands)).toBe(0);
  });

  it('計算式の説明が 0 行なら計算式を描かず、ページ数も増えない', () => {
    const pages = document([FORMULA_SPILL_TABLE], []);
    expect(pages).toHaveLength(1);
    expect(textsOf(pages[0]!, '計算式')).toHaveLength(0);
  });
});

describe('layoutTanniryoDocument のヘッダ', () => {
  // 項目名(HEADER_ITEMS の label)と値を識別できる文字列にした表。計算式が次ページに回る 70 行。
  const headerTable: PrintTable = {
    ...FORMULA_SPILL_TABLE,
    header: {
      ...HEADER,
      shipDate: '2026/12/17',
      contractorName: '施工者X',
      mixNo: 'M-123',
    },
  };
  const EXPECTED_TEXTS = ['出荷日付', '2026/12/17', '施工者名', '施工者X', '配合番号', 'M-123'];

  it('表のあるページにヘッダの項目名と値を描く', () => {
    const [tablePage] = document([headerTable]);
    for (const text of EXPECTED_TEXTS) {
      expect(textsOf(tablePage!, text)).toHaveLength(1);
    }
  });

  it('計算式だけのページにもヘッダの項目名と値を描く', () => {
    const pages = document([headerTable]);
    expect(pages).toHaveLength(2);
    expect(hasTable(pages[1]!)).toBe(false);
    for (const text of EXPECTED_TEXTS) {
      expect(textsOf(pages[1]!, text)).toHaveLength(1);
    }
  });
});

describe('drawFormula', () => {
  // 22 行: 行数 = ceil(22 / 2) = 11。top = 192.5 → 見出し y = 192.5、各行 y = 192.5 + 14 + 11 × 段。
  const placement = { pageInTicket: 0, top: 192.5, height: 135 };

  it('見出し「計算式」を枠の最上部に、7pt・左寄せ・幅 747・高さ 14 で描く', () => {
    const [heading] = drawFormula(FORMULA_22, placement);
    expect(heading).toMatchObject({
      kind: 'text',
      text: '計算式',
      x: 40,
      y: 192.5,
      width: 747,
      height: 14,
      align: 'left',
      fontSize: 7,
      bold: false,
    });
  });

  it('22 行を 2 列(左 11 行・右 11 行)に、記号と説明を空白でつないで描く', () => {
    const lines = drawFormula(FORMULA_22, placement).slice(1);
    expect(lines).toHaveLength(22);
    lines.forEach((line, i) => {
      const column = Math.floor(i / 11); // 0 = 左、1 = 右
      const step = i % 11;
      expect(line.text).toBe(`s${i} t${i}`);
      expect(line.x).toBeCloseTo(column === 0 ? 43 : 416.5, 6);
      expect(line.y).toBeCloseTo(192.5 + 14 + 11 * step, 6);
      expect(line.width).toBeCloseTo(367.5, 6);
      expect(line.height).toBe(11);
      expect(line.align).toBe('left');
      expect(line.fontSize).toBe(7);
    });
  });

  it('行数が奇数なら前半(左)が 1 行多い(3 行 → 左 2 行・右 1 行)', () => {
    const three = FORMULA_22.slice(0, 3);
    const lines = drawFormula(three, { pageInTicket: 0, top: 100, height: 36 }).slice(1);
    // 行数 = ceil(3 / 2) = 2。i=0,1 は左、i=2 は右の 1 段目
    expect(lines.map((l) => [l.x, l.y])).toEqual([
      [43, 114],
      [43, 125],
      [416.5, 114],
    ]);
  });

  it('幅に入らない長い行は下限 5pt まで縮める(全角 60 字 = 583.33u > 367.5u → 7 × 367.5 / 583.33 = 4.41 → 5)', () => {
    const long = [{ symbol: 's', text: 'あ'.repeat(59) }]; // 記号と空白を足して全角 59 + 半角 2 = 59 + 1 = 60 字相当
    const [, line] = drawFormula(long, { pageInTicket: 0, top: 100, height: 25 });
    expect(line!.fontSize).toBe(5);
  });

  it('説明が 0 行なら何も描かない', () => {
    expect(drawFormula([], { pageInTicket: 0, top: 0, height: 0 })).toEqual([]);
  });
});
