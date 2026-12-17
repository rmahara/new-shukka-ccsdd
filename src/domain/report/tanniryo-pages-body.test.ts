import { describe, expect, it } from 'vitest';
import type { MaterialKind } from '@/domain/settings/keys';
import type {
  ColumnIndex,
  PrintCell,
  PrintColumn,
  PrintHeader,
  PrintRow,
  PrintRowId,
  PrintTable,
  PrintUnit,
} from '@/domain/tanniryo/types';
import type { DrawCommand, RectCommand, TextCommand } from './draw';
import { layoutTicket } from './tanniryo-layout';
import { drawTableRows } from './tanniryo-pages';

// 期待値は現行 TanniryoPrint.Hyo.cs(DrawHyo / DrawAtai / DrawFugokakuWaku)と TanniryoLayout の式から手計算した値。
// 内側の領域は (40, 35)〜(787, 1134)。列見出しの下端(= 表の最初の行の上端)は 171、行の標準の高さは 13.5。
// 材料の欄: x = 40 + 3 = 43、幅 = 160 − 6 = 154。単位の欄: x = 200 + 1.5 = 201.5、幅 = 34 − 3 = 31。
// バッチの欄: x = 234 + 1.5 = 235.5、幅 = 18 − 3 = 15。材料列の左端 = 252、列幅 = min(72, 535 / 列数)。
// 値のセル: x = 列の左端 + 3、幅 = 列幅 − 6。8pt の見積り幅: 全角 1 文字 = 8 / 72 × 100 = 11.1111u。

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

const FORMULA_COUNT = 22;

function cell(text: string, overrides: Partial<PrintCell> = {}): PrintCell {
  return { text, colSpan: 1, covered: false, failed: false, ...overrides };
}

function row(
  id: PrintRowId,
  title: string,
  cells: readonly PrintCell[],
  options: { unit?: PrintUnit; batchNo?: number | null } = {},
): PrintRow {
  return { id, title, unit: options.unit ?? 'kg/m3', batchNo: options.batchNo ?? null, cells };
}

function columns(count: number, kinds: readonly MaterialKind[] = []): readonly PrintColumn[] {
  return Array.from({ length: count }, (_, i) => ({
    index: (i + 1) as ColumnIndex,
    kind: kinds[i] ?? 1,
    heading: `材${i}`,
    symbol: '',
  }));
}

function tableOf(
  columnCount: number,
  rows: readonly PrintRow[],
  kinds: readonly MaterialKind[] = [],
): PrintTable {
  return {
    header: HEADER,
    columns: columns(columnCount, kinds),
    blocks: [{ kind: 'forward', rows }],
    warnings: [],
    verdict: 'none',
  };
}

function render(table: PrintTable, pageInTicket = 0): readonly DrawCommand[] {
  return drawTableRows(table, layoutTicket(table, FORMULA_COUNT), pageInTicket);
}

function texts(commands: readonly DrawCommand[]): readonly TextCommand[] {
  return commands.filter((c): c is TextCommand => c.kind === 'text');
}

function rects(commands: readonly DrawCommand[]): readonly RectCommand[] {
  return commands.filter((c): c is RectCommand => c.kind === 'rect');
}

function textsAt(commands: readonly DrawCommand[], text: string): readonly TextCommand[] {
  return texts(commands).filter((c) => c.text === text);
}

