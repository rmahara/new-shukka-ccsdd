import { describe, expect, it } from 'vitest';
import type { LineCommand, RectCommand } from './draw';
import type {
  ColumnIndex,
  PrintCell,
  PrintColumn,
  PrintRow,
  PrintRowId,
  PrintTable,
} from '@/domain/tanniryo/types';
import { layoutTicket } from './tanniryo-layout';
import { buildTanniryoRules, horizontalRuleKind } from './tanniryo-rules';

// 期待値は現行 TanniryoPrint.DrawKeisen の式から手計算した値(実装関数は呼ばない)。
// 内側の領域は (40, 35)〜(787, 1134)。列見出しの上端 = 35 + 36 + 16×4 + 6 = 141、下端 = 141 + 30 = 171。
// 材料列の左端 = 40 + 160 + 34 + 18 = 252。単位の左 = 200、バッチの左 = 234。
// 材料列の幅 = min(72, (787 − 252) / 列数)。列数 4 以下なら 72。
// 太さ: 外枠・列見出しの下 1.2、ブロックの区切り 0.6、ブロック内の点線 0.4。

const EMPTY_HEADER = {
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
} as const;

const FRAME = 1.2;
const BLOCK = 0.6;
const DOTTED = 0.4;

function cell(over: Partial<PrintCell> = {}): PrintCell {
  return { text: '', colSpan: 1, covered: false, failed: false, ...over };
}

/** 結合セル: 先頭(colSpan = span)と、結合された側(span − 1 個)。 */
function merged(span: number): readonly PrintCell[] {
  return [
    cell({ colSpan: span }),
    ...Array.from({ length: span - 1 }, () => cell({ covered: true })),
  ];
}

function plainRow(id: PrintRowId, columnCount: number): PrintRow {
  return {
    id,
    title: '',
    unit: '',
    batchNo: null,
    cells: Array.from({ length: columnCount }, () => cell()),
  };
}

function rowOf(id: PrintRowId, cells: readonly PrintCell[]): PrintRow {
  return { id, title: '', unit: '', batchNo: null, cells };
}

function columns(count: number): readonly PrintColumn[] {
  return Array.from({ length: count }, (_, i) => ({
    index: i as ColumnIndex,
    kind: 1 as const,
    heading: '',
    symbol: '',
  }));
}

function tableOf(columnCount: number, rows: readonly PrintRow[]): PrintTable {
  return {
    header: EMPTY_HEADER,
    columns: columns(columnCount),
    blocks: [{ kind: 'forward', rows }],
    warnings: [],
    verdict: 'none',
  };
}

function rulesOf(table: PrintTable, page = 0): ReturnType<typeof buildTanniryoRules> {
  return buildTanniryoRules(table, layoutTicket(table, 22), page);
}

function linesOf(commands: ReturnType<typeof buildTanniryoRules>): readonly LineCommand[] {
  return commands.filter((c): c is LineCommand => c.kind === 'line');
}

function rectsOf(commands: ReturnType<typeof buildTanniryoRules>): readonly RectCommand[] {
  return commands.filter((c): c is RectCommand => c.kind === 'rect');
}

function horizontals(lines: readonly LineCommand[]): readonly LineCommand[] {
  return lines.filter((l) => l.y1 === l.y2);
}

function verticalsAt(lines: readonly LineCommand[], x: number): readonly LineCommand[] {
  return lines.filter((l) => l.x1 === x && l.x2 === x);
}

describe('horizontalRuleKind(行の間の線の種類)', () => {
  it('次の行が判定の最初の行(A)で、種別が変わるなら太線', () => {
    expect(horizontalRuleKind('m', 'A', false)).toBe('frame');
  });

  it('次の行が逆算の最初の行(q)で、種別が変わるなら太線', () => {
    expect(horizontalRuleKind('n', 'q', false)).toBe('frame');
    expect(horizontalRuleKind('verdict', 'q', false)).toBe('frame');
  });

  it('ブロックが変わるだけなら細線(A・q 以外が次の行)', () => {
    expect(horizontalRuleKind('c', 'd', false)).toBe('block');
    expect(horizontalRuleKind('A', 'n', false)).toBe('block');
    expect(horizontalRuleKind('q', 'r', false)).toBe('block');
  });

  it('同じブロックの中は点線', () => {
    expect(horizontalRuleKind('k', 'k', true)).toBe('dotted');
    expect(horizontalRuleKind('diff', 'kijun', true)).toBe('dotted');
  });

  it('次が A でも現在も A(種別が変わらない)なら太線にしない', () => {
    expect(horizontalRuleKind('A', 'A', true)).toBe('dotted');
  });
});

