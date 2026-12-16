import { describe, expect, it } from 'vitest';
import { Decimal, type DecimalText } from '@/domain/numeric/decimal';
import { buildPrintBlocks, buildPrintRows } from './print-rows';
import type {
  AggregateResult,
  BackwardBatchCell,
  ColumnIndex,
  ColumnResult,
  ForwardBatchCell,
  JudgeColumn,
  PrintRow,
  PrintRowId,
  TicketResult,
} from './types';

const t = (text: string): DecimalText => text as DecimalText;
const d = (text: string | null): Decimal | null => (text === null ? null : new Decimal(text));

// 手で作った TicketResult だけで、行の並び・桁・書式・単位・結合セルを確かめる。期待値はすべて手計算の文字列。
// 列の並び(cells の添字): 0 セメント(桁1)、1 水(桁1)、2 細骨材(桁1)、3 細骨材(桁2)、4 粗骨材(桁0)。
// 細骨材の 2 列は計で結合(幅 2)、粗骨材は 1 列(幅 1)。バッチは 1(練量あり)と 2(練量が使えず全項目空欄)。

type Cell = Readonly<Record<string, string | null>>;

function forwardCell(v: Cell): ForwardBatchCell {
  const p = (k: string): Decimal | null => d(v[k] ?? null);
  return { e: p('e'), g: p('g'), h: p('h'), i: p('i'), j: p('j'), k: p('k'), m: p('m') };
}

function backwardCell(v: Cell): BackwardBatchCell {
  const p = (k: string): Decimal | null => d(v[k] ?? null);
  return { q: p('q'), r: p('r'), s: p('s'), t: p('t'), u: p('u'), v: p('v') };
}

interface ColumnSpec {
  readonly index: ColumnIndex;
  readonly kind: ColumnResult['kind'];
  readonly keta: number;
  readonly planned?: string;
  readonly instructed?: string;
  readonly f?: string;
  readonly w?: string;
  readonly fwd?: Cell;
  readonly bwd?: Cell;
  readonly n?: Readonly<Record<number, string>>;
  readonly total?: string;
  readonly judge?: Partial<JudgeColumn>;
}

function column(s: ColumnSpec): ColumnResult {
  const judgeBatches: Record<number, { n: Decimal | null }> = {};
  for (const [no, n] of Object.entries(s.n ?? {})) judgeBatches[Number(no)] = { n: d(n) };
  return {
    index: s.index,
    kind: s.kind,
    binNo: s.index + 1,
    symbol: null,
    keta: s.keta,
    planned: s.planned === undefined ? null : t(s.planned),
    instructed: s.instructed === undefined ? null : t(s.instructed),
    forward: {
      index: s.index,
      f: d(s.f ?? null),
      batches: { 1: forwardCell(s.fwd ?? {}), 2: forwardCell({}) },
    },
    backward: {
      index: s.index,
      w: d(s.w ?? null),
      batches: { 1: backwardCell(s.bwd ?? {}), 2: backwardCell({}) },
    },
    judge: {
      batches: judgeBatches,
      setTotal: null,
      measuredTotal: d(s.total ?? null),
      a: null,
      b: null,
      diff: null,
      pass: null,
      kijun: null,
      ...s.judge,
      index: s.index,
    },
  };
}

