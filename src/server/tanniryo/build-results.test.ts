import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DecimalText } from '@/domain/numeric/decimal';
import { buildPrintTable } from '@/domain/tanniryo/print-table';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { ticketKeyText } from '@/domain/tanniryo/ticket-filter';
import type { TanniryoCondition } from '@/domain/tanniryo/types';
import type { Db } from '@/server/db/connection';
import { seedSampleData } from '@/server/db/seed';
import { readShipDateBounds } from '@/server/db/tanniryo-repo';
import {
  openTempDb,
  seedBin,
  seedContract,
  seedMix,
  seedMixBinAmount,
  seedPlan,
  seedTicket,
  type TempDb,
} from '../../../tests/shukka-fixtures';
import { seedJudgeSettings, seedTicketBatch } from '../../../tests/tanniryo-fixtures';
import { buildResults, type BuildResult } from './build-results';

// buildPrintTable は既定では本物を呼ぶ。例外のテストだけ差し替える
vi.mock('@/domain/tanniryo/print-table', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/domain/tanniryo/print-table')>();
  return { ...actual, buildPrintTable: vi.fn(actual.buildPrintTable) };
});

let temp: TempDb | undefined;
afterEach(() => {
  temp?.cleanup();
  temp = undefined;
});

function open(): TempDb {
  temp = openTempDb();
  return temp;
}

const asText = (value: string): DecimalText => value as DecimalText;

function kijunOf(value: string): TanniryoCondition['kijunByKind'] {
  const text = asText(value);
  return { 1: text, 2: text, 3: text, 4: text, 5: text, 6: text };
}

function makeCondition(overrides: Partial<TanniryoCondition> = {}): TanniryoCondition {
  return {
    shipDateFrom: '2026-12-10',
    shipDateTo: '2026-12-10',
    shipNoFrom: '',
    shipNoTo: '',
    kijunByKind: kijunOf('5'),
    gosaDigits: 1,
    showKijun: false,
    ...overrides,
  };
}

/** サンプルを入れた DB と、その全期間の条件。 */
function openWithSample(overrides: Partial<TanniryoCondition> = {}): {
  db: Db;
  condition: TanniryoCondition;
} {
  const { db } = open();
  seedSampleData(db);
  const bounds = readShipDateBounds(db);
  const condition = makeCondition({
    shipDateFrom: bounds?.min ?? '',
    shipDateTo: bounds?.max ?? '',
    ...overrides,
  });
  return { db, condition };
}

/** 配合 H001・ビン 1(セメント)・ビン 2(細骨材)を入れ、伝票 n 件ぶんの予定と伝票を作る。 */
function openWithTickets(shipNos: readonly number[]): TempDb {
  const opened = open();
  const { db } = opened;
  seedMix(db, { mixNo: 'H001', nominalName: '配合A' });
  seedBin(db, { binNo: 1, materialKind: 1, weighDecimals: 0, binSymbol: 'C' });
  seedBin(db, { binNo: 2, materialKind: 3, weighDecimals: 0, binSymbol: 'S' });
  seedMixBinAmount(db, { mixNo: 'H001', binNo: 1, unitAmount: '300' });
  seedMixBinAmount(db, { mixNo: 'H001', binNo: 2, unitAmount: '800' });
  for (const shipNo of shipNos) {
    const contractCode = `K${String(shipNo)}`;
    seedContract(db, { contractCode, contractorName: `施工者秘密${String(shipNo)}` });
    seedPlan(db, { shipDate: '2026-12-10', shipNo, branchNo: 1, contractCode, mixNo: 'H001' });
    seedTicket(db, { shipDate: '2026-12-10', shipNo, branchNo: 1, contractCode, mixNo: 'H001' });
  }
  return opened;
}

function seedGoodBatch(db: Db, shipNo: number, measured: string): void {
  seedTicketBatch(
    db,
    { shipDate: '2026-12-10', shipNo, branchNo: 1, ticketSeq: 1 },
    {
      batchNo: 1,
      weighTime: '09:00',
      volume: '1.00',
      details: [
        { binNo: 1, setValue: '300', measuredValue: measured },
        { binNo: 2, setValue: '800', measuredValue: '800' },
      ],
    },
  );
}

function ticketsOf(result: BuildResult) {
  if (result.kind !== 'ok') throw new Error('結果が空です');
  return result.tickets;
}

/** 全テーブルの内容(スキーマ名順)。書き込みが無いことの確認に使う。 */
function dumpAllTables(db: Db): string {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all() as { name: string }[];
  const dump = tables.map(({ name }) => ({
    name,
    rows: db.prepare(`SELECT * FROM "${name}"`).all(),
  }));
  return JSON.stringify(dump);
}

