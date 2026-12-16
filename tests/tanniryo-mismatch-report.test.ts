/*
 * 単位量計算の特性化テストの「不一致の報告の形」の確認(タスク 6.2、要件 12.4)。
 * 6.1 の比較の補助(tanniryo-compare)に、わざと誤った値を渡した入力を与え、
 * 不一致が「伝票キー・行 ID・列」つきで報告され、失敗メッセージにも出ることを確かめる。
 * 入力は小さな手作りの印字行と別実装の対応表。本番の計算は使わない。
 */
import { describe, expect, it } from 'vitest';
import type {
  ColumnResult,
  PrintCell,
  PrintRow,
  PrintRowId,
  TicketResult,
  TicketVerdict,
  TicketWarning,
} from '@/domain/tanniryo/types';
import {
  compareCells,
  compareTicketResult,
  formatMismatch,
  formatMismatches,
  type CellMismatch,
  type ColumnRef,
  type PrintedRows,
} from './tanniryo-compare';
import { cellKey, type ReferenceResult } from './tanniryo-reference';

const TICKET_KEY = '2026-01-01-7-2-3';
/** 印字行の列: 位置 0 = 列 0(区分 1)、位置 1・2 = 列 4・5(区分 4、骨材 2 列)。 */
const COLUMNS: readonly ColumnRef[] = [
  { index: 0, kind: 1 },
  { index: 4, kind: 4 },
  { index: 5, kind: 4 },
];
/** 失敗メッセージに出ているべき形(伝票キー・行 ID・列)。 */
const LOCATION_PATTERN = /伝票 .* 行 .* 列/;

const plain = (text: string): PrintCell => ({ text, colSpan: 1, covered: false, failed: false });
const covered = (): PrintCell => ({ text: '', colSpan: 1, covered: true, failed: false });
const merged = (text: string, colSpan: number): PrintCell => ({ ...plain(text), colSpan });

const row = (id: PrintRowId, batchNo: number | null, cells: readonly PrintCell[]): PrintRow => ({
  id,
  title: id,
  unit: 'kg',
  batchNo,
  cells,
});

/** 基準の印字行: 区分 1 と骨材 2 列の計画値(c)、バッチ 1 の実測(e)、骨材の計の〔A〕(A)。 */
function basePrinted(): PrintedRows {
  return {
    ticketKey: TICKET_KEY,
    columns: COLUMNS,
    rows: [
      row('c', null, [plain('800'), plain('300'), plain('500')]),
      row('e', 1, [plain('801'), plain('301'), plain('502')]),
      row('A', null, [plain(''), merged('900.0', 2), covered()]),
    ],
  };
}

/** 基準の印字行と一致する別実装の対応表(骨材の計は列 7 に置く)。 */
function baseCells(): Map<string, string> {
  return new Map([
    [cellKey('c', null, 0), '800'],
    [cellKey('c', null, 4), '300'],
    [cellKey('c', null, 5), '500'],
    [cellKey('e', 1, 0), '801'],
    [cellKey('e', 1, 4), '301'],
    [cellKey('e', 1, 5), '502'],
    [cellKey('A', null, 7), '900.0'],
  ]);
}

const reference = (
  cells: ReadonlyMap<string, string>,
  warnings: readonly TicketWarning[] = [],
  verdict: TicketVerdict = 'pass',
): ReferenceResult => ({ cells, warnings, verdict });

/** 印字行の cells のうち 1 つだけ文字を差し替えた、誤った印字行を作る。 */
function withCellText(
  printed: PrintedRows,
  rowId: PrintRowId,
  position: number,
  text: string,
): PrintedRows {
  return {
    ...printed,
    rows: printed.rows.map((r) =>
      r.id === rowId
        ? { ...r, cells: r.cells.map((cell, i) => (i === position ? { ...cell, text } : cell)) }
        : r,
    ),
  };
}

describe('基準の入力は一致する(誤りを入れる前の確認)', () => {
  it('不一致なし: 件数 0 で、報告の文は空文字', () => {
    const outcome = compareCells(basePrinted(), reference(baseCells()));
    expect(outcome.mismatches).toHaveLength(0);
    expect(formatMismatches(outcome.mismatches)).toBe('');
    expect(outcome.rowCount).toBe(3);
    expect(outcome.cellCount).toBe(9);
  });
});

