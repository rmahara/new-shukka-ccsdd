/*
 * 単位量計算の期待値を作る別実装(タスク 1.4)。
 * 仕様の文面(docs/legacy-analysis/03-reports-and-calc.md §1〜3、要件 5〜10、設計の「仕様に無い境界の扱い」)だけから、
 * 本番の計算コードを見ずに一から書く。本番のロジック(src/domain/tanniryo の型以外、numeric、master、server、ui)は
 * import しない。import してよいのは 1.1 の型(import type)と decimal.js だけ。
 *
 * 出力は「行 ID|バッチ番号(なしは '-')|列番号 → 表示用の文字列」の対応表。
 * 値のないセル(空欄)は対応表に入れない。読むときは cellText で、無ければ '' として扱う。
 */
// 本番の Decimal(@/domain/numeric/decimal)を使わないことが、この別実装の独立性の条件のため、直接 import する。
// eslint-disable-next-line no-restricted-imports
import DecimalJs from 'decimal.js';
import type {
  BatchDetailInput,
  BinInfo,
  JudgeSettings,
  PrintRowId,
  TicketInput,
  TicketVerdict,
  TicketWarning,
} from '@/domain/tanniryo/types';

// 丸めは 0 から遠ざかる四捨五入、桁は 28(本番の Decimal とは別に、ここで独自に作る)。
const D = DecimalJs.clone({ precision: 28, rounding: DecimalJs.ROUND_HALF_UP });
type Dec = InstanceType<typeof D>;
type Kind = 1 | 2 | 3 | 4 | 5 | 6;
type AggKind = 4 | 5;

const MID_DIGITS = 4; // 途中の値の小数桁
const KIJUN_MAX_DIGITS = 12;
const HUNDRED = 100;

// 材料区分 → 個別列(03 §2)。計の列は区分 4 → 7、区分 5 → 11。
const KIND_COLUMNS: Readonly<Record<Kind, readonly number[]>> = {
  1: [0],
  2: [1, 2],
  3: [3],
  4: [4, 5, 6],
  5: [8, 9, 10],
  6: [12, 13, 14],
};
const TOTAL_COLUMN: Readonly<Record<AggKind, number>> = { 4: 7, 5: 11 };
const KINDS: readonly Kind[] = [1, 2, 3, 4, 5, 6];

const isAggKind = (kind: Kind): kind is AggKind => kind === 4 || kind === 5;

export interface ReferenceResult {
  readonly cells: ReadonlyMap<string, string>;
  readonly warnings: readonly TicketWarning[];
  readonly verdict: TicketVerdict;
}

export function cellKey(rowId: PrintRowId, batchNo: number | null, colIndex: number): string {
  return `${rowId}|${batchNo ?? '-'}|${colIndex}`;
}

export function cellText(
  result: ReferenceResult,
  rowId: PrintRowId,
  batchNo: number | null,
  colIndex: number,
): string {
  return result.cells.get(cellKey(rowId, batchNo, colIndex)) ?? '';
}

// ---------------------------------------------------------------------------
// 列の割り当て(要件 5)
// ---------------------------------------------------------------------------

interface Col {
  readonly index: number;
  readonly bin: BinInfo;
  readonly kind: Kind;
  readonly keta: number;
  readonly planned: Dec | null; // c
  readonly d: Dec | null; // 指示値(なければ配合計画値)
}

interface Batch {
  readonly no: number;
  readonly n: Dec | null; // 練量(0 より大きいときだけ)
  readonly details: ReadonlyMap<number, BatchDetailInput>;
}

const toDec = (text: string | null | undefined): Dec | null =>
  text === null || text === undefined ? null : new D(text);

const nonNull = <T>(value: T | null): value is T => value !== null;

function candidateBinNos(ticket: TicketInput): number[] {
  const nos = new Set(Object.keys(ticket.plannedAmounts).map(Number));
  for (const batch of ticket.batches) {
    for (const detail of batch.details) {
      if (detail.setValue !== null || detail.measuredValue !== null) nos.add(detail.binNo);
    }
  }
  return [...nos].sort((a, b) => a - b);
}

function exclusionOf(bin: BinInfo | undefined): 'unknown' | 'inactive' | 'invalidKind' | null {
  if (bin === undefined) return 'unknown';
  if (!bin.isActive) return 'inactive';
  if (!KINDS.includes(bin.materialKind as Kind)) return 'invalidKind';
  return null;
}

