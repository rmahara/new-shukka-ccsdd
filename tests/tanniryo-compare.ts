/*
 * 単位量計算の特性化テスト(タスク 6.1)の比較関数。
 * 本番の印字行(1 伝票分)と、別実装(tanniryo-reference)の対応表を、全行・全列で突き合わせ、
 * 不一致を「伝票キー・行 ID・バッチ・列・本番の値・別実装の値」つきで返す。6.2 が単体で呼べるよう export する。
 * 本番の計算ロジックは import しない(型の import type だけ)。
 */
import type {
  ColumnResult,
  PrintRow,
  PrintRowId,
  TicketHeader,
  TicketResult,
} from '@/domain/tanniryo/types';
import { cellKey, type ReferenceResult } from './tanniryo-reference';

/** 骨材の計の値を置く列(細骨材計 7、粗骨材計 11)。別実装と同じ座標にそろえる。 */
const TOTAL_COLUMN: Readonly<Record<number, number>> = { 4: 7, 5: 11 };
/** 骨材の計の値が出る行(個別列には出ない)。 */
const AGGREGATE_ROW_IDS: readonly PrintRowId[] = ['A', 'B', 'diff', 'kijun', 'verdict'];

const TICKET_LEVEL_ROW = {
  warnings: '警告',
  verdict: '全体の合否',
} as const;

export interface CellMismatch {
  readonly ticketKey: string;
  /** 行 ID。伝票全体の項目は '警告'・'全体の合否'。 */
  readonly rowId: string;
  readonly batchNo: number | null;
  /** 列番号(0〜14)。伝票全体の項目は null。 */
  readonly column: number | null;
  readonly actual: string;
  readonly expected: string;
}

export interface CompareStats {
  readonly rowCount: number;
  readonly cellCount: number;
}

export interface CompareOutcome extends CompareStats {
  readonly mismatches: readonly CellMismatch[];
}

export type ColumnRef = Pick<ColumnResult, 'index' | 'kind'>;

export interface PrintedRows {
  readonly ticketKey: string;
  readonly rows: readonly PrintRow[];
  /** 印字行の cells の添字と同じ並びの列(TicketResult.columns)。 */
  readonly columns: readonly ColumnRef[];
}

/** 伝票キー(出荷日-出荷No-枝番-伝票No)。 */
export function ticketKeyOf(header: TicketHeader): string {
  return `${header.shipDate}-${String(header.shipNo)}-${String(header.branchNo)}-${String(header.ticketSeq)}`;
}

function targetColumn(rowId: PrintRowId, column: ColumnRef): number {
  const isAggregateCell = AGGREGATE_ROW_IDS.includes(rowId) && column.kind in TOTAL_COLUMN;
  return isAggregateCell ? (TOTAL_COLUMN[column.kind] ?? column.index) : column.index;
}

/** 本番の印字行を、別実装と同じ「行ID|バッチ|列 → 文字列」の対応表にする(空欄は入れない)。 */
export function printedCells(printed: PrintedRows): Map<string, string> {
  const cells = new Map<string, string>();
  for (const row of printed.rows) {
    row.cells.forEach((cell, position) => {
      const column = printed.columns[position];
      if (column === undefined || cell.covered || cell.text === '') return;
      cells.set(cellKey(row.id, row.batchNo, targetColumn(row.id, column)), cell.text);
    });
  }
  return cells;
}

function parseKey(key: string): Pick<CellMismatch, 'rowId' | 'batchNo' | 'column'> {
  const [rowId = '', batch = '-', column = ''] = key.split('|');
  return { rowId, batchNo: batch === '-' ? null : Number(batch), column: Number(column) };
}

/**
 * 骨材の計の結合(要件 10.8)の構造を調べる。区分内の先頭の列だけが値を持ち、幅(colSpan)は区分の列数と同じで、
 * 2 列目以降は結合された側(covered)か空欄でなければならない。違反は重複印字として報告する。
 */