const COLUMNS: readonly ColumnResult[] = [
  column({
    index: 0,
    kind: 1,
    keta: 1,
    planned: '300',
    instructed: '305.55',
    f: '305.6',
    w: '305.55',
    fwd: { e: '305.55555', j: '611.11111', k: '611.1', m: '305.554' },
    bwd: { q: '305.55555', t: '305.6', u: '305.55555', v: '305.55' },
    n: { 1: '611.2', 2: '300.04' },
    total: '911.24',
    judge: { a: d('300.55'), b: d('301.2'), diff: d('0.2'), pass: true, kijun: t('1.50') },
  }),
  column({ index: 3, kind: 3, keta: 1, judge: { kijun: t('2') } }),
  column({
    index: 4,
    kind: 4,
    keta: 1,
    planned: '800',
    instructed: '800',
    f: '800.1',
    w: '800.04',
    fwd: {
      e: '800.12345',
      g: '5',
      h: '40',
      i: '840.12345',
      j: '1680.2469',
      k: '1680.25',
      m: '840.125',
    },
    bwd: { q: '840.12345', r: '-40', s: '800.12345', t: '800.04', u: '800.12345', v: '800.15' },
    n: { 1: '1000.04' },
    total: '1000.04',
    judge: { a: d('799.9'), b: d('799.9') },
  }),
  column({
    index: 5,
    kind: 4,
    keta: 2,
    planned: '400.5',
    f: '400.499',
    w: '400.5',
    fwd: { e: '400.5', g: '0', h: '0', i: '400.5', j: '801', k: '801', m: '400.5' },
    bwd: { q: '801', r: '0', s: '400.5', t: '400.499', u: '400.5', v: '400.5' },
    n: { 1: '500' },
    total: '500',
  }),
  column({
    index: 8,
    kind: 5,
    keta: 0,
    planned: '1000',
    f: '1000.4',
    w: '1000.5',
    fwd: { e: '1000', g: '2.25', h: '22.5', j: '2000', k: '2045', m: '1022.5' },
    bwd: { q: '2045', t: '2045.4', u: '1000', v: '1000.5' },
    n: { 1: '1000.6' },
    total: '1000.6',
  }),
];

const AGGREGATES: readonly AggregateResult[] = [
  {
    kind: 4,
    a: d('800.123'),
    b: d('790.1'),
    diff: d('-1.2'),
    pass: false,
    kijun: t('1'),
    width: 2,
  },
  { kind: 5, a: d('0.004'), b: d('-0.04'), diff: d('0'), pass: true, kijun: t('1'), width: 1 },
];

function ticketResult(overrides: Partial<TicketResult> = {}): TicketResult {
  return {
    columns: COLUMNS,
    aggregates: AGGREGATES,
    warnings: [],
    verdict: 'fail',
    gosaDigits: 1,
    batches: [
      { batchNo: 1, weighTime: null, volume: t('2') },
      { batchNo: 2, weighTime: null, volume: null },
    ],
    ...overrides,
  };
}

const WITH_KIJUN = { showKijun: true } as const;

function rowOf(rows: readonly PrintRow[], id: PrintRowId, batchNo: number | null = null): PrintRow {
  const found = rows.find((r) => r.id === id && r.batchNo === batchNo);
  if (found === undefined) throw new Error(`行 ${id}/${String(batchNo)} がありません。`);
  return found;
}

function texts(id: PrintRowId, batchNo: number | null = null): readonly string[] {
  return rowOf(buildPrintRows(ticketResult(), WITH_KIJUN), id, batchNo).cells.map((c) => c.text);
}

describe('buildPrintRows の行の並び(10.1〜10.3)', () => {
  it('3 ブロックの順で、バッチごとの行はバッチ番号の昇順に 1 バッチ 1 行', () => {
    const blocks = buildPrintBlocks(ticketResult(), WITH_KIJUN);
    const label = (r: PrintRow): string => (r.batchNo === null ? r.id : `${r.id}${r.batchNo}`);
    expect(blocks.map((b) => b.kind)).toEqual(['forward', 'judge', 'backward']);
    expect(blocks[0]?.rows.map(label)).toEqual(
      'c d e1 e2 f g1 g2 h1 h2 i1 i2 j1 j2 k1 k2 m1 m2'.split(' '),
    );
    expect(blocks[1]?.rows.map(label)).toEqual('A n1 n2 p B diff kijun verdict'.split(' '));
    expect(blocks[2]?.rows.map(label)).toEqual('q1 q2 r1 r2 s1 s2 t1 t2 u1 u2 v1 v2 w'.split(' '));
  });

  it('buildPrintRows は 3 ブロックの行を上から順に 1 つにする', () => {
    const rows = buildPrintRows(ticketResult(), WITH_KIJUN);
    const blocks = buildPrintBlocks(ticketResult(), WITH_KIJUN);
    expect(rows).toEqual(blocks.flatMap((b) => b.rows));
  });

  it('行の cells は使われている列と同じ長さ', () => {
    for (const row of buildPrintRows(ticketResult(), WITH_KIJUN)) {
      expect(row.cells).toHaveLength(5);
    }
  });

  it('基準を印字しない指定では基準の行だけを除く(10.4)', () => {
    const ids = buildPrintRows(ticketResult(), { showKijun: false }).map((r) => r.id);
    expect(ids).not.toContain('kijun');
    expect(ids).toContain('verdict');
    expect(ids).toContain('diff');
  });

  it('バッチが 0 件ならバッチごとの行を出さない', () => {
    const rows = buildPrintRows(ticketResult({ batches: [] }), WITH_KIJUN);
    expect(rows.map((r) => r.id).join(' ')).toBe('c d f A p B diff kijun verdict w');
    expect(rows.every((r) => r.batchNo === null)).toBe(true);
  });
});