interface Assignment {
  readonly slots: readonly { readonly index: number; readonly bin: BinInfo; readonly kind: Kind }[];
  readonly warnings: readonly TicketWarning[];
}

function assignColumns(ticket: TicketInput): Assignment {
  const planned = new Set(Object.keys(ticket.plannedAmounts).map(Number));
  const warnings: TicketWarning[] = [];
  const planBins = new Map<Kind, BinInfo[]>(KINDS.map((k) => [k, []]));
  const extraBins = new Map<Kind, BinInfo[]>(KINDS.map((k) => [k, []]));
  for (const binNo of candidateBinNos(ticket)) {
    const bin = ticket.bins.find((b) => b.binNo === binNo);
    const reason = exclusionOf(bin);
    if (reason !== null || bin === undefined) {
      warnings.push({ kind: 'excluded', binNo, reason: reason ?? 'unknown' });
      continue;
    }
    (planned.has(binNo) ? planBins : extraBins).get(bin.materialKind as Kind)?.push(bin);
  }
  const slots: { index: number; bin: BinInfo; kind: Kind }[] = [];
  for (const kind of KINDS) {
    const ordered = [...(planBins.get(kind) ?? []), ...(extraBins.get(kind) ?? [])];
    ordered.forEach((bin, i) => {
      const index = KIND_COLUMNS[kind][i];
      if (index === undefined) {
        warnings.push({ kind: 'overflow', binNo: bin.binNo, materialKind: kind });
      } else {
        slots.push({ index, bin, kind });
      }
    });
  }
  warnings.sort((a, b) => a.binNo - b.binNo);
  return { slots: slots.sort((a, b) => a.index - b.index), warnings };
}

function buildColumns(ticket: TicketInput, slots: Assignment['slots']): Col[] {
  return slots.map(({ index, bin, kind }) => {
    const planned = toDec(ticket.plannedAmounts[bin.binNo]);
    return {
      index,
      bin,
      kind,
      keta: bin.decimals,
      planned,
      d: toDec(ticket.instructedAmounts[bin.binNo]) ?? planned,
    };
  });
}

function buildBatches(ticket: TicketInput): Batch[] {
  return ticket.batches.map((b) => {
    const volume = toDec(b.volume);
    return {
      no: b.batchNo,
      n: volume !== null && volume.gt(0) ? volume : null,
      details: new Map(b.details.map((x) => [x.binNo, x])),
    };
  });
}

const setOf = (col: Col, batch: Batch): Dec | null =>
  toDec(batch.details.get(col.bin.binNo)?.setValue);
const measuredOf = (col: Col, batch: Batch): Dec | null =>
  toDec(batch.details.get(col.bin.binNo)?.measuredValue);
// 表面水率は骨材だけ。空欄の骨材は 0%。骨材以外は null。
const rateOf = (col: Col, batch: Batch): Dec | null =>
  isAggKind(col.kind)
    ? (toDec(batch.details.get(col.bin.binNo)?.surfaceWaterRate) ?? new D(0))
    : null;

function sumOf(values: readonly (Dec | null)[]): Dec | null {
  const present = values.filter(nonNull);
  return present.length === 0 ? null : present.reduce((acc, v) => acc.plus(v));
}

// 表示は、丸めて 0 になった値に符号を付けない(-0.0000 を出さない。差の -0 → 0 と同じ扱い)。
const fx = (value: Dec | null, digits: number): string => {
  if (value === null) return '';
  const rounded = value.toDecimalPlaces(digits);
  return (rounded.isZero() ? new D(0) : rounded).toFixed(digits);
};

// ---------------------------------------------------------------------------
// 順算(要件 7)
// ---------------------------------------------------------------------------

interface Fwd {
  readonly e: Dec | null;
  readonly g: Dec | null;
  readonly h: Dec | null;
  readonly i: Dec | null;
  readonly j: Dec | null;
  readonly k: Dec | null;
  readonly m: Dec | null;
}
const BLANK_FWD: Fwd = { e: null, g: null, h: null, i: null, j: null, k: null, m: null };

/** 容積割増は正の数のときだけ使う。 */
function positiveFactor(ticket: TicketInput): Dec | null {
  const w = toDec(ticket.header.volumeFactor);
  return w !== null && w.gt(0) ? w : null;
}