describe('drawTableRows(大見出し・単位・バッチ・値。サンプル相当の表)', () => {
  // 列 2、行 3(e バッチ 1、e バッチ 2、f)。ブロック番号 = 0, 0, 1。行の上端 = 171, 184.5, 198。
  const table = tableOf(2, [
    row('e', '容積保証', [cell('123.4'), cell('5.6')], { batchNo: 1 }),
    row('e', '容積保証', [cell('1'), cell('2')], { batchNo: 2 }),
    row('f', '丸め', [cell('7'), cell('8')], { unit: 'kg' }),
  ]);
  const commands = render(table);

  it('ページ先頭の行とブロック先頭の行に大見出しを材料の欄(x=43, 幅 154)の左寄せで描く', () => {
    const titles = textsAt(commands, '容積保証');
    // 2 行目はページ先頭でも見出しが変わる行でもブロック先頭でもないので描かない
    expect(titles).toHaveLength(1);
    expect(titles[0]).toMatchObject({
      x: 43,
      y: 171,
      width: 154,
      height: 13.5,
      align: 'left',
      fontSize: 8,
      bold: false,
    });
    // 3 行目(行の上端 198)は新しいブロックの先頭
    expect(textsAt(commands, '丸め')[0]).toMatchObject({ x: 43, y: 198, align: 'left' });
  });

  it('単位は中央寄せ(x=201.5, 幅 31)、バッチは右寄せ(x=235.5, 幅 15)で、バッチなしの行にはバッチを描かない', () => {
    expect(textsAt(commands, 'kg/m3').map((c) => c.y)).toEqual([171, 184.5]);
    expect(textsAt(commands, 'kg/m3')[0]).toMatchObject({
      x: 201.5,
      width: 31,
      height: 13.5,
      align: 'center',
    });
    expect(textsAt(commands, 'kg')[0]).toMatchObject({ x: 201.5, y: 198 });
    expect(textsAt(commands, '1')[0]).toMatchObject({
      x: 235.5,
      y: 171,
      width: 15,
      align: 'right',
    });
    expect(textsAt(commands, '2').some((c) => c.x === 235.5 && c.y === 184.5)).toBe(true);
    // バッチ番号の命令は x=235.5 の 2 つだけ(3 行目はバッチなし)
    expect(texts(commands).filter((c) => c.x === 235.5)).toHaveLength(2);
  });

  it('値は列ごとに右寄せ(列幅 72 − 6 = 66。x = 255, 327)、8pt', () => {
    expect(textsAt(commands, '123.4')[0]).toMatchObject({
      x: 255,
      y: 171,
      width: 66,
      height: 13.5,
      align: 'right',
      fontSize: 8,
      bold: false,
    });
    expect(textsAt(commands, '5.6')[0]).toMatchObject({ x: 327, y: 171, width: 66 });
    expect(textsAt(commands, '8')[0]).toMatchObject({ x: 327, y: 198 });
  });

  it('不合格を含まない表には枠の命令がない', () => {
    expect(rects(commands)).toHaveLength(0);
  });
});

describe('drawTableRows(大見出しを出す条件)', () => {
  it('同じ種別でも見出しの文字が前の行と変わる行には描く', () => {
    const commands = render(
      tableOf(1, [
        row('e', '甲', [cell('1')]),
        row('e', '甲', [cell('2')]),
        row('e', '乙', [cell('3')]),
      ]),
    );
    expect(textsAt(commands, '甲').map((c) => c.y)).toEqual([171]);
    // 3 行目の上端 = 171 + 27 = 198
    expect(textsAt(commands, '乙').map((c) => c.y)).toEqual([198]);
  });

  it('見出しが前の行と同じでもブロックの先頭の行(種別が変わる行)には描く', () => {
    const commands = render(
      tableOf(1, [row('f', '丸め', [cell('1')]), row('v', '丸め', [cell('2')])]),
    );
    expect(textsAt(commands, '丸め').map((c) => c.y)).toEqual([171, 184.5]);
  });

  it('空の見出し・単位・バッチなしのときは何も描かない', () => {
    const commands = render(tableOf(1, [row('c', '', [cell('')], { unit: '' })]));
    expect(commands).toEqual([]);
  });
});