describe('セルの不一致が伝票キー・行 ID・バッチ・列つきで報告される', () => {
  it('(a) 本番の 1 セルの値が違う: 通常の列の行 ID と列で報告する', () => {
    const wrong = withCellText(basePrinted(), 'c', 1, '999');
    const { mismatches } = compareCells(wrong, reference(baseCells()));
    expect(mismatches).toEqual([
      {
        ticketKey: TICKET_KEY,
        rowId: 'c',
        batchNo: null,
        column: 4,
        actual: '999',
        expected: '300',
      },
    ]);
    expect(formatMismatch(mismatches[0] as CellMismatch)).toBe(
      `伝票 ${TICKET_KEY} 行 c 列4: 本番「999」 別実装「300」`,
    );
  });

  it('(a) バッチごとの行は、バッチ番号も報告する', () => {
    const wrong = withCellText(basePrinted(), 'e', 2, '503');
    const { mismatches } = compareCells(wrong, reference(baseCells()));
    expect(mismatches).toHaveLength(1);
    expect(formatMismatch(mismatches[0] as CellMismatch)).toBe(
      `伝票 ${TICKET_KEY} 行 e バッチ1 列5: 本番「503」 別実装「502」`,
    );
  });

  it('(b) 別実装にあって本番に無いセル(不足): 本番は空として報告する', () => {
    const expectedCells = baseCells().set(cellKey('e', 2, 4), '120');
    const { mismatches } = compareCells(basePrinted(), reference(expectedCells));
    expect(mismatches).toHaveLength(1);
    expect(formatMismatch(mismatches[0] as CellMismatch)).toBe(
      `伝票 ${TICKET_KEY} 行 e バッチ2 列4: 本番「」 別実装「120」`,
    );
  });

  it('(c) 本番にあって別実装に無い余分なセル: 別実装は空として報告する', () => {
    const cells = baseCells();
    cells.delete(cellKey('c', null, 0));
    const { mismatches } = compareCells(basePrinted(), reference(cells));
    expect(mismatches).toHaveLength(1);
    expect(formatMismatch(mismatches[0] as CellMismatch)).toBe(
      `伝票 ${TICKET_KEY} 行 c 列0: 本番「800」 別実装「」`,
    );
  });

  it('(d) 骨材の計の値が違う: 計の列座標(列 7)に変換して報告し、個別の列番号では出さない', () => {
    const wrong = withCellText(basePrinted(), 'A', 1, '901.0');
    const { mismatches } = compareCells(wrong, reference(baseCells()));
    expect(mismatches).toHaveLength(1);
    const text = formatMismatch(mismatches[0] as CellMismatch);
    expect(text).toBe(`伝票 ${TICKET_KEY} 行 A 列7: 本番「901.0」 別実装「900.0」`);
    expect(text).not.toMatch(/列[45]:/);
  });
});

describe('複数の不一致と件数', () => {
  it('(e) 複数の不一致は全部報告され、件数が合う', () => {
    const wrong = withCellText(withCellText(basePrinted(), 'c', 1, '999'), 'A', 1, '901.0');
    const expectedCells = baseCells().set(cellKey('e', 2, 4), '120');
    const { mismatches } = compareCells(wrong, reference(expectedCells));
    expect(mismatches).toHaveLength(3);

    const lines = formatMismatches(mismatches).split('\n');
    expect(lines[0]).toBe('不一致 3 件');
    expect(lines).toContain(`伝票 ${TICKET_KEY} 行 c 列4: 本番「999」 別実装「300」`);
    expect(lines).toContain(`伝票 ${TICKET_KEY} 行 A 列7: 本番「901.0」 別実装「900.0」`);
    expect(lines).toContain(`伝票 ${TICKET_KEY} 行 e バッチ2 列4: 本番「」 別実装「120」`);
    expect(lines).toHaveLength(4);
  });

  it('(e) 件数が多いときは先頭 20 件と「ほか N 件」を示す', () => {
    const many = Array.from({ length: 25 }, (_, i): CellMismatch => ({
      ticketKey: TICKET_KEY,
      rowId: 'e',
      batchNo: i + 1,
      column: 0,
      actual: '1',
      expected: '2',
    }));
    const lines = formatMismatches(many).split('\n');
    expect(lines[0]).toBe('不一致 25 件');
    expect(lines.at(-1)).toBe('ほか 5 件');
    expect(lines).toHaveLength(1 + 20 + 1);
    expect(lines[1]).toBe(`伝票 ${TICKET_KEY} 行 e バッチ1 列0: 本番「1」 別実装「2」`);
  });
});

