import { describe, expect, it } from 'vitest';
import type { ColumnIndex, PrintColumn, PrintHeader } from '@/domain/tanniryo/types';
import type { TextCommand } from './draw';
import type { TicketSizing } from './tanniryo-layout';
import { drawColumnHeadings, drawHeader, drawTitleBand, titleFor } from './tanniryo-pages';

// 期待値は現行 TanniryoPrint(DrawTitle / DrawHeader / DrawRetsuMidashi)と TanniryoLayout の式から手計算した値。
// 内側の領域は (40, 35)〜(787, 1134)、幅 747。タイトル帯は y=35・高さ 36、ヘッダは y=71 から 16 × 4 行。
// 列見出しの帯は y=141〜171(2 段、各 15)。材料列の左端 = 40 + 160 + 34 + 18 = 252。
// 9pt の見積り幅: 全角 1 文字 = 9 / 72 × 100 = 12.5u、半角 1 文字 = 6.25u。
// 8pt の見積り幅: 全角 1 文字 = 11.1111u、半角 1 文字 = 5.5556u。

const EMPTY_HEADER: PrintHeader = {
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

const FULL_HEADER: PrintHeader = {
  shipDate: '2026/12/17',
  shipNoBranch: '12-1',
  ticketNo: '0034',
  contractorName: '東京建設',
  siteName: '品川現場',
  callName: '24-12-20',
  vehicleNo: '1234',
  producedQuantity: '4.50',
  volumeFactor: '1.020',
  mixNo: 'A01',
  departureTime: '08:05',
  batchTimes: [
    { batchNo: 1, weighTime: '08:10' },
    { batchNo: 2, weighTime: '08:25' },
  ],
};

const SIZING: TicketSizing = {
  rowCount: 0,
  columnCount: 2,
  columnLeft: 252,
  columnWidth: 72,
  tableRight: 396,
  headingTop: 141,
  headingBottom: 171,
  blockNos: [],
  verticalScale: 1,
  horizontalScale: 1,
  rowHeight: 13.5,
  bodyFontSize: 8,
  headingFontSize: 8,
};

function column(index: number, heading: string, symbol: string): PrintColumn {
  return { index: index as ColumnIndex, kind: 1, heading, symbol };
}

function findText(commands: readonly TextCommand[], text: string): TextCommand {
  const found = commands.find((command) => command.text === text);
  if (found === undefined) throw new Error(`text command not found: ${text}`);
  return found;
}

describe('titleFor(タイトルと「(つづき)」)', () => {
  it('伝票の 1 ページ目は「単位量計量印字記録」', () => {
    expect(titleFor(0)).toBe('単位量計量印字記録');
  });

  it('伝票の 2 ページ目以降は全角かっこの「(つづき)」が付く', () => {
    expect(titleFor(1)).toBe('単位量計量印字記録（つづき）');
    expect(titleFor(2)).toBe('単位量計量印字記録（つづき）');
  });
});

describe('drawTitleBand(タイトル・通し番号・会社名)', () => {
  it('タイトルは帯(x=40, y=35, 幅 747, 高さ 36)の中央寄せ・14pt', () => {
    // 全角 9 文字 × 14pt = 9 × 19.4444 = 175u < 747 なので縮まない
    const title = findText(drawTitleBand(1, 0, ''), '単位量計量印字記録');
    expect(title).toMatchObject({
      kind: 'text',
      x: 40,
      y: 35,
      width: 747,
      height: 36,
      align: 'center',
      fontSize: 14,
      bold: false,
    });
  });

  it('2 ページ目のタイトルは「(つづき)」付きで、同じ位置・14pt', () => {
    const commands = drawTitleBand(2, 1, '');
    const title = findText(commands, '単位量計量印字記録（つづき）');
    expect(title).toMatchObject({ x: 40, y: 35, width: 747, align: 'center', fontSize: 14 });
    expect(commands.some((c) => c.text === '単位量計量印字記録')).toBe(false);
  });

  it('「P. n」は帯の上半分(y=35, 高さ 18)の右寄せ・9pt、会社名は下半分(y=53, 高さ 18)の右寄せ・9pt', () => {
    const commands = drawTitleBand(7, 0, '株式会社テスト');
    expect(findText(commands, 'P. 7')).toMatchObject({
      x: 40,
      y: 35,
      width: 747,
      height: 18,
      align: 'right',
      fontSize: 9,
    });
    expect(findText(commands, '株式会社テスト')).toMatchObject({
      x: 40,
      y: 53,
      width: 747,
      height: 18,
      align: 'right',
      fontSize: 9,
    });
  });

  it('通し番号は伝票をまたいで連続する(伝票 A が 2 ページ・先頭番号 1 → P. 1, P. 2、伝票 B は先頭番号 3 → P. 3)', () => {
    const ticketAFirst = 1;
    const ticketBFirst = ticketAFirst + 2;
    const labels = [
      drawTitleBand(ticketAFirst, 0, ''),
      drawTitleBand(ticketAFirst + 1, 1, ''),
      drawTitleBand(ticketBFirst, 0, ''),
    ].map((commands) => commands.find((c) => c.text.startsWith('P. '))?.text);
    expect(labels).toEqual(['P. 1', 'P. 2', 'P. 3']);
  });

  it('会社名が空なら会社名の命令を作らない(タイトルと P. のみの 2 つ)', () => {
    expect(drawTitleBand(1, 0, '')).toHaveLength(2);
    expect(drawTitleBand(1, 0, '会社')).toHaveLength(3);
  });
});

describe('drawHeader(ヘッダ 4 行)', () => {
  // [項目名, 行, 項目の左端 x, 項目の幅から項目名の幅 56 と右余白 3 を除いた値の幅, 値]
  // 左端 = 40 + 747 × 割合: 0 → 40、0.25 → 226.75、0.5 → 413.5、0.75 → 600.25
  // 値の x = 左端 + 56、値の幅 = 項目の幅 − 56 − 3
  //   幅 0.25(186.75) → 127.75、幅 0.5(373.5) → 314.5
  // y = 71 + 16 × 行
  const cases: readonly (readonly [string, number, number, number, string])[] = [
    ['出荷日付', 0, 40, 127.75, '2026/12/17'],
    ['施工者名', 0, 226.75, 314.5, '東京建設'],
    ['配合番号', 0, 600.25, 127.75, 'A01'],
    ['出荷No', 1, 40, 127.75, '12-1'],
    ['現 場 名', 1, 226.75, 314.5, '品川現場'],
    ['呼 び 方', 1, 600.25, 127.75, '24-12-20'],
    ['伝票No', 2, 40, 127.75, '0034'],
    ['車    番', 2, 226.75, 127.75, '1234'],
    ['製 造 量', 2, 413.5, 127.75, '4.50'],
    ['容積割増', 2, 600.25, 127.75, '1.020'],
    ['発 時 刻', 3, 226.75, 127.75, '08:05'],
    ['時    刻', 3, 413.5, 314.5, '08:10　　08:25'],
  ];

  it('ヘッダは 12 項目すべての項目名と値で 24 個の命令になる', () => {
    expect(drawHeader(FULL_HEADER)).toHaveLength(24);
  });

  it.each(cases)(
    '%s: 項目名は幅 56 の左寄せ 9pt、値は項目名の右から左寄せ 9pt',
    (label, row, left, valueWidth, value) => {
      const commands = drawHeader(FULL_HEADER);
      const y = 71 + 16 * row;
      expect(findText(commands, label)).toMatchObject({
        x: left,
        y,
        width: 56,
        height: 16,
        align: 'left',
        fontSize: 9,
        bold: false,
      });
      const valueCommand = findText(commands, value);
      expect(valueCommand.x).toBeCloseTo(left + 56, 6);
      expect(valueCommand.y).toBe(y);
      expect(valueCommand.width).toBeCloseTo(valueWidth, 6);
      expect(valueCommand).toMatchObject({ height: 16, align: 'left', fontSize: 9 });
    },
  );

  it('計量時刻は全角空白 2 つで連結する(半角空白ではない)', () => {
    const batch = findText(drawHeader(FULL_HEADER), '08:10　　08:25');
    expect(batch.text).toContain('　　');
    expect(batch.text).not.toContain(' ');
  });

  it('値が空なら命令を作らない(項目名だけの 12 個)', () => {
    const commands = drawHeader(EMPTY_HEADER);
    expect(commands).toHaveLength(12);
    expect(commands.map((c) => c.text)).toEqual([
      '出荷日付',
      '施工者名',
      '配合番号',
      '出荷No',
      '現 場 名',
      '呼 び 方',
      '伝票No',
      '車    番',
      '製 造 量',
      '容積割増',
      '発 時 刻',
      '時    刻',
    ]);
  });

  it('長い値は枠に収まるよう縮む(施工者名 全角 30 文字: 30 × 12.5 = 375u、枠 314.5u → 9 × 314.5 / 375 = 7.548pt)', () => {
    const long = '漢'.repeat(30);
    const value = findText(drawHeader({ ...EMPTY_HEADER, contractorName: long }), long);
    expect(value.fontSize).toBeCloseTo(7.548, 3);
  });

  it('縮小は 5pt が下限(出荷日付 全角 20 文字: 250u、枠 127.75u → 9 × 127.75 / 250 = 4.6 → 5pt)', () => {
    const long = '漢'.repeat(20);
    const value = findText(drawHeader({ ...EMPTY_HEADER, shipDate: long }), long);
    expect(value.fontSize).toBe(5);
  });
});

describe('drawColumnHeadings(列見出し)', () => {
  const columns = [column(0, '水', 'W'), column(1, 'セメント', 'C1')];

  it('材料・単位・ﾊﾞｯﾁは見出し帯(y=141, 高さ 30)の中央寄せ・8pt', () => {
    // 材料: 左端 40 〜 200(幅 160)、単位: 200 〜 234(幅 34)、バッチ: 234 〜 252(幅 18)
    // 「ﾊﾞｯﾁ」は半角 4 文字 = 4 × 5.5556 = 22.22u > 18u → 8 × 18 / 22.22 = 6.48pt(下限なし)
    const commands = drawColumnHeadings(columns, SIZING);
    expect(findText(commands, '材料')).toMatchObject({
      x: 40,
      y: 141,
      width: 160,
      height: 30,
      align: 'center',
      fontSize: 8,
    });
    expect(findText(commands, '単位')).toMatchObject({
      x: 200,
      y: 141,
      width: 34,
      height: 30,
      align: 'center',
      fontSize: 8,
    });
    const batch = findText(commands, 'ﾊﾞｯﾁ');
    expect(batch).toMatchObject({ x: 234, y: 141, width: 18, height: 30, align: 'center' });
    expect(batch.fontSize).toBeCloseTo(6.48, 2);
  });

  it('材料列は上段に材料名(y=141)、下段にビン記号(y=156)を中央寄せで置く', () => {
    // 列 i の x = 252 + 72 × i + 3、幅 = 72 − 6 = 66、各段の高さ 15
    const commands = drawColumnHeadings(columns, SIZING);
    expect(findText(commands, '水')).toMatchObject({
      x: 255,
      y: 141,
      width: 66,
      height: 15,
      align: 'center',
      fontSize: 8,
    });
    expect(findText(commands, 'W')).toMatchObject({ x: 255, y: 156, width: 66, height: 15 });
    expect(findText(commands, 'セメント')).toMatchObject({ x: 327, y: 141, width: 66 });
    expect(findText(commands, 'C1')).toMatchObject({ x: 327, y: 156, width: 66 });
  });

  it('見出しの文字の大きさは sizing.headingFontSize を使う(6pt なら 6pt)', () => {
    const commands = drawColumnHeadings(columns, { ...SIZING, headingFontSize: 6 });
    expect(findText(commands, '水').fontSize).toBe(6);
    expect(findText(commands, 'W').fontSize).toBe(6);
    // 左の 3 欄は本文の大きさ(8pt)のまま
    expect(findText(commands, '材料').fontSize).toBe(8);
  });

  it('枠に収まらない見出しは下限なしで縮む(半角 40 文字: 222.2u、枠 66u → 8 × 66 / 222.2 = 2.376pt)', () => {
    const long = 'X'.repeat(40);
    const commands = drawColumnHeadings([column(0, long, 'S')], SIZING);
    expect(findText(commands, long).fontSize).toBeCloseTo(2.376, 3);
  });

  it('列数 0 の表では材料列の見出しがなく、左の 3 欄だけになる', () => {
    const commands = drawColumnHeadings([], { ...SIZING, columnCount: 0, columnWidth: 72 });
    expect(commands.map((c) => c.text)).toEqual(['材料', '単位', 'ﾊﾞｯﾁ']);
  });

  it('ビン記号が空なら下段を作らない', () => {
    const commands = drawColumnHeadings([column(0, '水', '')], SIZING);
    expect(commands.map((c) => c.text)).toEqual(['材料', '単位', 'ﾊﾞｯﾁ', '水']);
  });
});