describe('drawTableRows(結合セル)', () => {
  // 列 3(列幅 72)。先頭セルが 2 列を結合、2 列目は covered、3 列目は通常。
  const table = tableOf(3, [
    row('A', '設定値の単位量〔A〕', [
      cell('12.3', { colSpan: 2 }),
      cell('', { covered: true }),
      cell('x'),
    ]),
  ]);
  const commands = render(table);

  it('結合範囲の中央寄せで 1 つだけ描く(x = 252 + 3 = 255、幅 = 72 × 2 − 6 = 138)', () => {
    const merged = textsAt(commands, '12.3');
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ x: 255, y: 171, width: 138, height: 13.5, align: 'center' });
  });

  it('結合された側(2 列目 x=327)には何も描かず、3 列目(x = 252 + 144 + 3 = 399)は右寄せ', () => {
    expect(texts(commands).filter((c) => c.x === 327)).toHaveLength(0);
    expect(textsAt(commands, 'x')[0]).toMatchObject({ x: 399, width: 66, align: 'right' });
    // 大見出し、単位、結合セル、3 列目の 4 つ
    expect(texts(commands)).toHaveLength(4);
  });
});

describe('drawTableRows(不合格の枠)', () => {
  // 列 2。不合格(右寄せ)と合格。ともに 8pt、行の上端 171、高さ 13.5。
  // 「不合格」= 全角 3 文字 = 33.3333u。セルの右端 = 255 + 66 = 321。
  // 枠: x = 321 − 33.3333 − 1.5 = 286.1667、幅 = 33.3333 + 3 = 36.3333、
  //     文字の行の高さ = 8 / 72 × 100 = 11.1111(< 13.5)なので 高さ = 11.1111 + 1.5 = 12.6111、
  //     y = 171 + (13.5 − 12.6111) / 2 = 171.4444。線幅 1。
  const table = tableOf(2, [
    row('verdict', '合否判定', [cell('不合格', { failed: true }), cell('合格')], { unit: '' }),
  ]);
  const commands = render(table);

  it('不合格は太字で、合格は通常の太さ', () => {
    expect(textsAt(commands, '不合格')[0]).toMatchObject({ bold: true, align: 'right', x: 255 });
    expect(textsAt(commands, '合格')[0]).toMatchObject({ bold: false, align: 'right', x: 327 });
  });

  it('不合格だけに余白 1.5・線幅 1 の枠がつく(合格には枠なし)', () => {
    const frames = rects(commands);
    expect(frames).toHaveLength(1);
    const frame = frames[0]!;
    expect(frame.x).toBeCloseTo(286.1667, 3);
    expect(frame.width).toBeCloseTo(36.3333, 3);
    expect(frame.height).toBeCloseTo(12.6111, 3);
    expect(frame.y).toBeCloseTo(171.4444, 3);
    expect(frame.lineWidth).toBe(1);
  });

  it('結合セルの不合格は結合範囲の中央に置き、枠も中央(x = 255 + (138 − 33.3333) / 2 − 1.5 = 305.8333)', () => {
    const merged = render(
      tableOf(2, [
        row(
          'verdict',
          '合否判定',
          [cell('不合格', { colSpan: 2, failed: true }), cell('', { covered: true })],
          {
            unit: '',
          },
        ),
      ]),
    );
    const failedText = textsAt(merged, '不合格');
    expect(failedText).toHaveLength(1);
    expect(failedText[0]).toMatchObject({ x: 255, width: 138, align: 'center', bold: true });
    expect(rects(merged)).toHaveLength(1);
    expect(rects(merged)[0]!.x).toBeCloseTo(305.8333, 3);
    expect(rects(merged)[0]!.width).toBeCloseTo(36.3333, 3);
  });

  it('行が文字の行の高さより低いときは枠の高さがセルの高さ + 1.5 に収まる(縮小した行で高さ 10.8 < 11.1111 を想定)', () => {
    // 100 行で縦倍率 0.8(行の高さ 10.8)、本文 6.4pt。行の高さ(文字) = 6.4 / 72 × 100 = 8.8889 < 10.8 なので
    // 枠の高さ = 8.8889 + 1.5 = 10.3889。幅は 3 文字 × 6.4 / 72 × 100 = 26.6667 + 3 = 29.6667。
    const rows = Array.from({ length: 100 }, (_, i) =>
      row('e', '容積保証', [cell(i === 0 ? '不合格' : '1', { failed: i === 0 })], {
        batchNo: i + 1,
      }),
    );
    const small = render(tableOf(1, rows));
    const frame = rects(small)[0]!;
    expect(frame.height).toBeCloseTo(10.3889, 3);
    expect(frame.width).toBeCloseTo(29.6667, 3);
    expect(textsAt(small, '不合格')[0]!.fontSize).toBeCloseTo(6.4, 6);
  });
});

