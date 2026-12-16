import type { Decimal, DecimalText } from '@/domain/numeric/decimal';
import { formatDecimal } from '@/domain/numeric/format';
import { formatDiff, formatKijun, formatText, formatVerdict } from './print-format';
import type {
  BackwardBatchCell,
  ColumnResult,
  ForwardBatchCell,
  GosaDigits,
  PrintBlock,
  PrintBlockKind,
  PrintCell,
  PrintOptions,
  PrintRow,
  PrintRowId,
  PrintUnit,
  TicketResult,
} from './types';

// 計算結果(TicketResult)を、3 ブロックの印字行にする(要件 10.1〜10.8)。
// cells の添字は TicketResult.columns(使われている列だけ)の並びに対応する。

/** 桁の決め方。引数は列の計量桁。 */
type Digits = (keta: number) => number;

const MIDDLE_DIGITS: Digits = () => 4; // 途中の値(e h i j q r s u)
const KETA_DIGITS: Digits = (keta) => keta; // c d f k n p t v w
const KETA_PLUS_DIGITS: Digits = (keta) => keta + 1; // 〔A〕〔B〕 m
const SURFACE_RATE_DIGITS: Digits = () => 1; // g

const AGGREGATE_KINDS: readonly number[] = [4, 5];

/** 行の中身の作り方。バッチごとの行は batchNo を持つ。 */
type CellsBuilder = (result: TicketResult, batchNo: number) => readonly PrintCell[];

interface RowSpec {
  readonly id: PrintRowId;
  readonly title: string;
  readonly unit: PrintUnit;
  readonly perBatch: boolean;
  readonly cells: CellsBuilder;
}

const blankCell = (): PrintCell => ({ text: '', colSpan: 1, covered: false, failed: false });
const plainCell = (text: string): PrintCell => ({ ...blankCell(), text });
const coveredCell = (): PrintCell => ({ ...blankCell(), covered: true });

/** 指示値 d。出荷指示配合値があればそれ、なければ配合計画値(順算 forward.ts と同じ規則)。空白のみは値なし。 */
function instructedOrPlanned(column: ColumnResult): DecimalText | null {
  const text = column.instructed ?? column.planned;
  return text === null || text.trim() === '' ? null : text;
}

// --- 列単位・バッチごとの行 ----------------------------------------------------

function columnRow(
  pick: (column: ColumnResult) => Decimal | DecimalText | null,
  digits: Digits,
): CellsBuilder {
  return (result) =>
    result.columns.map((c) => {
      const value = pick(c);
      const n = digits(c.keta);
      return plainCell(
        typeof value === 'string' ? formatText(value as DecimalText, n) : formatDecimal(value, n),
      );
    });
}

function forwardBatchRow(key: keyof ForwardBatchCell, digits: Digits): CellsBuilder {
  return (result, batchNo) =>
    result.columns.map((c) =>
      plainCell(formatDecimal(c.forward.batches[batchNo]?.[key] ?? null, digits(c.keta))),
    );
}

function backwardBatchRow(key: keyof BackwardBatchCell, digits: Digits): CellsBuilder {
  return (result, batchNo) =>
    result.columns.map((c) =>
      plainCell(formatDecimal(c.backward.batches[batchNo]?.[key] ?? null, digits(c.keta))),
    );
}

function measuredBatchRow(digits: Digits): CellsBuilder {
  return (result, batchNo) =>
    result.columns.map((c) =>
      plainCell(formatDecimal(c.judge.batches[batchNo]?.n ?? null, digits(c.keta))),
    );
}

// --- 判定の行(骨材は計の値を区分の先頭の列に結合する) -------------------------

interface JudgeValues {
  readonly a: Decimal | null;
  readonly b: Decimal | null;
  readonly diff: Decimal | null;
  readonly pass: boolean | null;
  readonly kijun: DecimalText | null;
}

type JudgeText = (values: JudgeValues, keta: number, gosaDigits: GosaDigits) => PrintCell;

/** 骨材の計の値は、区分内の最初の列に置く。桁は先頭の個別列の計量桁。 */
function judgeRow(toCell: JudgeText): CellsBuilder {
  return (result) =>
    result.columns.map((c, position) => {
      if (!AGGREGATE_KINDS.includes(c.kind)) {
        return toCell(c.judge, c.keta, result.gosaDigits);
      }
      const first = result.columns.findIndex((x) => x.kind === c.kind);
      if (first !== position) return coveredCell();
      const aggregate = result.aggregates.find((a) => a.kind === c.kind);
      if (aggregate === undefined) return blankCell();
      return { ...toCell(aggregate, c.keta, result.gosaDigits), colSpan: aggregate.width };
    });
}

const verdictCell: JudgeText = (v) => ({
  ...plainCell(formatVerdict(v.pass)),
  failed: v.pass === false,
});

// --- 行の定義(要件 10.1〜10.3 の並び) -------------------------------------------