export function structureMismatches(printed: PrintedRows): readonly CellMismatch[] {
  const found: CellMismatch[] = [];
  const report = (row: PrintRow, column: ColumnRef, actual: string, expected: string): void => {
    found.push({
      ticketKey: printed.ticketKey,
      rowId: row.id,
      batchNo: row.batchNo,
      column: column.index,
      actual,
      expected,
    });
  };
  for (const row of printed.rows) {
    if (!AGGREGATE_ROW_IDS.includes(row.id)) continue;
    for (const kind of Object.keys(TOTAL_COLUMN).map(Number)) {
      const positions = printed.columns.flatMap((c, i) => (c.kind === kind ? [i] : []));
      positions.forEach((position, order) => {
        const cell = row.cells[position];
        const column = printed.columns[position];
        if (cell === undefined || column === undefined) return;
        if (order === 0) {
          if (cell.colSpan !== positions.length) {
            report(row, column, `幅 ${String(cell.colSpan)}`, `幅 ${String(positions.length)}`);
          }
        } else if (cell.text !== '' && !cell.covered) {
          report(row, column, `重複印字「${cell.text}」`, '空欄(先頭の列に結合)');
        } else if (cell.text !== '') {
          report(row, column, `結合された側に値「${cell.text}」`, '空欄');
        }
      });
    }
  }
  return found;
}

/** 印字行の全セルを、別実装の対応表と突き合わせる(警告・全体の合否は見ない)。 */
export function compareCells(printed: PrintedRows, expected: ReferenceResult): CompareOutcome {
  const actual = printedCells(printed);
  const keys = new Set([...actual.keys(), ...expected.cells.keys()]);
  const mismatches: CellMismatch[] = [];
  for (const key of [...keys].sort()) {
    const actualText = actual.get(key) ?? '';
    const expectedText = expected.cells.get(key) ?? '';
    if (actualText !== expectedText) {
      mismatches.push({
        ticketKey: printed.ticketKey,
        ...parseKey(key),
        actual: actualText,
        expected: expectedText,
      });
    }
  }
  return {
    mismatches: [...mismatches, ...structureMismatches(printed)],
    rowCount: printed.rows.length,
    cellCount: printed.rows.reduce((sum, row) => sum + row.cells.length, 0),
  };
}

function ticketLevelMismatch(
  ticketKey: string,
  rowId: string,
  actual: unknown,
  expected: unknown,
): readonly CellMismatch[] {
  const actualText = JSON.stringify(actual);
  const expectedText = JSON.stringify(expected);
  if (actualText === expectedText) return [];
  return [
    { ticketKey, rowId, batchNo: null, column: null, actual: actualText, expected: expectedText },
  ];
}

/** 印字行のセルに加えて、警告と全体の合否も別実装と突き合わせる。 */
export function compareTicketResult(
  result: TicketResult,
  rows: readonly PrintRow[],
  ticketKey: string,
  expected: ReferenceResult,
): CompareOutcome {
  const cells = compareCells({ ticketKey, rows, columns: result.columns }, expected);
  const extra = [
    ...ticketLevelMismatch(
      ticketKey,
      TICKET_LEVEL_ROW.warnings,
      result.warnings,
      expected.warnings,
    ),
    ...ticketLevelMismatch(ticketKey, TICKET_LEVEL_ROW.verdict, result.verdict, expected.verdict),
  ];
  return { ...cells, mismatches: [...cells.mismatches, ...extra] };
}

/** 不一致 1 件を、伝票キー・行 ID・バッチ・列つきの 1 行の文にする。 */
export function formatMismatch(m: CellMismatch): string {
  const batch = m.batchNo === null ? '' : ` バッチ${String(m.batchNo)}`;
  const column = m.column === null ? '' : ` 列${String(m.column)}`;
  return `伝票 ${m.ticketKey} 行 ${m.rowId}${batch}${column}: 本番「${m.actual}」 別実装「${m.expected}」`;
}

const REPORT_LIMIT = 20;

/** 不一致の一覧を失敗メッセージにする。一致なら空文字。多いときは先頭の一部と件数を示す。 */
export function formatMismatches(mismatches: readonly CellMismatch[]): string {
  if (mismatches.length === 0) return '';
  const lines = mismatches.slice(0, REPORT_LIMIT).map(formatMismatch);
  const rest = mismatches.length - lines.length;
  const tail = rest > 0 ? [`ほか ${String(rest)} 件`] : [];
  return [`不一致 ${String(mismatches.length)} 件`, ...lines, ...tail].join('\n');
}