describe('buildTanniryoRules(罫線の命令)', () => {
  // 列 4、行 6。列幅 72、表の右端 = 252 + 72 × 4 = 540。
  // 行の高さ 13.5(6 行 = 81 で縮小なし)。行 i の上端 = 171 + 13.5 i、下端 = 上端 + 13.5。
  //   行 0 c:171〜184.5 / 行 1 k:〜198 / 行 2 k:〜211.5 / 行 3 A:〜225 / 行 4 n:〜238.5 / 行 5 q:〜252
  // ブロック: c=0、k k=1、A=2、n=3、q=4。
  const mergedA = [cell(), ...merged(3)]; // A 行: 列 1 から幅 3(列 1〜3)。内側の区切りは i = 2, 3
  const mergedK = [...merged(2), cell(), cell()]; // k(2 行目)は列 0 から幅 2。内側の区切りは i = 1
  const table = tableOf(4, [
    plainRow('c', 4),
    plainRow('k', 4),
    rowOf('k', mergedK),
    rowOf('A', mergedA),
    plainRow('n', 4),
    plainRow('q', 4),
  ]);
  const commands = rulesOf(table);
  const lines = linesOf(commands);

  it('行の間の横線が、判定・逆算の最初の行の上は太線、ブロックの区切りは細線、ブロック内は点線', () => {
    // 行の境目(y)は 184.5, 198, 211.5, 225, 238.5。列見出しの下 171 の太線はほかに 1 本
    const rows = horizontals(lines)
      .filter((l) => l.y1 !== 171)
      .map((l) => ({ y: l.y1, w: l.lineWidth, d: l.dashed, x1: l.x1, x2: l.x2 }));
    expect(rows).toEqual([
      { y: 184.5, w: BLOCK, d: false, x1: 40, x2: 540 }, // c → k: ブロックが変わる
      { y: 198, w: DOTTED, d: true, x1: 40, x2: 540 }, // k → k: 同じブロック
      { y: 211.5, w: FRAME, d: false, x1: 40, x2: 540 }, // k → A: 判定の最初の行
      { y: 225, w: BLOCK, d: false, x1: 40, x2: 540 }, // A → n: ブロックが変わる
      { y: 238.5, w: FRAME, d: false, x1: 40, x2: 540 }, // n → q: 逆算の最初の行
    ]);
  });

  it('最後の行の下には横線を引かない(外枠が担う)', () => {
    expect(horizontals(lines).some((l) => l.y1 === 252)).toBe(false);
  });

  it('列見出しの下に太線(1.2)を表の左端から右端まで引く', () => {
    expect(horizontals(lines).filter((l) => l.y1 === 171)).toEqual([
      { kind: 'line', x1: 40, y1: 171, x2: 540, y2: 171, lineWidth: FRAME, dashed: false },
    ]);
  });

  it('外枠は (40, 141) から幅 500、高さ 252 − 141 = 111 の太線の矩形', () => {
    expect(rectsOf(commands)).toEqual([
      { kind: 'rect', x: 40, y: 141, width: 500, height: 111, lineWidth: FRAME },
    ]);
  });

  it('単位の左(200)・バッチの左(234)・材料列の左(252)に表の上端〜下端の細線', () => {
    for (const x of [200, 234, 252]) {
      expect(verticalsAt(lines, x)).toEqual([
        { kind: 'line', x1: x, y1: 141, x2: x, y2: 252, lineWidth: BLOCK, dashed: false },
      ]);
    }
  });

  it('材料列の区切り i = 1(x = 324): 見出し部分は常に、行の部分は行ごとに引く(行 2 の結合の内側は引かない)', () => {
    // 見出し 141〜171。行は 6 本のうち、行 2(k、列 0〜1 を結合。内側 i = 1)だけ引かない
    const ys = verticalsAt(lines, 324).map((l) => [l.y1, l.y2]);
    expect(ys).toEqual([
      [141, 171], // 見出し
      [171, 184.5], // 行 0
      [184.5, 198], // 行 1
      // 行 2(198〜211.5)は結合の内側
      [211.5, 225], // 行 3(A: 結合の左端の線は引く)
      [225, 238.5], // 行 4
      [238.5, 252], // 行 5
    ]);
  });

  it('骨材の結合セル(行 3: 列 1〜3)の内側の区切り i = 2, 3(x = 396, 468)は行 3 だけ引かない', () => {
    for (const x of [396, 468]) {
      const ys = verticalsAt(lines, x).map((l) => [l.y1, l.y2]);
      expect(ys).toEqual([
        [141, 171],
        [171, 184.5],
        [184.5, 198],
        [198, 211.5],
        // 行 3(211.5〜225)は結合の内側
        [225, 238.5],
        [238.5, 252],
      ]);
    }
  });

  it('線は 横 6(行間 5 + 見出しの下 1)+ 縦(左 3 + 区切り 3 本 × 6)で、点線は 1 本だけ', () => {
    // 区切り: x = 324 は 6 本、x = 396・468 は各 6 本。左の 3 本は各 1 本。横 5 + 1
    expect(lines).toHaveLength(6 + 3 + 6 + 6 + 6);
    expect(lines.filter((l) => l.dashed)).toHaveLength(1);
  });
});