describe('buildResults の件数', () => {
  it('範囲に実績が無ければ empty を返す(3.4)', () => {
    const { db } = openWithTickets([1]);
    const result = buildResults(
      db,
      makeCondition({ shipDateFrom: '2026-01-01', shipDateTo: '2026-01-31' }),
    );
    expect(result).toEqual({ kind: 'empty' });
  });

  it('サンプルの 36 伝票がすべて結果に入る(3.1, 3.2)', () => {
    const { db, condition } = openWithSample();
    const tickets = ticketsOf(buildResults(db, condition));
    expect(tickets).toHaveLength(36);
    const calculated = tickets.filter((t) => t.outcome.kind === 'calculated');
    expect(calculated.length).toBeGreaterThan(0);
    for (const entry of calculated) expect(entry.table).not.toBeNull();
  });

  it('伝票は出荷日・出荷No・枝番・伝票No の順に並ぶ', () => {
    const { db, condition } = openWithSample();
    const keys = ticketsOf(buildResults(db, condition)).map(
      (t) => `${t.outcome.header.shipDate}/${ticketKeyText(t.outcome.header)}`,
    );
    expect(keys).toEqual([...keys].sort());
  });
});

describe('buildResults の出荷No の絞り込み', () => {
  it('前方一致の開始・終了で絞り込み、順序を保つ', () => {
    const { db } = openWithTickets([1, 2, 3, 12]);
    const keysFor = (from: string, to: string): string[] =>
      ticketsOf(buildResults(db, makeCondition({ shipNoFrom: from, shipNoTo: to }))).map((t) =>
        ticketKeyText(t.outcome.header),
      );
    expect(keysFor('', '')).toHaveLength(4);
    expect(keysFor('002', '003')).toEqual(['002-01-01', '003-01-01']);
    expect(keysFor('003', '')).toEqual(['003-01-01', '012-01-01']);
    expect(keysFor('', '002')).toEqual(['001-01-01', '002-01-01']);
  });

  it('絞り込みで 0 件になれば empty を返す', () => {
    const { db } = openWithTickets([1]);
    expect(buildResults(db, makeCondition({ shipNoFrom: '500' }))).toEqual({ kind: 'empty' });
  });
});

describe('buildResults の計算できない伝票', () => {
  it('配合なしの伝票は理由つきで表なしになる(4.6)', () => {
    const { db } = openWithTickets([1]);
    db.prepare('UPDATE shipment_tickets SET mix_no = NULL').run();
    const [entry] = ticketsOf(buildResults(db, makeCondition()));
    expect(entry?.table).toBeNull();
    expect(entry?.outcome).toMatchObject({
      kind: 'failed',
      reason: tanniryoMessages.failedMixNotFound,
    });
  });

  it('ビンが 1 件も無い伝票は理由つきで表なしになる(4.6)', () => {
    const { db } = openWithTickets([1]);
    db.prepare('DELETE FROM mix_bin_amounts').run();
    db.prepare('DELETE FROM bins').run();
    const [entry] = ticketsOf(buildResults(db, makeCondition()));
    expect(entry?.table).toBeNull();
    expect(entry?.outcome).toMatchObject({ kind: 'failed', reason: tanniryoMessages.failedNoBins });
  });

  it('不正な数値の 1 伝票だけが失敗し、他は出る。ログは伝票キーと原因だけを 1 件残す(4.6)', () => {
    const { db } = openWithTickets([1, 2, 3]);
    seedGoodBatch(db, 1, '300');
    seedGoodBatch(db, 2, 'abc');
    seedGoodBatch(db, 3, '300');
    const log = vi.fn<(ticketKey: string, error: unknown) => void>();

    const tickets = ticketsOf(buildResults(db, makeCondition(), { logTicketFailure: log }));

    expect(tickets.map((t) => t.outcome.kind)).toEqual(['calculated', 'failed', 'calculated']);
    expect(tickets[1]?.table).toBeNull();
    expect(tickets[1]?.outcome).toMatchObject({ reason: tanniryoMessages.failedUnreadable });
    expect(tickets[0]?.table).not.toBeNull();
    expect(tickets[2]?.table).not.toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
    const [ticketKey, error] = log.mock.calls[0] ?? [];
    expect(ticketKey).toBe('002-01-01');
    expect(error).toBeInstanceOf(Error);
    expect(JSON.stringify([ticketKey, (error as Error).message])).not.toContain('施工者秘密');
  });

  it('表の組み立てが例外を投げた伝票だけが失敗し、ログが 1 回呼ばれ、他は表が出る', async () => {
    const { db } = openWithTickets([1, 2, 3]);
    for (const shipNo of [1, 2, 3]) seedGoodBatch(db, shipNo, '300');
    const actual = await vi.importActual<typeof import('@/domain/tanniryo/print-table')>(
      '@/domain/tanniryo/print-table',
    );
    const mocked = vi.mocked(buildPrintTable);
    mocked.mockImplementation((outcome, options) => {
      if (outcome.header.shipNo === 2) throw new TypeError('table broken');
      return actual.buildPrintTable(outcome, options);
    });
    const log = vi.fn<(ticketKey: string, error: unknown) => void>();
    try {
      const tickets = ticketsOf(buildResults(db, makeCondition(), { logTicketFailure: log }));
      expect(tickets.map((t) => t.outcome.kind)).toEqual(['calculated', 'failed', 'calculated']);
      expect(tickets[1]?.table).toBeNull();
      expect(tickets[1]?.outcome).toMatchObject({ reason: tanniryoMessages.failedUnreadable });
      expect(tickets[0]?.table).not.toBeNull();
      expect(tickets[2]?.table).not.toBeNull();
      expect(log).toHaveBeenCalledTimes(1);
      expect(log.mock.calls[0]?.[0]).toBe('002-01-01');
      expect(log.mock.calls[0]?.[1]).toBeInstanceOf(TypeError);
    } finally {
      mocked.mockImplementation(actual.buildPrintTable);
    }
  });

  it('ログの出力が失敗しても結果は返り、標準エラーに理由だけを出す', async () => {
    const { db } = openWithTickets([1, 2]);
    seedGoodBatch(db, 1, 'abc');
    seedGoodBatch(db, 2, '300');
    const logger = await import('@/server/logging/logger');
    const loggerSpy = vi.spyOn(logger, 'getLogger').mockImplementation(() => {
      throw new RangeError('logger down');
    });
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      const tickets = ticketsOf(buildResults(db, makeCondition()));
      expect(tickets.map((t) => t.outcome.kind)).toEqual(['failed', 'calculated']);
      expect(stderrSpy).toHaveBeenCalledTimes(1);
      expect(String(stderrSpy.mock.calls[0]?.[0])).toContain('RangeError');
    } finally {
      loggerSpy.mockRestore();
      stderrSpy.mockRestore();
    }
  });

  it('既定のログは pino に伝票キーと原因を出し、業務データを含めない', async () => {
    const { db } = openWithTickets([1, 2]);
    seedGoodBatch(db, 1, '300');
    seedGoodBatch(db, 2, 'abc');
    const logger = await import('@/server/logging/logger');
    const errorSpy = vi.fn();
    const loggerSpy = vi
      .spyOn(logger, 'getLogger')
      .mockReturnValue({ error: errorSpy } as unknown as ReturnType<typeof logger.getLogger>);
    try {
      buildResults(db, makeCondition());
    } finally {
      loggerSpy.mockRestore();
    }
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [fields] = errorSpy.mock.calls[0] ?? [];
    expect(fields).toMatchObject({ ticketKey: '002-01-01' });
    expect(fields.err).toBeInstanceOf(Error);
    expect(JSON.stringify(fields)).not.toContain('施工者秘密');
    expect(Object.keys(fields).sort()).toEqual(['err', 'operation', 'ticketKey']);
  });
});