const FORWARD_SPECS: readonly RowSpec[] = [
  spec(
    'c',
    '配合計画値',
    'kg/m3',
    false,
    columnRow((c) => c.planned, KETA_DIGITS),
  ),
  spec('d', '出荷指示配合値', 'kg/m3', false, columnRow(instructedOrPlanned, KETA_DIGITS)),
  spec('e', '容積保証', 'kg/m3', true, forwardBatchRow('e', MIDDLE_DIGITS)),
  spec(
    'f',
    '丸め',
    'kg/m3',
    false,
    columnRow((c) => c.forward.f, KETA_DIGITS),
  ),
  spec('g', '表面水補正(%)', '%', true, forwardBatchRow('g', SURFACE_RATE_DIGITS)),
  spec('h', '表面水補正値', 'kg/m3', true, forwardBatchRow('h', MIDDLE_DIGITS)),
  spec('i', '表面水補正', 'kg/m3', true, forwardBatchRow('i', MIDDLE_DIGITS)),
  spec('j', '容量変更', 'kg', true, forwardBatchRow('j', MIDDLE_DIGITS)),
  spec('k', '設定値', 'kg', true, forwardBatchRow('k', KETA_DIGITS)),
  spec('m', '設定値単位量', 'kg/m3', true, forwardBatchRow('m', KETA_PLUS_DIGITS)),
];

const JUDGE_SPECS: readonly RowSpec[] = [
  spec(
    'A',
    '設定値の単位量〔A〕',
    'kg/m3',
    false,
    judgeRow((v, keta) => plainCell(formatDecimal(v.a, KETA_PLUS_DIGITS(keta)))),
  ),
  spec('n', '計量値', 'kg', true, measuredBatchRow(KETA_DIGITS)),
  spec(
    'p',
    '運搬車1台分計量値計',
    'kg',
    false,
    columnRow((c) => c.judge.measuredTotal, KETA_DIGITS),
  ),
  spec(
    'B',
    '運搬車1台平均単位量〔B〕',
    'kg/m3',
    false,
    judgeRow((v, keta) => plainCell(formatDecimal(v.b, KETA_PLUS_DIGITS(keta)))),
  ),
  spec(
    'diff',
    '差',
    '',
    false,
    judgeRow((v, _keta, gosa) => plainCell(formatDiff(v.diff, gosa))),
  ),
  spec(
    'kijun',
    '合否判定基準',
    '',
    false,
    judgeRow((v) => plainCell(formatKijun(v.kijun))),
  ),
  spec('verdict', '合否判定', '', false, judgeRow(verdictCell)),
];

const BACKWARD_SPECS: readonly RowSpec[] = [
  spec('q', '容量変更', 'kg/m3', true, backwardBatchRow('q', MIDDLE_DIGITS)),
  spec('r', '表面水補正値', 'kg/m3', true, backwardBatchRow('r', MIDDLE_DIGITS)),
  spec('s', '表面水補正', 'kg/m3', true, backwardBatchRow('s', MIDDLE_DIGITS)),
  spec('t', '丸め', 'kg/m3', true, backwardBatchRow('t', KETA_DIGITS)),
  spec('u', '容積保証', 'kg/m3', true, backwardBatchRow('u', MIDDLE_DIGITS)),
  spec('v', '丸め', 'kg/m3', true, backwardBatchRow('v', KETA_DIGITS)),
  spec(
    'w',
    '逆算した配合値',
    'kg/m3',
    false,
    columnRow((c) => c.backward.w, KETA_DIGITS),
  ),
];

function spec(
  id: PrintRowId,
  title: string,
  unit: PrintUnit,
  perBatch: boolean,
  cells: CellsBuilder,
): RowSpec {
  return { id, title, unit, perBatch, cells };
}

// --- 組み立て -------------------------------------------------------------------

function rowsOf(rowSpec: RowSpec, result: TicketResult): readonly PrintRow[] {
  const { id, title, unit } = rowSpec;
  if (!rowSpec.perBatch) {
    return [{ id, title, unit, batchNo: null, cells: rowSpec.cells(result, 0) }];
  }
  return result.batches.map((b) => ({
    id,
    title,
    unit,
    batchNo: b.batchNo,
    cells: rowSpec.cells(result, b.batchNo),
  }));
}

function blockOf(
  kind: PrintBlockKind,
  specs: readonly RowSpec[],
  result: TicketResult,
): PrintBlock {
  return { kind, rows: specs.flatMap((s) => rowsOf(s, result)) };
}

/** 順算・判定・逆算の 3 ブロックにする。基準を印字しない指定では基準の行を除く。 */
export function buildPrintBlocks(
  result: TicketResult,
  options: PrintOptions,
): readonly PrintBlock[] {
  const judgeSpecs = options.showKijun ? JUDGE_SPECS : JUDGE_SPECS.filter((s) => s.id !== 'kijun');
  return [
    blockOf('forward', FORWARD_SPECS, result),
    blockOf('judge', judgeSpecs, result),
    blockOf('backward', BACKWARD_SPECS, result),
  ];
}

/** 3 ブロックの行を、上から順に 1 つの配列にする。 */
export function buildPrintRows(result: TicketResult, options: PrintOptions): readonly PrintRow[] {
  return buildPrintBlocks(result, options).flatMap((b) => b.rows);
}