describe('drawTableRows(2 ページに渡る伝票)', () => {
  // 1 列・100 行・1 ブロック。必要 = 100 × 13.5 = 1350 > 空き 963 なので縦倍率 = max(0.8, 0.7133) = 0.8、行の高さ 10.8。
  // 行 n の上端 = 171 + 10.8 n。行 89 の上端 = 1132.2、下端 1143 > 1134.01 なので 89 行目(0 始まり)から次ページ。
  // ページ 0 = 行 0〜88(89 行)、ページ 1 = 行 89〜99(11 行)。
  const rows = Array.from({ length: 100 }, (_, i) =>
    row('e', '容積保証', [cell(`v${i}`)], { batchNo: i + 1 }),
  );
  const table = tableOf(1, rows);
  const layout = layoutTicket(table, FORMULA_COUNT);
  const page0 = drawTableRows(table, layout, 0);
  const page1 = drawTableRows(table, layout, 1);

  it('ページごとに、そのページの行だけを描く(89 行と 11 行)', () => {
    expect(layout.tablePageCount).toBe(2);
    expect(texts(page0).filter((c) => c.text.startsWith('v'))).toHaveLength(89);
    expect(texts(page1).filter((c) => c.text.startsWith('v'))).toHaveLength(11);
    expect(textsAt(page0, 'v88')).toHaveLength(1);
    expect(textsAt(page0, 'v89')).toHaveLength(0);
    expect(textsAt(page1, 'v88')).toHaveLength(0);
    expect(textsAt(page1, 'v89')).toHaveLength(1);
  });

  it('y は layoutTicket の行の上端に一致する(2 ページ目の先頭は 171)', () => {
    for (const placement of layout.rows) {
      const commands = placement.pageInTicket === 0 ? page0 : page1;
      const value = textsAt(commands, `v${placement.rowIndex}`)[0]!;
      expect(value.y).toBe(placement.top);
      expect(value.height).toBe(placement.height);
    }
    expect(textsAt(page1, 'v89')[0]!.y).toBe(171);
    expect(textsAt(page0, 'v1')[0]!.y).toBeCloseTo(181.8, 6);
  });

  it('同じブロックの途中でも、ページ先頭の行には大見出しを描き直す', () => {
    expect(textsAt(page0, '容積保証').map((c) => c.y)).toEqual([171]);
    expect(textsAt(page1, '容積保証').map((c) => c.y)).toEqual([171]);
  });

  it('文字の大きさは本文の大きさ 6.4pt(8 × 0.8)', () => {
    expect(textsAt(page1, 'v95')[0]!.fontSize).toBeCloseTo(6.4, 6);
  });

  it('表のないページ(範囲外のページ)は何も描かない', () => {
    expect(drawTableRows(table, layout, 2)).toEqual([]);
  });
});

describe('drawTableRows(空の表)', () => {
  it('行が 0 件なら何も描かない', () => {
    const table: PrintTable = { ...tableOf(2, []), blocks: [] };
    expect(render(table)).toEqual([]);
  });

  it('列が 0 の表は大見出し・単位・バッチだけを描き、値は描かない', () => {
    const commands = render(tableOf(0, [row('e', '容積保証', [cell('9')], { batchNo: 1 })]));
    expect(texts(commands).map((c) => c.text)).toEqual(['容積保証', 'kg/m3', '1']);
  });
});

