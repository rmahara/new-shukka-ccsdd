import { describe, expect, it } from 'vitest';
import { Decimal, type DecimalText } from '@/domain/numeric/decimal';
import { buildPrintBlocks } from './print-rows';
import { buildPrintTable, warningLines } from './print-table';
import type {
  BackwardColumn,
  CalculatedOutcome,
  ColumnIndex,
  ColumnResult,
  ForwardColumn,
  JudgeColumn,
  TicketHeader,
  TicketResult,
  TicketVerdict,
  TicketWarning,
} from './types';

const t = (text: string): DecimalText => text as DecimalText;

// 手で作った結果だけで、ヘッダの書式・列見出し・警告・全体の合否・ブロックの一致を確かめる。期待値は手計算の文字列。

function baseHeader(over: Partial<TicketHeader> = {}): TicketHeader {
  return {
    shipDate: '2026-12-01',
    shipNo: 2,
    branchNo: 1,
    ticketSeq: 3,
    contractorName: '東京建設',
    siteName: '第一現場',
    mixNo: '24-18-20N',
    callName: 'Aスランプ',
    vehicleNo: '1234',
    departureTime: '08:30',
    producedQuantity: t('5.5'),
    volumeFactor: t('1.05'),
    ...over,
  };
}

function column(
  index: ColumnIndex,
  kind: ColumnResult['kind'],
  symbol: string | null,
): ColumnResult {
  const forward: ForwardColumn = { index, f: new Decimal('1.0'), batches: {} };
  const backward: BackwardColumn = { index, w: null, batches: {} };
  const judge: JudgeColumn = {
    index,
    batches: {},
    setTotal: null,
    measuredTotal: null,
    a: null,
    b: null,
    diff: null,
    pass: null,
    kijun: null,
  };
  return {
    index,
    kind,
    binNo: index + 1,
    symbol,
    keta: 1,
    planned: t('300'),
    instructed: null,
    forward,
    backward,
    judge,
  };
}

function baseResult(over: Partial<TicketResult> = {}): TicketResult {
  return {
    columns: [column(0, 1, 'C1'), column(3, 3, null), column(4, 4, 'S1')],
    aggregates: [],
    warnings: [],
    verdict: 'pass',
    gosaDigits: 1,
    batches: [
      { batchNo: 1, weighTime: '08:40', volume: t('2.0') },
      { batchNo: 2, weighTime: null, volume: t('1.5') },
      { batchNo: 3, weighTime: '09:05', volume: t('2.0') },
    ],
    ...over,
  };
}

function outcome(
  header: TicketHeader = baseHeader(),
  result: TicketResult = baseResult(),
): CalculatedOutcome {
  return { kind: 'calculated', header, result };
}

const OPTIONS = { showKijun: true };