/** 割る数 w0 = 製造量 × 容積割増。どちらかが空または 0 以下なら null。 */
function divisorOf(ticket: TicketInput): Dec | null {
  const produced = toDec(ticket.header.producedQuantity);
  const factor = toDec(ticket.header.volumeFactor);
  if (produced === null || factor === null || produced.lte(0) || factor.lte(0)) return null;
  return produced.times(factor);
}

function forwardF(col: Col, w: Dec | null): Dec | null {
  if (col.d === null || w === null) return null;
  return col.d.times(w).toDecimalPlaces(col.keta);
}

function waterCorrection(
  cols: readonly Col[],
  batch: Batch,
  fOf: ReadonlyMap<number, Dec | null>,
): Dec {
  let total = new D(0);
  for (const agg of cols.filter((c) => isAggKind(c.kind))) {
    const rate = rateOf(agg, batch) ?? new D(0);
    total = total.plus((fOf.get(agg.index) ?? new D(0)).times(rate).div(HUNDRED));
  }
  return total;
}

function forwardCell(
  col: Col,
  batch: Batch,
  w: Dec | null,
  cols: readonly Col[],
  fOf: ReadonlyMap<number, Dec | null>,
): Fwd {
  const f = fOf.get(col.index) ?? null;
  if (f === null || batch.n === null || w === null || col.d === null) return BLANK_FWD;
  const g = rateOf(col, batch);
  let i: Dec | null = null;
  if (g !== null) i = f.times(g.div(HUNDRED).plus(1));
  else if (col.kind === 3) i = f.minus(waterCorrection(cols, batch, fOf));
  const j = (i ?? f).times(batch.n);
  const k = j.toDecimalPlaces(col.keta);
  return {
    e: col.d.times(w),
    g,
    h: i === null ? null : i.minus(f),
    i,
    j,
    k,
    m: k
      .div(batch.n)
      .div(w)
      .toDecimalPlaces(col.keta + 1),
  };
}

// ---------------------------------------------------------------------------
// 逆算(要件 8)
// ---------------------------------------------------------------------------

interface Bwd {
  readonly q: Dec | null;
  readonly r: Dec | null;
  readonly s: Dec | null;
  readonly t: Dec | null;
  readonly u: Dec | null;
  readonly v: Dec | null;
}
const BLANK_BWD: Bwd = { q: null, r: null, s: null, t: null, u: null, v: null };

function backwardQ(col: Col, batch: Batch): Dec | null {
  const measured = measuredOf(col, batch);
  return measured === null || batch.n === null ? null : measured.div(batch.n);
}

/** 骨材の表面水補正 s = q ÷ (1 + 表面水率/100)。 */
function aggregateS(q: Dec, rate: Dec): Dec {
  return q.div(rate.div(HUNDRED).plus(1));
}

function backwardBatch(
  cols: readonly Col[],
  batch: Batch,
  w: Dec | null,
): ReadonlyMap<number, Bwd> {
  const result = new Map<number, Bwd>();
  const qs = new Map(cols.map((c) => [c.index, backwardQ(c, batch)] as const));
  let delta = new D(0); // 骨材の (q − s) の合計
  for (const c of cols.filter((x) => isAggKind(x.kind))) {
    const q = qs.get(c.index) ?? null;
    if (q !== null) delta = delta.plus(q.minus(aggregateS(q, rateOf(c, batch) ?? new D(0))));
  }
  for (const col of cols) {
    const q = qs.get(col.index) ?? null;
    if (w === null || q === null) {
      result.set(col.index, BLANK_BWD);
      continue;
    }
    let s: Dec | null = null;
    if (isAggKind(col.kind)) s = aggregateS(q, rateOf(col, batch) ?? new D(0));
    else if (col.kind === 3) s = q.plus(delta);
    const t = (s ?? q).toDecimalPlaces(col.keta);
    const u = t.div(w);
    result.set(col.index, {
      q,
      r: s === null ? null : s.minus(q),
      s,
      t,
      u,
      v: u.toDecimalPlaces(col.keta),
    });
  }
  return result;
}

/** w = Round(Σ(v × n) / Σ n, keta)。値のあるバッチだけ。 */
function backwardMean(
  col: Col,
  perBatch: readonly { batch: Batch; cell: Bwd | undefined }[],
): Dec | null {
  let weighted = new D(0);
  let volume = new D(0);
  for (const { batch, cell } of perBatch) {
    if (cell?.v == null || batch.n === null) continue;
    weighted = weighted.plus(cell.v.times(batch.n));
    volume = volume.plus(batch.n);
  }
  return volume.isZero() ? null : weighted.div(volume).toDecimalPlaces(col.keta);
}