describe('複数ページ', () => {
  // 列 3、同じ id 'k' の 100 行(1 ブロック)。縦の必要 = 100 × 13.5 = 1350、空き = 1134 − 171 = 963
  // → 倍率 max(0.8, 963 / 1350 = 0.7133) = 0.8、行の高さ 10.8。
  // 1 ページ目に置ける行数: 171 + 10.8 n <= 1134.01 → n <= 89.17 → 89 行(行 0〜88)。下端 = 171 + 961.2 = 1132.2
  // 2 ページ目: 行 89〜99 の 11 行。下端 = 171 + 118.8 = 289.8
  const rows = Array.from({ length: 100 }, () => plainRow('k', 3));
  const table = tableOf(3, rows);

  it('1 ページ目: 行の間 88 本はすべて点線、外枠は 141〜1132.2、最後の行の下に線なし', () => {
    const commands = rulesOf(table, 0);
    const lines = linesOf(commands);
    const body = horizontals(lines).filter((l) => l.y1 !== 171);
    expect(body).toHaveLength(88);
    expect(body.every((l) => l.dashed && l.lineWidth === DOTTED)).toBe(true);
    expect(body[0]!.y1).toBeCloseTo(181.8, 6); // 171 + 10.8
    expect(body[87]!.y1).toBeCloseTo(1121.4, 6); // 171 + 10.8 × 88
    const [rect] = rectsOf(commands);
    expect(rect!.height).toBeCloseTo(1132.2 - 141, 6);
    expect(verticalsAt(lines, 200)[0]!.y2).toBeCloseTo(1132.2, 6);
  });

  it('2 ページ目: 先頭行の上に線なし。行の間 10 本、外枠は 141〜289.8。列見出しの下の線はある', () => {
    const commands = rulesOf(table, 1);
    const lines = linesOf(commands);
    const body = horizontals(lines).filter((l) => l.y1 !== 171);
    expect(body).toHaveLength(10);
    expect(body[0]!.y1).toBeCloseTo(181.8, 6);
    expect(body[9]!.y1).toBeCloseTo(279, 6); // 171 + 10.8 × 10 = 279
    expect(horizontals(lines).filter((l) => l.y1 === 171)).toHaveLength(1);
    const [rect] = rectsOf(commands);
    expect(rect!.height).toBeCloseTo(289.8 - 141, 6);
    expect(verticalsAt(lines, 252)[0]!.y2).toBeCloseTo(289.8, 6);
  });

  it('表のないページ(表ページ数以降)は何も返さない', () => {
    expect(rulesOf(table, 2)).toEqual([]);
  });
});

describe('計算式だけのページ', () => {
  it('表ページが 1 つで計算式が次ページに送られるとき、そのページには罫線を返さない', () => {
    // 71 行(縮小なし)で表の下端 = 171 + 958.5 = 1129.5。計算式 14 + 11 × 11 = 135 は入らず次ページ
    const table = tableOf(
      2,
      Array.from({ length: 71 }, () => plainRow('k', 2)),
    );
    const layout = layoutTicket(table, 22);
    expect(layout.pageCount).toBe(2);
    expect(layout.formula?.pageInTicket).toBe(1);
    expect(buildTanniryoRules(table, layout, 1)).toEqual([]);
    expect(buildTanniryoRules(table, layout, 0).length).toBeGreaterThan(0);
  });
});

