import { describe, expect, it } from 'vitest';
import { Decimal, type DecimalText } from '@/domain/numeric/decimal';
import type { MaterialKind } from '@/domain/settings/keys';
import {
  AGGREGATE_COLUMN_INDEX,
  COLUMN_COUNT,
  COLUMN_KINDS,
  CONDITION_FIELD_KEYS,
  KIJUN_FIELD_KEYS,
  type BuildResult,
  type ColumnPlan,
  type ColumnResult,
  type JudgeSettings,
  type PrintTable,
  type TanniryoCondition,
  type TicketResultEntry,
  type TicketInput,
  type TicketOutcome,
  type TicketResult,
} from '@/domain/tanniryo/types';

const dt = (text: string): DecimalText => text as DecimalText;

const KIND_ALL: readonly MaterialKind[] = [1, 2, 3, 4, 5, 6];

const sampleInput = {
  header: {
    shipDate: '2026-12-01',
    shipNo: 2,
    branchNo: 1,
    ticketSeq: 3,
    contractorName: '施工者',
    siteName: '現場',
    mixNo: '24-18-20',
    callName: '呼び方',
    vehicleNo: '1234',
    departureTime: '08:30',
    producedQuantity: dt('4.50'),
    volumeFactor: dt('1.000'),
  },
  bins: [{ binNo: 1, materialKind: 1, symbol: 'C', decimals: 0, isActive: true }],
  plannedAmounts: { 1: dt('300') },
  instructedAmounts: {},
  batches: [
    {
      batchNo: 1,
      weighTime: '08:20',
      volume: dt('2.25'),
      details: [{ binNo: 1, setValue: dt('675'), measuredValue: null, surfaceWaterRate: null }],
    },
  ],
} satisfies TicketInput;

const emptyForwardColumn = { index: 0, f: null, batches: {} } as const;
const emptyBackwardColumn = { index: 0, w: null, batches: {} } as const;
const emptyJudgeColumn = {
  index: 0,
  batches: {},
  setTotal: null,
  measuredTotal: null,
  a: null,
  b: new Decimal('300.5'),
  diff: null,
  pass: null,
  kijun: dt('1'),
} as const;

const sampleColumn: ColumnResult = {
  index: 0,
  kind: 1,
  binNo: 1,
  symbol: 'C',
  keta: 0,
  planned: dt('300'),
  instructed: null,
  forward: emptyForwardColumn,
  backward: emptyBackwardColumn,
  judge: emptyJudgeColumn,
};

const sampleResult: TicketResult = {
  columns: [sampleColumn],
  aggregates: [
    { kind: 4, a: null, b: null, diff: null, pass: null, kijun: dt('2'), width: 3 },
    { kind: 5, a: null, b: null, diff: null, pass: null, kijun: dt('2'), width: 3 },
  ],
  warnings: [
    { kind: 'excluded', binNo: 9, reason: 'inactive' },
    { kind: 'overflow', binNo: 10, materialKind: 4 },
  ],
  verdict: 'none',
  gosaDigits: 1,
  batches: [{ batchNo: 1, weighTime: '08:20', volume: dt('2.25') }],
};

describe('列の並びの定数', () => {
  it('列数は 15 で、計の列(細骨材計・粗骨材計)は 7 と 11 である', () => {
    expect(COLUMN_COUNT).toBe(15);
    expect(COLUMN_KINDS).toHaveLength(COLUMN_COUNT);
    expect(AGGREGATE_COLUMN_INDEX).toEqual({ 4: 7, 5: 11 });
  });

  it('区分ごとの列数は セメント1・混和材2・水1・細骨材3(+計)・粗骨材3(+計)・混和剤3 である', () => {
    const countOf = (kind: MaterialKind): number => COLUMN_KINDS.filter((k) => k === kind).length;
    expect(KIND_ALL.map(countOf)).toEqual([1, 2, 1, 4, 4, 3]);
    expect(COLUMN_KINDS[AGGREGATE_COLUMN_INDEX[4]]).toBe(4);
    expect(COLUMN_KINDS[AGGREGATE_COLUMN_INDEX[5]]).toBe(5);
  });
});