describe('単位(10.7)', () => {
  it('単位量の行は kg/m3、バッチ量の行は kg、率の行は %', () => {
    const rows = buildPrintRows(ticketResult(), WITH_KIJUN);
    const unitOf = (id: string): string => rows.find((r) => r.id === id)?.unit ?? '?';
    expect(
      ['c', 'd', 'e', 'f', 'h', 'i', 'm', 'A', 'B', 'q', 'r', 's', 't', 'u', 'v', 'w'].map(unitOf),
    ).toEqual(Array<string>(16).fill('kg/m3'));
    expect(['j', 'k', 'n', 'p'].map(unitOf)).toEqual(['kg', 'kg', 'kg', 'kg']);
    expect(unitOf('g')).toBe('%');
    expect(['diff', 'kijun', 'verdict'].map(unitOf)).toEqual(['', '', '']);
  });
});

describe('順算の桁と書式(10.5)', () => {
  it('c d f は列の計量桁、値なしは空文字', () => {
    expect(texts('c')).toEqual(['300.0', '', '800.0', '400.50', '1000']);
    expect(texts('d')).toEqual(['305.6', '', '800.0', '400.50', '1000']);
    expect(texts('f')).toEqual(['305.6', '', '800.1', '400.50', '1000']);
  });

  it('d は指示値を優先し、指示値なしは計画値、どちらも無ければ空欄', () => {
    // 列 0: 指示 305.55 が計画 300 より優先。列 2: 同値。列 3・4: 計画値だけ。列 1: どちらも無し
    expect(texts('d')).toEqual(['305.6', '', '800.0', '400.50', '1000']);
  });

  it('d の指示値が空白だけなら、forward.ts と同じく値なし', () => {
    const blank: ColumnResult = { ...(COLUMNS[0] as ColumnResult), instructed: t('  ') };
    const rows = buildPrintRows(ticketResult({ columns: [blank] }), WITH_KIJUN);
    expect(rowOf(rows, 'd').cells.map((c) => c.text)).toEqual(['']);
  });

  it('途中の値(e h i j)は 4 桁', () => {
    expect(texts('e', 1)).toEqual(['305.5556', '', '800.1235', '400.5000', '1000.0000']);
    expect(texts('h', 1)).toEqual(['', '', '40.0000', '0.0000', '22.5000']);
    expect(texts('i', 1)).toEqual(['', '', '840.1235', '400.5000', '']);
    expect(texts('j', 1)).toEqual(['611.1111', '', '1680.2469', '801.0000', '2000.0000']);
  });

  it('k は計量桁、m は計量桁+1 桁、g は 1 桁で % を付けない', () => {
    expect(texts('k', 1)).toEqual(['611.1', '', '1680.3', '801.00', '2045']);
    expect(texts('m', 1)).toEqual(['305.55', '', '840.13', '400.500', '1022.5']);
    expect(texts('g', 1)).toEqual(['', '', '5.0', '0.0', '2.3']);
  });

  it('練量が使えないバッチの行は e も含めてすべて空欄', () => {
    for (const id of ['e', 'g', 'h', 'i', 'j', 'k', 'm'] as const) {
      expect(texts(id, 2)).toEqual(['', '', '', '', '']);
    }
  });
});

describe('逆算の桁と書式(10.5)', () => {
  it('q r s u は 4 桁、t v w は計量桁', () => {
    expect(texts('q', 1)).toEqual(['305.5556', '', '840.1235', '801.0000', '2045.0000']);
    expect(texts('r', 1)).toEqual(['', '', '-40.0000', '0.0000', '']);
    expect(texts('s', 1)).toEqual(['', '', '800.1235', '400.5000', '']);
    expect(texts('u', 1)).toEqual(['305.5556', '', '800.1235', '400.5000', '1000.0000']);
    expect(texts('t', 1)).toEqual(['305.6', '', '800.0', '400.50', '2045']);
    expect(texts('v', 1)).toEqual(['305.6', '', '800.2', '400.50', '1001']);
    expect(texts('w')).toEqual(['305.6', '', '800.0', '400.50', '1001']);
    expect(texts('q', 2)).toEqual(['', '', '', '', '']);
  });
});