describe('列数 0・行 0 件', () => {
  it('列 0・行 0: 表の右端 = 252。左の縦線 3 本は 141〜171、見出しの下の線は 40〜252、枠は幅 212 × 高さ 30', () => {
    const commands = rulesOf(tableOf(0, []));
    const lines = linesOf(commands);
    expect(lines).toEqual([
      { kind: 'line', x1: 200, y1: 141, x2: 200, y2: 171, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 234, y1: 141, x2: 234, y2: 171, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 252, y1: 141, x2: 252, y2: 171, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 40, y1: 171, x2: 252, y2: 171, lineWidth: FRAME, dashed: false },
    ]);
    expect(rectsOf(commands)).toEqual([
      { kind: 'rect', x: 40, y: 141, width: 212, height: 30, lineWidth: FRAME },
    ]);
  });

  it('列 0・行 2: 区切りの縦線は無く、左の 3 本は 141〜198(171 + 27)、行間は細線 1 本', () => {
    const lines = linesOf(rulesOf(tableOf(0, [plainRow('c', 0), plainRow('d', 0)])));
    expect(verticalsAt(lines, 252)).toEqual([
      { kind: 'line', x1: 252, y1: 141, x2: 252, y2: 198, lineWidth: BLOCK, dashed: false },
    ]);
    const between = horizontals(lines).filter((l) => l.y1 !== 171);
    expect(between).toEqual([
      { kind: 'line', x1: 40, y1: 184.5, x2: 252, y2: 184.5, lineWidth: BLOCK, dashed: false },
    ]);
  });

  it('列 2・行 0: 区切り(x = 324)は見出し部分だけ引く', () => {
    // 列幅 72 → 区切り i = 1 は 252 + 72 = 324
    const lines = linesOf(rulesOf(tableOf(2, [])));
    expect(verticalsAt(lines, 324)).toEqual([
      { kind: 'line', x1: 324, y1: 141, x2: 324, y2: 171, lineWidth: BLOCK, dashed: false },
    ]);
  });
});

describe('現行の描画と同じ位置になる具体例(骨材の結合を含む 2 列)', () => {
  // 列 2、表の右端 = 252 + 144 = 396。行: m(13.5 × 1)、A(結合しない)、n。
  //   行 0 m:171〜184.5 / 行 1 A:〜198 / 行 2 n:〜211.5
  // 現行: m → A は A の最初の行の上なので太線(184.5)、A → n はブロックが変わるので細線(198)。
  it('線の一覧が現行の DrawKeisen と一致する', () => {
    const table = tableOf(2, [plainRow('m', 2), plainRow('A', 2), plainRow('n', 2)]);
    const commands = rulesOf(table);
    expect(commands).toEqual([
      { kind: 'line', x1: 40, y1: 184.5, x2: 396, y2: 184.5, lineWidth: FRAME, dashed: false },
      { kind: 'line', x1: 40, y1: 198, x2: 396, y2: 198, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 200, y1: 141, x2: 200, y2: 211.5, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 234, y1: 141, x2: 234, y2: 211.5, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 252, y1: 141, x2: 252, y2: 211.5, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 324, y1: 141, x2: 324, y2: 171, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 324, y1: 171, x2: 324, y2: 184.5, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 324, y1: 184.5, x2: 324, y2: 198, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 324, y1: 198, x2: 324, y2: 211.5, lineWidth: BLOCK, dashed: false },
      { kind: 'line', x1: 40, y1: 171, x2: 396, y2: 171, lineWidth: FRAME, dashed: false },
      { kind: 'rect', x: 40, y: 141, width: 356, height: 70.5, lineWidth: FRAME },
    ]);
  });

  it('結合しているのが 1 列だけ(colSpan 1)の骨材行では区切りを引く', () => {
    const table = tableOf(2, [rowOf('A', [cell(), cell({ colSpan: 1 })])]);
    const lines = linesOf(rulesOf(table));
    // 行 0: 171〜184.5。x = 324 に見出し + 行の 2 本
    expect(verticalsAt(lines, 324).map((l) => [l.y1, l.y2])).toEqual([
      [141, 171],
      [171, 184.5],
    ]);
  });
});