describe('出力条件の項目キー', () => {
  it('基準 6 区分のキーは kijun1〜kijun6 である', () => {
    expect(KIJUN_FIELD_KEYS).toEqual(['kijun1', 'kijun2', 'kijun3', 'kijun4', 'kijun5', 'kijun6']);
  });

  it('項目別エラーのキーは仕様の 4 項目 + 基準 6 区分 + 差の桁である', () => {
    expect(CONDITION_FIELD_KEYS).toEqual([
      'shipDateFrom',
      'shipDateTo',
      'shipNoFrom',
      'shipNoTo',
      'kijun1',
      'kijun2',
      'kijun3',
      'kijun4',
      'kijun5',
      'kijun6',
      'gosaDigits',
    ]);
  });
});

describe('型が仕様どおりに組み立てられる', () => {
  it('伝票の入力・判定設定・条件を型注釈つきで作れる', () => {
    const settings: JudgeSettings = {
      kijunByKind: { 1: dt('1'), 2: dt('2'), 3: dt('1'), 4: dt('2'), 5: dt('2'), 6: dt('3') },
      gosaDigits: 1,
    };
    const condition: TanniryoCondition = {
      shipDateFrom: '2026-12-01',
      shipDateTo: '2026-12-31',
      shipNoFrom: '',
      shipNoTo: '002',
      kijunByKind: settings.kijunByKind,
      gosaDigits: settings.gosaDigits,
      showKijun: true,
    };
    expect(sampleInput.batches[0]?.details).toHaveLength(1);
    expect(condition.kijunByKind[6]).toBe('3');
  });

  it('列の割り当て・結果・計算できない伝票を表せる', () => {
    const plan: ColumnPlan = {
      slots: [sampleInput.bins[0], ...Array(14).fill(null)],
      warnings: [],
    };
    const calculated: TicketOutcome = {
      kind: 'calculated',
      header: sampleInput.header,
      result: sampleResult,
    };
    const failed: TicketOutcome = {
      kind: 'failed',
      header: sampleInput.header,
      reason: '配合が見つかりません。',
    };
    expect(plan.slots).toHaveLength(COLUMN_COUNT);
    expect(calculated.kind).toBe('calculated');
    expect(failed.kind).toBe('failed');
  });

  it('印字行の表を型注釈つきで作れる(結合セル・不合格・警告・全体の合否)', () => {
    const table: PrintTable = {
      header: {
        shipDate: '2026/12/01',
        shipNoBranch: '002-01',
        ticketNo: '03',
        contractorName: '施工者',
        siteName: '現場',
        callName: '呼び方',
        vehicleNo: '1234',
        producedQuantity: '4.50',
        volumeFactor: '1.000',
        mixNo: '24-18-20',
        departureTime: '08:30',
        batchTimes: [{ batchNo: 1, weighTime: '08:20' }],
      },
      columns: [{ index: 0, kind: 1, heading: 'セメント', symbol: 'C' }],
      blocks: [
        {
          kind: 'judge',
          rows: [
            {
              id: 'verdict',
              title: '合否判定',
              unit: '',
              batchNo: null,
              cells: [
                { text: '不合格', colSpan: 2, covered: false, failed: true },
                { text: '', colSpan: 1, covered: true, failed: false },
              ],
            },
          ],
        },
      ],
      warnings: sampleResult.warnings,
      verdict: 'fail',
    };
    expect(table.blocks[0]?.rows[0]?.cells).toHaveLength(2);
    expect(table.verdict).toBe('fail');
  });
});

describe('結果の集合の型', () => {
  it('該当なしと、伝票ごとの結果(計算できない伝票は表なし)を表せる', () => {
    const empty: BuildResult = { kind: 'empty' };
    const failed: TicketOutcome = {
      kind: 'failed',
      header: sampleInput.header,
      reason: '理由',
    };
    const entry: TicketResultEntry = { outcome: failed, table: null };
    const ok: BuildResult = { kind: 'ok', tickets: [entry] };
    expect(empty.kind).toBe('empty');
    expect(ok.kind === 'ok' && ok.tickets[0]?.table).toBeNull();
  });
});