describe('buildResults の判定基準・差の桁', () => {
  function verdictsFor(db: Db, condition: TanniryoCondition): string[] {
    return ticketsOf(buildResults(db, condition)).flatMap((t) =>
      t.outcome.kind === 'calculated' ? [t.outcome.result.verdict] : [],
    );
  }

  it('同じ DB でも条件の基準を変えると合否が変わる(DB の設定値は読まない)', () => {
    const { db, condition } = openWithSample();
    const strict = verdictsFor(db, { ...condition, kijunByKind: kijunOf('0') });
    const loose = verdictsFor(db, { ...condition, kijunByKind: kijunOf('100') });
    expect(strict).toContain('fail');
    expect(loose).not.toContain('fail');
    expect(loose).toContain('pass');
  });

  it('DB の settings に別の基準・差の桁があっても、結果は条件の値だけで決まる', () => {
    const { db, condition } = openWithSample({ kijunByKind: kijunOf('100'), gosaDigits: 2 });
    const baseline = JSON.stringify(buildResults(db, condition));
    seedJudgeSettings(db, {
      kijun: { 1: '0', 2: '0', 3: '0', 4: '0', 5: '0', 6: '0' },
      gosaDigits: '0',
    });
    expect(JSON.stringify(buildResults(db, condition))).toBe(baseline);
    seedJudgeSettings(db, { kijun: { 1: 'abc' }, gosaDigits: 'x' });
    expect(JSON.stringify(buildResults(db, condition))).toBe(baseline);
  });

  it('条件の差の桁が結果に使われる', () => {
    const { db, condition } = openWithSample();
    for (const digits of [0, 2] as const) {
      const tickets = ticketsOf(buildResults(db, { ...condition, gosaDigits: digits }));
      for (const t of tickets) {
        if (t.outcome.kind === 'calculated') expect(t.outcome.result.gosaDigits).toBe(digits);
      }
    }
  });

  it('基準を印字するの指定が表に渡る', () => {
    const { db, condition } = openWithSample();
    const dump = (showKijun: boolean): string =>
      JSON.stringify(ticketsOf(buildResults(db, { ...condition, showKijun })).map((t) => t.table));
    expect(dump(true)).not.toBe(dump(false));
  });
});

describe('buildResults は書き込まない(11.8)', () => {
  it('実行の前後で全テーブルの内容が変わらない(失敗する伝票があっても)', () => {
    const { db, condition } = openWithSample();
    db.prepare('UPDATE batch_records SET measured_value = ? WHERE ship_no = 1').run('abc');
    const before = dumpAllTables(db);
    const result = buildResults(db, condition, { logTicketFailure: () => undefined });
    expect(ticketsOf(result).some((t) => t.outcome.kind === 'failed')).toBe(true);
    expect(dumpAllTables(db)).toBe(before);
  });
});