describe('判定の桁と書式(10.5、10.6)', () => {
  it('n p は計量桁', () => {
    expect(texts('n', 1)).toEqual(['611.2', '', '1000.0', '500.00', '1001']);
    expect(texts('n', 2)).toEqual(['300.0', '', '', '', '']);
    expect(texts('p')).toEqual(['911.2', '', '1000.0', '500.00', '1001']);
  });

  it('〔A〕〔B〕は計量桁+1 桁。骨材は先頭の個別列の桁で、丸めて 0 の負の値も符号なし', () => {
    expect(texts('A')).toEqual(['300.55', '', '800.12', '', '0.0']);
    expect(texts('B')).toEqual(['301.20', '', '790.10', '', '0.0']);
  });

  it('差は符号つきで差の桁、基準は ± と末尾の 0 を除いた値、合否は文字', () => {
    expect(texts('diff')).toEqual(['+0.2%', '', '-1.2%', '', '0.0%']);
    expect(texts('kijun')).toEqual(['±1.5%', '±2%', '±1%', '', '±1%']);
    expect(texts('verdict')).toEqual(['合格', '', '不合格', '', '合格']);
  });

  it('差の桁 0 では丸めて 0 の差(0.2)も符号なしの 0% になる', () => {
    const rows = buildPrintRows(ticketResult({ gosaDigits: 0 }), WITH_KIJUN);
    expect(rowOf(rows, 'diff').cells.map((c) => c.text)).toEqual(['0%', '', '-1%', '', '0%']);
  });
});

describe('骨材の結合セル(10.8)と不合格の印', () => {
  it('区分内の先頭の列に計の値を入れて幅で結合し、他の列は結合された側にする', () => {
    const rows = buildPrintRows(ticketResult(), WITH_KIJUN);
    for (const id of ['A', 'B', 'diff', 'kijun', 'verdict'] as const) {
      const cells = rowOf(rows, id).cells;
      expect(cells[2]).toMatchObject({ colSpan: 2, covered: false });
      expect(cells[3]).toMatchObject({ text: '', colSpan: 1, covered: true });
    }
  });

  it('列が 1 つの区分は幅 1 で結合しない', () => {
    const cell = rowOf(buildPrintRows(ticketResult(), WITH_KIJUN), 'diff').cells[4];
    expect(cell).toMatchObject({ text: '0.0%', colSpan: 1, covered: false });
  });

  it('骨材以外の列は幅 1 で結合しない', () => {
    const cells = rowOf(buildPrintRows(ticketResult(), WITH_KIJUN), 'verdict').cells;
    expect(cells[0]).toMatchObject({ colSpan: 1, covered: false });
    expect(cells[1]).toMatchObject({ colSpan: 1, covered: false });
  });

  it('不合格のセルだけに failed の印を付ける', () => {
    const rows = buildPrintRows(ticketResult(), WITH_KIJUN);
    expect(rowOf(rows, 'verdict').cells.map((c) => c.failed)).toEqual([
      false,
      false,
      true,
      false,
      false,
    ]);
    expect(
      rows.filter((r) => r.id !== 'verdict').every((r) => r.cells.every((c) => !c.failed)),
    ).toBe(true);
  });

  it('骨材の個別列の〔A〕〔B〕(799.9)は出さず、計の値(800.12 / 790.10)を出す', () => {
    const rows = buildPrintRows(ticketResult(), WITH_KIJUN);
    expect(rowOf(rows, 'A').cells[2]?.text).toBe('800.12');
    expect(rowOf(rows, 'B').cells[2]?.text).toBe('790.10');
    expect(rowOf(rows, 'A').cells[3]?.text).toBe('');
  });

  it('骨材がない伝票では結合セルを作らない', () => {
    const only = ticketResult({ columns: [COLUMNS[0] as ColumnResult], aggregates: [] });
    const rows = buildPrintRows(only, WITH_KIJUN);
    expect(rowOf(rows, 'A').cells).toEqual([
      { text: '300.55', colSpan: 1, covered: false, failed: false },
    ]);
  });
});