describe('drawTableRows(区分に列が 1 つだけの骨材。現行は結合範囲 Su=1 を作り中央寄せ)', () => {
  // 列 3 = セメント(区分 1)、細骨材(4)が 1 列、粗骨材(5)が 1 列。列幅 = min(72, 535 / 3) = 72。
  // セル: セメント x=255、細骨材 x=252+72+3=327、粗骨材 x=399。幅 66。
  const kinds: readonly MaterialKind[] = [1, 4, 5];
  // 「不合格」= 33.3333u(8pt)。中央寄せの枠 x = セル左 + (66 − 33.3333) / 2 − 1.5 = セル左 + 14.8333。
  const centeredFrameX = (cellLeft: number): number => cellLeft + (66 - 33.3333) / 2 - 1.5;

  it('A・B・diff・kijun・verdict の 5 行すべてで、骨材のセル(colSpan 1)は中央寄せ、セメントの列は右寄せ', () => {
    for (const id of ['A', 'B', 'diff', 'kijun', 'verdict'] as const) {
      const commands = render(
        tableOf(3, [row(id, '判定', [cell('1.0'), cell('2.0'), cell('3.0')])], kinds),
      );
      expect(textsAt(commands, '1.0')[0]).toMatchObject({ x: 255, width: 66, align: 'right' });
      expect(textsAt(commands, '2.0')[0]).toMatchObject({ x: 327, width: 66, align: 'center' });
      expect(textsAt(commands, '3.0')[0]).toMatchObject({ x: 399, width: 66, align: 'center' });
    }
  });

  it('verdict の骨材の不合格は中央寄せで、枠も中央寄せの x(細骨材 327 + 16.3333 − 1.5 = 341.8333、粗骨材 412.8333)', () => {
    const commands = render(
      tableOf(
        3,
        [
          row(
            'verdict',
            '合否判定',
            [cell('合格'), cell('不合格', { failed: true }), cell('不合格', { failed: true })],
            { unit: '' },
          ),
        ],
        kinds,
      ),
    );
    expect(textsAt(commands, '不合格').map((c) => [c.x, c.align, c.bold])).toEqual([
      [327, 'center', true],
      [399, 'center', true],
    ]);
    const frames = rects(commands);
    expect(frames).toHaveLength(2);
    expect(frames[0]!.x).toBeCloseTo(centeredFrameX(327), 3);
    expect(frames[1]!.x).toBeCloseTo(centeredFrameX(399), 3);
    expect(frames[0]!.x).toBeCloseTo(341.8333, 3);
  });

  it('同じ表の順算の行(c)の骨材の列は右寄せのまま', () => {
    const commands = render(
      tableOf(3, [row('c', '配合計画値', [cell('1.0'), cell('2.0'), cell('3.0')])], kinds),
    );
    expect(
      texts(commands)
        .filter((c) => c.width === 66)
        .map((c) => c.align),
    ).toEqual(['right', 'right', 'right']);
  });

  it('区分が 2 列(細骨材 2 列)なら結合範囲 = 列幅 × 2 − 6 の中央、covered は描かない', () => {
    const commands = render(
      tableOf(
        3,
        [row('B', 'B', [cell('1.0'), cell('2.0', { colSpan: 2 }), cell('', { covered: true })])],
        [1, 4, 4],
      ),
    );
    expect(textsAt(commands, '2.0')[0]).toMatchObject({ x: 327, width: 138, align: 'center' });
    expect(texts(commands).filter((c) => c.x === 399)).toHaveLength(0);
  });
});