describe('骨材の計の結合の構造(structureMismatches)の不一致が compareCells の報告に出る', () => {
  /** 行 A の位置 position のセルを、cell で上書きした印字行を作る。 */
  const withACell = (position: number, cell: PrintCell): PrintedRows => ({
    ...basePrinted(),
    rows: basePrinted().rows.map((r) =>
      r.id === 'A' ? { ...r, cells: r.cells.map((c, i) => (i === position ? cell : c)) } : r,
    ),
  });
  const report = (printed: PrintedRows): string[] =>
    compareCells(printed, reference(baseCells())).mismatches.map(formatMismatch);

  it('(1) 2 列目に計の値を重複印字: 結合された側の列(列5)で報告する', () => {
    expect(report(withACell(2, plain('900.0')))).toEqual([
      `伝票 ${TICKET_KEY} 行 A 列5: 本番「重複印字「900.0」」 別実装「空欄(先頭の列に結合)」`,
    ]);
  });

  it('(2) 先頭セルの幅が区分の列数と違う: 先頭の列(列4)で幅を報告する', () => {
    expect(report(withACell(1, merged('900.0', 1)))).toEqual([
      `伝票 ${TICKET_KEY} 行 A 列4: 本番「幅 1」 別実装「幅 2」`,
    ]);
  });

  it('(3) 結合された側(covered)に値がある: 列5で報告する', () => {
    expect(report(withACell(2, { ...covered(), text: '900.0' }))).toEqual([
      `伝票 ${TICKET_KEY} 行 A 列5: 本番「結合された側に値「900.0」」 別実装「空欄」`,
    ]);
  });
});

describe('(f) 警告と全体の合否の食い違いは compareTicketResult が報告する', () => {
  const columns = COLUMNS.map((c) => ({
    index: c.index,
    kind: c.kind,
  })) as unknown as readonly ColumnResult[];
  const resultOf = (warnings: readonly TicketWarning[], verdict: TicketVerdict): TicketResult =>
    ({ columns, warnings, verdict }) as unknown as TicketResult;
  const overflow: TicketWarning = { kind: 'overflow', binNo: 3, materialKind: 4 };

  it('警告も合否も食い違う: 行 警告・行 全体の合否として伝票キーつきで出る(列は無し)', () => {
    const outcome = compareTicketResult(
      resultOf([overflow], 'fail'),
      basePrinted().rows,
      TICKET_KEY,
      reference(baseCells(), [], 'pass'),
    );
    expect(outcome.mismatches).toHaveLength(2);
    const lines = formatMismatches(outcome.mismatches).split('\n');
    expect(lines[0]).toBe('不一致 2 件');
    expect(lines[1]).toBe(
      `伝票 ${TICKET_KEY} 行 警告: 本番「${JSON.stringify([overflow])}」 別実装「[]」`,
    );
    expect(lines[2]).toBe(`伝票 ${TICKET_KEY} 行 全体の合否: 本番「"fail"」 別実装「"pass"」`);
  });

  it('セルの不一致と一緒に出ても、セルの分も全部数える', () => {
    const outcome = compareTicketResult(
      resultOf([], 'none'),
      withCellText(basePrinted(), 'c', 0, '1').rows,
      TICKET_KEY,
      reference(baseCells(), [], 'pass'),
    );
    expect(outcome.mismatches.map((m) => m.rowId)).toEqual(['c', '全体の合否']);
  });

  it('(g) 警告も合否もセルも一致なら不一致なし', () => {
    const outcome = compareTicketResult(
      resultOf([overflow], 'pass'),
      basePrinted().rows,
      TICKET_KEY,
      reference(baseCells(), [overflow], 'pass'),
    );
    expect(outcome.mismatches).toHaveLength(0);
    expect(formatMismatches(outcome.mismatches)).toBe('');
  });
});

describe('(h) 一致の確認(expect)が落ちたときのメッセージに伝票キー・行 ID・列が出る', () => {
  it('セルの不一致: toBe("") が落ちるメッセージに伝票キー・行 ID・列が含まれる', () => {
    const wrong = withCellText(basePrinted(), 'c', 1, '999');
    const { mismatches } = compareCells(wrong, reference(baseCells()));
    const assertMatches = (): void => {
      expect(formatMismatches(mismatches)).toBe('');
    };
    expect(assertMatches).toThrow(LOCATION_PATTERN);
    expect(assertMatches).toThrow(TICKET_KEY);
    expect(assertMatches).toThrow(/行 c 列4/);
  });

  it('骨材の計の不一致: 計の列(列 7)がメッセージに出る', () => {
    const wrong = withCellText(basePrinted(), 'A', 1, '901.0');
    const { mismatches } = compareCells(wrong, reference(baseCells()));
    expect(() => {
      expect(formatMismatches(mismatches)).toBe('');
    }).toThrow(/伝票 2026-01-01-7-2-3 行 A 列7/);
  });
});