describe('buildPrintTable: ヘッダ', () => {
  it('各項目を表示用の文字列にする(製造量 2 桁・容積割増 3 桁・ゼロ埋め)', () => {
    const { header } = buildPrintTable(outcome(), OPTIONS);
    expect(header.shipDate).toBe('2026/12/01');
    expect(header.shipNoBranch).toBe('002-01');
    expect(header.ticketNo).toBe('03');
    expect(header.contractorName).toBe('東京建設');
    expect(header.siteName).toBe('第一現場');
    expect(header.callName).toBe('Aスランプ');
    expect(header.vehicleNo).toBe('1234');
    expect(header.producedQuantity).toBe('5.50');
    expect(header.volumeFactor).toBe('1.050');
    expect(header.mixNo).toBe('24-18-20N');
    expect(header.departureTime).toBe('08:30');
  });

  it('yyyy-MM-dd の形でない出荷日はそのまま出す', () => {
    const { header } = buildPrintTable(outcome(baseHeader({ shipDate: '20261201' })), OPTIONS);
    expect(header.shipDate).toBe('20261201');
  });

  it('伝票No は 2 桁以上でも切らない', () => {
    const { header } = buildPrintTable(
      outcome(baseHeader({ ticketSeq: 123, shipNo: 12, branchNo: 10 })),
      OPTIONS,
    );
    expect(header.ticketNo).toBe('123');
    expect(header.shipNoBranch).toBe('012-10');
  });

  it('値なしの項目は空文字にする', () => {
    const { header } = buildPrintTable(
      outcome(
        baseHeader({
          producedQuantity: null,
          volumeFactor: null,
          mixNo: null,
          departureTime: null,
        }),
      ),
      OPTIONS,
    );
    expect(header.producedQuantity).toBe('');
    expect(header.volumeFactor).toBe('');
    expect(header.mixNo).toBe('');
    expect(header.departureTime).toBe('');
  });

  it('バッチごとの計量時刻を、バッチ番号とともに並べる(空は空文字)', () => {
    const { header } = buildPrintTable(outcome(), OPTIONS);
    expect(header.batchTimes).toEqual([
      { batchNo: 1, weighTime: '08:40' },
      { batchNo: 2, weighTime: '' },
      { batchNo: 3, weighTime: '09:05' },
    ]);
  });

  it('バッチが 0 件なら計量時刻は空の配列', () => {
    const { header } = buildPrintTable(outcome(baseHeader(), baseResult({ batches: [] })), OPTIONS);
    expect(header.batchTimes).toEqual([]);
  });
});

describe('buildPrintTable: 列見出し', () => {
  it('使われている列だけを、材料名とビン記号の 2 段で、結果の列の並びのまま出す', () => {
    const { columns } = buildPrintTable(outcome(), OPTIONS);
    expect(columns).toEqual([
      { index: 0, kind: 1, heading: 'セメント', symbol: 'C1' },
      { index: 3, kind: 3, heading: '水', symbol: '' },
      { index: 4, kind: 4, heading: '細骨材', symbol: 'S1' },
    ]);
  });
});

describe('buildPrintTable: 警告', () => {
  it('警告を結果のまま持つ', () => {
    const warnings: TicketWarning[] = [
      { kind: 'excluded', binNo: 7, reason: 'inactive' },
      { kind: 'overflow', binNo: 9, materialKind: 4 },
    ];
    const table = buildPrintTable(outcome(baseHeader(), baseResult({ warnings })), OPTIONS);
    expect(table.warnings).toEqual(warnings);
  });

  it('文言は warningText で作れる形(対象外・あふれ)', () => {
    const warnings: TicketWarning[] = [
      { kind: 'excluded', binNo: 7, reason: 'inactive' },
      { kind: 'overflow', binNo: 9, materialKind: 4 },
    ];
    const table = buildPrintTable(outcome(baseHeader(), baseResult({ warnings })), OPTIONS);
    expect(warningLines(table)).toEqual([
      'ビン 7 は対象外にしました(使用外)。',
      'ビン 9 は細骨材の列数を超えたため、計算に含めていません。',
    ]);
  });

  it('警告が無ければ空の配列', () => {
    const table = buildPrintTable(outcome(), OPTIONS);
    expect(table.warnings).toEqual([]);
    expect(warningLines(table)).toEqual([]);
  });
});

describe('buildPrintTable: 全体の合否', () => {
  it.each<TicketVerdict>(['fail', 'pass', 'none'])('%s を表に入れる', (verdict) => {
    const table = buildPrintTable(outcome(baseHeader(), baseResult({ verdict })), OPTIONS);
    expect(table.verdict).toBe(verdict);
  });
});

describe('buildPrintTable: ブロック', () => {
  it('buildPrintBlocks の出力と一致する(基準あり・なし)', () => {
    const result = baseResult();
    for (const showKijun of [true, false]) {
      const table = buildPrintTable(outcome(baseHeader(), result), { showKijun });
      expect(table.blocks).toEqual(buildPrintBlocks(result, { showKijun }));
    }
  });

  it('入力を変更しない', () => {
    const o = outcome();
    const before = JSON.stringify(o);
    buildPrintTable(o, OPTIONS);
    expect(JSON.stringify(o)).toBe(before);
  });
});