describe('drawTableRows(縮小の下限)', () => {
  // 材料の欄(幅 154)に全角 40 文字(8pt で 444.4u)を入れる: 8 × 154 / 444.4 = 2.77pt < 5 なので 5pt(下限)。
  // 単位の欄(幅 31)に半角 20 文字('k' × 20 = 20 × 5.5556 = 111.1u): 8 × 31 / 111.1 = 2.232pt(下限なし)。
  // バッチの欄(幅 15)に 4 桁(4 × 5.5556 = 22.2u): 8 × 15 / 22.22 = 5.4pt。5 桁は 27.8u で 4.32 → 下限 5pt。
  const wideTitle = '漢'.repeat(40);

  it('材料・バッチ・値は 5pt、単位は下限なしで縮む', () => {
    const table = tableOf(1, [
      {
        ...row('c', wideTitle, [cell('1'.repeat(40))], { batchNo: 12345 }),
        unit: 'k'.repeat(20) as PrintUnit,
      },
    ]);
    const commands = render(table);
    expect(textsAt(commands, wideTitle)[0]!.fontSize).toBe(5);
    expect(textsAt(commands, '12345')[0]!.fontSize).toBe(5);
    // 値は列幅 72 − 6 = 66 に 40 文字(半角 222.2u)、横倍率でも本文が下限 5 に張り付く
    expect(textsAt(commands, '1'.repeat(40))[0]!.fontSize).toBe(5);
    expect(textsAt(commands, 'k'.repeat(20))[0]!.fontSize).toBeCloseTo(2.2321, 3);
  });

  it('バッチ 4 桁は 5pt より大きい 5.4pt まで縮む', () => {
    const commands = render(tableOf(1, [row('c', 'x', [cell('1')], { batchNo: 1234 })]));
    expect(textsAt(commands, '1234')[0]!.fontSize).toBeCloseTo(5.4, 6);
  });
});

describe('drawTableRows(結合しない行・骨材以外の種別は右寄せのまま)', () => {
  it('結合しない行(p・n・c)では、骨材の列も右寄せ(細骨材 x=327、粗骨材 x=399、幅 66)', () => {
    for (const id of ['p', 'n', 'c'] as const) {
      const commands = render(
        tableOf(3, [row(id, '計量', [cell('1.0'), cell('2.0'), cell('3.0')])], [1, 4, 5]),
      );
      expect(textsAt(commands, '2.0')[0]).toMatchObject({ x: 327, width: 66, align: 'right' });
      expect(textsAt(commands, '3.0')[0]).toMatchObject({ x: 399, width: 66, align: 'right' });
    }
  });

  it('結合する行でも、骨材以外の種別(1 セメント、2 水、3 混和材、6 その他)の列は右寄せ', () => {
    // 列 4 → 列幅 = min(72, 535 / 4 = 133.75) = 72。セル x = 255, 327, 399, 471(幅 66)
    for (const id of ['A', 'B', 'diff', 'kijun', 'verdict'] as const) {
      const commands = render(
        tableOf(4, [row(id, '判定', [cell('a'), cell('b'), cell('c'), cell('d')])], [1, 2, 3, 6]),
      );
      const values = texts(commands).filter((c) => c.width === 66);
      expect(values.map((c) => [c.text, c.x, c.align])).toEqual([
        ['a', 255, 'right'],
        ['b', 327, 'right'],
        ['c', 399, 'right'],
        ['d', 471, 'right'],
      ]);
    }
  });

  it('結合の幅は 1〜残りの列数に収める(colSpan 0 は 1 列、残りを超える colSpan は残りの列まで)', () => {
    // 列 2(x = 255, 327、幅 66)。colSpan 0 の先頭は 1 列ぶん右寄せ。
    // 2 列目の colSpan 5 は残り 1 列ぶん(幅 66)で中央寄せ(colSpan >= 2)。
    const commands = render(
      tableOf(2, [row('c', 'x', [cell('p', { colSpan: 0 }), cell('q', { colSpan: 5 })])]),
    );
    expect(textsAt(commands, 'p')[0]).toMatchObject({ x: 255, width: 66, align: 'right' });
    expect(textsAt(commands, 'q')[0]).toMatchObject({ x: 327, width: 66, align: 'center' });
  });
});