// ---------------------------------------------------------------------------
// 判定(要件 9)
// ---------------------------------------------------------------------------

interface Judge {
  readonly setTotal: Dec | null;
  readonly measuredTotal: Dec | null;
  readonly a: Dec | null;
  readonly b: Dec | null;
}

function judgeColumn(col: Col, batches: readonly Batch[], w0: Dec | null): Judge {
  const setTotal = sumOf(batches.map((b) => setOf(col, b)));
  const measuredTotal = sumOf(batches.map((b) => measuredOf(col, b)));
  const divide = (total: Dec | null): Dec | null =>
    total === null || w0 === null ? null : total.div(w0).toDecimalPlaces(col.keta + 1);
  return { setTotal, measuredTotal, a: divide(setTotal), b: divide(measuredTotal) };
}

/** 差(%)。A が空・0、または B が空なら null。-0 は 0。 */
function diffOf(a: Dec | null, b: Dec | null, digits: number): Dec | null {
  if (a === null || b === null || a.isZero()) return null;
  const diff = b.minus(a).div(a).times(HUNDRED).toDecimalPlaces(digits);
  return diff.isZero() ? new D(0) : diff;
}

function formatDiff(diff: Dec | null, digits: number): string {
  if (diff === null) return '';
  const text = diff.toFixed(digits);
  return diff.gt(0) ? `+${text}%` : `${text}%`;
}

function formatKijun(kijun: string): string {
  return `±${new D(kijun).toDecimalPlaces(KIJUN_MAX_DIGITS).toFixed()}%`;
}

function isPass(diff: Dec | null, kijun: string): boolean | null {
  if (diff === null) return null;
  const limit = new D(kijun);
  return diff.gte(limit.neg()) && diff.lte(limit);
}

// ---------------------------------------------------------------------------
// 対応表への書き出し
// ---------------------------------------------------------------------------

type Cells = Map<string, string>;

function put(
  cells: Cells,
  id: PrintRowId,
  batchNo: number | null,
  col: number,
  text: string,
): void {
  if (text !== '') cells.set(cellKey(id, batchNo, col), text);
}

function emitForwardColumn(
  cells: Cells,
  col: Col,
  batches: readonly Batch[],
  fCol: Dec | null,
  cellOf: (batch: Batch) => Fwd,
): void {
  put(cells, 'c', null, col.index, fx(col.planned, col.keta));
  put(cells, 'd', null, col.index, fx(col.d, col.keta));
  put(cells, 'f', null, col.index, fx(fCol, col.keta));
  for (const batch of batches) {
    const cell = cellOf(batch);
    put(cells, 'e', batch.no, col.index, fx(cell.e, MID_DIGITS));
    put(cells, 'g', batch.no, col.index, fx(cell.g, 1));
    put(cells, 'h', batch.no, col.index, fx(cell.h, MID_DIGITS));
    put(cells, 'i', batch.no, col.index, fx(cell.i, MID_DIGITS));
    put(cells, 'j', batch.no, col.index, fx(cell.j, MID_DIGITS));
    put(cells, 'k', batch.no, col.index, fx(cell.k, col.keta));
    put(cells, 'm', batch.no, col.index, fx(cell.m, col.keta + 1));
  }
}

function emitBackwardColumn(
  cells: Cells,
  col: Col,
  perBatch: readonly { batch: Batch; cell: Bwd | undefined }[],
): void {
  for (const { batch, cell } of perBatch) {
    const c = cell ?? BLANK_BWD;
    put(cells, 'q', batch.no, col.index, fx(c.q, MID_DIGITS));
    put(cells, 'r', batch.no, col.index, fx(c.r, MID_DIGITS));
    put(cells, 's', batch.no, col.index, fx(c.s, MID_DIGITS));
    put(cells, 't', batch.no, col.index, fx(c.t, col.keta));
    put(cells, 'u', batch.no, col.index, fx(c.u, MID_DIGITS));
    put(cells, 'v', batch.no, col.index, fx(c.v, col.keta));
  }
  put(cells, 'w', null, col.index, fx(backwardMean(col, perBatch), col.keta));
}

interface JudgeOut {
  readonly a: Dec | null;
  readonly b: Dec | null;
  readonly kind: Kind;
  readonly colIndex: number; // 値を置く列(骨材は計の列)
}

/** 〔A〕〔B〕・差・基準・合否の行を 1 か所に書き、合否(あれば)を返す。 */
function emitJudgeCells(cells: Cells, out: JudgeOut, settings: JudgeSettings): boolean | null {
  const kijun = settings.kijunByKind[out.kind];
  const digits = settings.gosaDigits;
  const diff = diffOf(out.a, out.b, digits);
  const pass = isPass(diff, kijun);
  put(cells, 'diff', null, out.colIndex, formatDiff(diff, digits));
  put(cells, 'kijun', null, out.colIndex, formatKijun(kijun));
  put(cells, 'verdict', null, out.colIndex, pass === null ? '' : pass ? '合格' : '不合格');
  return pass;
}

function overallVerdict(passes: readonly (boolean | null)[]): TicketVerdict {
  if (passes.includes(false)) return 'fail';
  return passes.includes(true) ? 'pass' : 'none';
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------

function emitJudgeColumn(
  cells: Cells,
  col: Col,
  batches: readonly Batch[],
  judge: Judge,
  settings: JudgeSettings,
): boolean | null {
  for (const batch of batches) {
    put(cells, 'n', batch.no, col.index, fx(measuredOf(col, batch), col.keta));
  }
  put(cells, 'p', null, col.index, fx(judge.measuredTotal, col.keta));
  if (isAggKind(col.kind)) return null; // 骨材の個別列は〔A〕〔B〕・判定を印字しない
  put(cells, 'A', null, col.index, fx(judge.a, col.keta + 1));
  put(cells, 'B', null, col.index, fx(judge.b, col.keta + 1));
  return emitJudgeCells(
    cells,
    { a: judge.a, b: judge.b, kind: col.kind, colIndex: col.index },
    settings,
  );
}

function emitAggregate(
  cells: Cells,
  kind: AggKind,
  members: readonly { col: Col; judge: Judge }[],
  settings: JudgeSettings,
): boolean | null {
  const a = sumOf(members.map((m) => m.judge.a));
  const b = sumOf(members.map((m) => m.judge.b));
  const colIndex = TOTAL_COLUMN[kind];
  // 計の列の桁は、区分内の個別列の計量桁+1(区分内で同じ桁である前提。違えば先頭列の桁)
  const digits = (members[0]?.col.keta ?? 0) + 1;
  put(cells, 'A', null, colIndex, fx(a, digits));
  put(cells, 'B', null, colIndex, fx(b, digits));
  return emitJudgeCells(cells, { a, b, kind, colIndex }, settings);
}

/** 1 伝票ぶんの期待値を、仕様の式どおりに計算する。 */
export function calculateReference(ticket: TicketInput, settings: JudgeSettings): ReferenceResult {
  const { slots, warnings } = assignColumns(ticket);
  const cols = buildColumns(ticket, slots);
  const batches = buildBatches(ticket);
  const w = positiveFactor(ticket);
  const w0 = divisorOf(ticket);
  const cells: Cells = new Map();
  const fOf = new Map(cols.map((c) => [c.index, forwardF(c, w)] as const));
  const passes: (boolean | null)[] = [];
  const judges = new Map<number, Judge>();
  const bwdByBatch = batches.map((b) => ({ batch: b, map: backwardBatch(cols, b, w) }));

  for (const col of cols) {
    emitForwardColumn(cells, col, batches, fOf.get(col.index) ?? null, (b) =>
      forwardCell(col, b, w, cols, fOf),
    );
    emitBackwardColumn(
      cells,
      col,
      bwdByBatch.map(({ batch, map }) => ({ batch, cell: map.get(col.index) })),
    );
    const judge = judgeColumn(col, batches, w0);
    judges.set(col.index, judge);
    passes.push(emitJudgeColumn(cells, col, batches, judge, settings));
  }
  for (const kind of [4, 5] as const) {
    const members = cols
      .filter((c) => c.kind === kind)
      .map((col) => ({ col, judge: judges.get(col.index) as Judge }));
    if (members.length > 0) passes.push(emitAggregate(cells, kind, members, settings));
  }
  return { cells, warnings, verdict: overallVerdict(passes) };
}
