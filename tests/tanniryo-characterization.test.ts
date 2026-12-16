/*
 * 単位量計算の特性化テスト(タスク 6.1、要件 12.1・12.2)。
 * (a) サンプル全伝票を、SQL から独立に組んだ入力にし、本番(calculateTicket + 印字行)と別実装を全行・全列で突き合わせる
 * (b) 数値を直接書いた固定ケース(別実装ではなく、仕様の式で手計算した値)
 */
import { afterEach, describe, expect, it } from 'vitest';
import { calculateTicket } from '@/domain/tanniryo/calculate';
import { buildPrintRows } from '@/domain/tanniryo/print-rows';
import type {
  BatchInput,
  BinInfo,
  CalculatedOutcome,
  GosaDigits,
  JudgeSettings,
  TicketInput,
  TicketWarning,
} from '@/domain/tanniryo/types';
import { seedSampleData } from '@/server/db/seed';
import {
  compareTicketResult,
  formatMismatches,
  printedCells,
  ticketKeyOf,
  type CompareOutcome,
} from './tanniryo-compare';
import { buildIndependentTicketInputs, seedJudgeSettings } from './tanniryo-fixtures';
import { calculateReference } from './tanniryo-reference';
import { openTempDb, type TempDb } from './shukka-fixtures';

type DecimalText = NonNullable<TicketInput['header']['volumeFactor']>;
const dt = (text: string): DecimalText => text as DecimalText;
const dtOrNull = (text: string | null): DecimalText | null => (text === null ? null : dt(text));

function settingsOf(kijun: readonly string[], gosaDigits: GosaDigits): JudgeSettings {
  const at = (i: number): DecimalText => dt(kijun[i] ?? '0');
  return {
    kijunByKind: { 1: at(0), 2: at(1), 3: at(2), 4: at(3), 5: at(4), 6: at(5) },
    gosaDigits,
  };
}

function calculated(input: TicketInput, settings: JudgeSettings): CalculatedOutcome {
  const outcome = calculateTicket(input, settings);
  if (outcome.kind !== 'calculated') throw new Error(`計算できません: ${outcome.reason}`);
  return outcome;
}

/** 本番の計算と印字行(基準あり)を、別実装と突き合わせる。 */
function compareWithReference(input: TicketInput, settings: JudgeSettings): CompareOutcome {
  const { result } = calculated(input, settings);
  const rows = buildPrintRows(result, { showKijun: true });
  const expected = calculateReference(input, settings);
  return compareTicketResult(result, rows, ticketKeyOf(input.header), expected);
}

// ---------------------------------------------------------------------------
// (a) サンプル全伝票
// ---------------------------------------------------------------------------

let temp: TempDb | undefined;
afterEach(() => {
  temp?.cleanup();
  temp = undefined;
});

const SAMPLE_TICKETS = 36;

const SAMPLE_SETTINGS: readonly { readonly name: string; readonly settings: JudgeSettings }[] = [
  { name: '設定どおり(基準 1・差の桁 2)', settings: settingsOf(['1', '1', '1', '1', '1', '1'], 2) },
  { name: '基準 0・差の桁 0', settings: settingsOf(['0', '0', '0', '0', '0', '0'], 0) },
  {
    name: '基準が区分ごとに違う・差の桁 1',
    settings: settingsOf(['0.5', '1', '1.5', '2', '0.25', '3'], 1),
  },
  {
    name: '基準が非常に小さい・差の桁 2',
    settings: settingsOf(['0.01', '0.01', '0.01', '0.01', '0.01', '0.01'], 2),
  },
];

function openSampleInputs(settings: JudgeSettings): readonly TicketInput[] {
  temp = openTempDb();
  seedSampleData(temp.db);
  seedJudgeSettings(temp.db, {
    kijun: settings.kijunByKind,
    gosaDigits: String(settings.gosaDigits),
  });
  return buildIndependentTicketInputs(temp.db);
}

describe('サンプル全伝票が別実装の期待値と一致する(12.1)', () => {
  for (const { name, settings } of SAMPLE_SETTINGS) {
    it(`${name}: 36 伝票の全行・全列が一致する`, () => {
      const inputs = openSampleInputs(settings);
      expect(inputs).toHaveLength(SAMPLE_TICKETS);

      let rows = 0;
      let cells = 0;
      const mismatches = inputs.flatMap((input) => {
        const outcome = compareWithReference(input, settings);
        rows += outcome.rowCount;
        cells += outcome.cellCount;
        return outcome.mismatches;
      });

      expect(rows).toBeGreaterThan(0);
      expect(cells).toBeGreaterThan(0);
      expect(formatMismatches(mismatches)).toBe('');
    });
  }

  it('空で通らない: 印字されたセルと、不合格・合格の両方が実際にある', () => {
    const settings = settingsOf(['1', '1', '1', '1', '1', '1'], 2);
    const inputs = openSampleInputs(settings);
    const verdicts = new Set<string>();
    let printed = 0;
    for (const input of inputs) {
      const { result } = calculated(input, settings);
      verdicts.add(result.verdict);
      printed += printedCells({
        ticketKey: ticketKeyOf(input.header),
        rows: buildPrintRows(result, { showKijun: true }),
        columns: result.columns,
      }).size;
    }
    expect(printed).toBeGreaterThan(SAMPLE_TICKETS);
    expect([...verdicts].sort()).toEqual(['fail', 'pass']);
  });

  it('同じ入力で繰り返しても同じ結果になる(12.3)', () => {
    const settings = settingsOf(['1', '1', '1', '1', '1', '1'], 2);
    const inputs = openSampleInputs(settings);
    const run = (): string =>
      JSON.stringify(
        inputs.map((i) => buildPrintRows(calculated(i, settings).result, { showKijun: true })),
      );
    expect(run()).toBe(run());
  });
});

// ---------------------------------------------------------------------------
// (b) 固定ケース(手計算の値を直接書く)
// ---------------------------------------------------------------------------

function bin(binNo: number, materialKind: number, decimals: number, isActive = true): BinInfo {
  return { binNo, materialKind, symbol: null, decimals, isActive };
}

type DetailSeed = readonly [
  binNo: number,
  set: string | null,
  measured: string | null,
  rate?: string | null,
];

function batch(batchNo: number, volume: string | null, seeds: readonly DetailSeed[]): BatchInput {
  return {
    batchNo,
    weighTime: null,
    volume: dtOrNull(volume),
    details: seeds.map(([binNo, set, measured, rate]) => ({
      binNo,
      setValue: dtOrNull(set),
      measuredValue: dtOrNull(measured),
      surfaceWaterRate: dtOrNull(rate ?? null),
    })),
  };
}

interface TicketSeed {
  readonly produced?: string | null;
  readonly factor?: string | null;
  readonly bins?: readonly BinInfo[];
  readonly planned?: Readonly<Record<number, string>>;
  readonly batches: readonly BatchInput[];
}

const CEMENT_BIN = bin(1, 1, 0);

function ticket(seed: TicketSeed): TicketInput {
  const entries = (values: Readonly<Record<number, string>>): Record<number, DecimalText> =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [Number(k), dt(v)]));
  return {
    header: {
      shipDate: '2026-01-01',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 1,
      contractorName: '施工者',
      siteName: '現場',
      mixNo: 'M1',
      callName: '呼び方',
      vehicleNo: '1',
      departureTime: null,
      producedQuantity: dtOrNull(seed.produced === undefined ? '2' : seed.produced),
      volumeFactor: dtOrNull(seed.factor === undefined ? '1.05' : seed.factor),
    },
    bins: seed.bins ?? [CEMENT_BIN],
    plannedAmounts: entries(seed.planned ?? { 1: '300' }),
    instructedAmounts: {},
    batches: seed.batches,
  };
}

/** セメント 1 ビン(計量桁 0)、製造量 2 × 容積割増 1.05、練量 1 の 2 バッチ。設定値計 630、計量値計は引数。 */
function cementTicket(measured1: string, measured2: string): TicketInput {
  return ticket({
    batches: [batch(1, '1', [[1, '315', measured1]]), batch(2, '1', [[1, '315', measured2]])],
  });
}

/** 印字された値(空欄を除く)を取り出す。 */
function printed(input: TicketInput, settings: JudgeSettings): Map<string, string> {
  const { result } = calculated(input, settings);
  return printedCells({
    ticketKey: ticketKeyOf(input.header),
    rows: buildPrintRows(result, { showKijun: true }),
    columns: result.columns,
  });
}

/** 期待値(直接書いた値)と一致すること。absent のキーは印字されない(空欄)こと。 */
function expectPrinted(
  input: TicketInput,
  settings: JudgeSettings,
  expected: Readonly<Record<string, string>>,
  absent: readonly string[] = [],
): void {
  const actual = printed(input, settings);
  for (const [key, text] of Object.entries(expected)) {
    expect(actual.get(key), key).toBe(text);
  }
  for (const key of absent) {
    expect(actual.has(key), `${key} は空欄`).toBe(false);
  }
  // 固定ケースも、別実装と食い違わないこと。
  expect(formatMismatches(compareWithReference(input, settings).mismatches)).toBe('');
}

const kijun1 = (kijun: string, digits: GosaDigits = 2): JudgeSettings =>
  settingsOf([kijun, '1', '1', '1', '1', '1'], digits);

describe('固定ケース: 合否・基準(9.4、9.7、9.8)', () => {
  // 設定値計 630 ÷ (2 × 1.05) = 300 → 〔A〕300.0。計量値計 631 ÷ 2.1 = 300.476.. → 〔B〕300.5。
  // 差 = (300.5 − 300.0) ÷ 300.0 × 100 = 0.1666.. → +0.17%。
  const base = cementTicket('316', '315');

  it('合格: 差 +0.17% が基準 1 以内', () => {
    expectPrinted(base, kijun1('1'), {
      'A|-|0': '300.0',
      'B|-|0': '300.5',
      'diff|-|0': '+0.17%',
      'kijun|-|0': '±1%',
      'verdict|-|0': '合格',
      'f|-|0': '315',
      'k|1|0': '315',
      'm|1|0': '300.0',
      'v|1|0': '301',
      'v|2|0': '300',
      'w|-|0': '301',
    });
    expect(calculated(base, kijun1('1')).result.verdict).toBe('pass');
  });

  it('不合格: 差 +0.17% が基準 0.1 を超える', () => {
    expectPrinted(base, kijun1('0.1'), {
      'diff|-|0': '+0.17%',
      'kijun|-|0': '±0.1%',
      'verdict|-|0': '不合格',
    });
    expect(calculated(base, kijun1('0.1')).result.verdict).toBe('fail');
  });

  it('基準ちょうど(+側): 差 +0.17% と基準 0.17 は合格', () => {
    expectPrinted(base, kijun1('0.17'), { 'diff|-|0': '+0.17%', 'verdict|-|0': '合格' });
  });

  it('基準ちょうど(−側): 差 −0.17% と基準 0.17 は合格', () => {
    // 計量値計 629 ÷ 2.1 = 299.52.. → 〔B〕299.5。差 = −0.5 ÷ 300 × 100 = −0.1666.. → −0.17%。
    expectPrinted(cementTicket('315', '314'), kijun1('0.17'), {
      'B|-|0': '299.5',
      'diff|-|0': '-0.17%',
      'verdict|-|0': '合格',
    });
  });

  it('基準の少し外: 基準 0.16 は不合格', () => {
    expectPrinted(base, kijun1('0.16'), { 'verdict|-|0': '不合格' });
  });

  it('基準 0: 差が 0 ちょうどなら合格(0% と書く)', () => {
    expectPrinted(cementTicket('315', '315'), kijun1('0', 2), {
      'A|-|0': '300.0',
      'B|-|0': '300.0',
      'diff|-|0': '0.00%',
      'kijun|-|0': '±0%',
      'verdict|-|0': '合格',
    });
  });

  it('基準 0: 差が 0 でなければ不合格(判定する)', () => {
    expectPrinted(base, kijun1('0'), { 'kijun|-|0': '±0%', 'verdict|-|0': '不合格' });
  });

  it('差の桁 0(0.17 は 0 に丸まり符号なし)と 1 の書式', () => {
    expectPrinted(base, kijun1('1', 0), { 'diff|-|0': '0%' });
    expectPrinted(base, kijun1('1', 1), { 'diff|-|0': '+0.2%' });
  });
});

describe('固定ケース: 〔A〕が 0 または空欄(9.5、9.9)', () => {
  it('〔A〕が 0: 〔B〕は出るが、差・合否は空欄で、伝票の合否は none', () => {
    const input = ticket({
      batches: [batch(1, '1', [[1, '0', '316']]), batch(2, '1', [[1, '0', '315']])],
    });
    expectPrinted(input, kijun1('1'), { 'A|-|0': '0.0', 'B|-|0': '300.5', 'kijun|-|0': '±1%' }, [
      'diff|-|0',
      'verdict|-|0',
    ]);
    expect(calculated(input, kijun1('1')).result.verdict).toBe('none');
  });

  it('〔A〕が空欄(設定値なし): 〔A〕・差・合否が空欄', () => {
    const input = ticket({
      batches: [batch(1, '1', [[1, null, '316']]), batch(2, '1', [[1, null, '315']])],
    });
    expectPrinted(input, kijun1('1'), { 'B|-|0': '300.5' }, ['A|-|0', 'diff|-|0', 'verdict|-|0']);
  });
});

describe('固定ケース: 製造量・容積割増が空(6.4、6.5)', () => {
  const noJudge = ['A|-|0', 'B|-|0', 'diff|-|0', 'verdict|-|0'];
  const noForwardBackward = ['f|-|0', 'e|1|0', 'k|1|0', 'm|1|0', 'q|1|0', 'v|1|0', 'w|-|0'];

  it('製造量が空(容積割増は正): 順算・逆算は計算し、〔A〕〔B〕は空欄', () => {
    const input = ticket({
      produced: null,
      batches: [batch(1, '1', [[1, '315', '316']]), batch(2, '1', [[1, '315', '315']])],
    });
    expectPrinted(input, kijun1('1'), { 'f|-|0': '315', 'k|1|0': '315', 'v|1|0': '301' }, noJudge);
  });

  it('製造量が 0: 〔A〕〔B〕は空欄、順算・逆算は計算する', () => {
    const input = ticket({
      produced: '0',
      batches: [batch(1, '1', [[1, '315', '316']])],
    });
    expectPrinted(input, kijun1('1'), { 'f|-|0': '315', 'v|1|0': '301' }, noJudge);
  });

  it('容積割増が空: 順算・逆算も〔A〕〔B〕も空欄(計量値は出る)', () => {
    const input = ticket({
      factor: null,
      batches: [batch(1, '1', [[1, '315', '316']])],
    });
    expectPrinted(input, kijun1('1'), { 'p|-|0': '316', 'n|1|0': '316' }, [
      ...noJudge,
      ...noForwardBackward,
    ]);
  });

  it('製造量は正で容積割増が 0 以下: 割る数・順算・逆算がすべて空欄(6.4、6.5)', () => {
    for (const factor of ['0', '-1']) {
      const input = ticket({
        produced: '2',
        factor,
        batches: [batch(1, '1', [[1, '315', '316']])],
      });
      expectPrinted(input, kijun1('1'), { 'p|-|0': '316' }, [...noJudge, ...noForwardBackward]);
    }
  });
});

describe('固定ケース: 練量が 0 以下のバッチ(6.6)', () => {
  // 練量 0 または負のバッチ 1 は順算・逆算が空欄で、w の平均から除く。設定値計・計量値計には含める。
  // 設定値計 315 + 630 = 945 → 945 ÷ 2.1 = 450.0。計量値計 316 + 631 = 947 → 450.95.. → 451.0。差 +0.22%。
  for (const volume of ['0', '-1']) {
    it(`練量 ${volume} のバッチ 1 と練量 2 のバッチ 2`, () => {
      const input = ticket({
        batches: [batch(1, volume, [[1, '315', '316']]), batch(2, '2', [[1, '630', '631']])],
      });
      expectPrinted(
        input,
        kijun1('1'),
        {
          'k|2|0': '630',
          'j|2|0': '630.0000',
          'm|2|0': '300.0',
          'q|2|0': '315.5000',
          't|2|0': '316',
          'u|2|0': '300.9524',
          'v|2|0': '301',
          'w|-|0': '301',
          'n|1|0': '316',
          'p|-|0': '947',
          'A|-|0': '450.0',
          'B|-|0': '451.0',
          'diff|-|0': '+0.22%',
        },
        ['e|1|0', 'k|1|0', 'm|1|0', 'q|1|0', 'v|1|0'],
      );
    });
  }
});

describe('固定ケース: あふれたビン・対象外のビン(5.4、5.5)', () => {
  const warningsOf = (input: TicketInput): readonly TicketWarning[] =>
    calculated(input, kijun1('1')).result.warnings;

  it('同じ区分の 2 つ目のビンは列にあふれ、警告になる(列は 1 つだけ)', () => {
    const input = ticket({
      bins: [CEMENT_BIN, bin(4, 1, 0)],
      planned: { 1: '300', 4: '100' },
      batches: [
        batch(1, '1', [
          [1, '315', '316'],
          [4, '105', '105'],
        ]),
      ],
    });
    expect(warningsOf(input)).toEqual([{ kind: 'overflow', binNo: 4, materialKind: 1 }]);
    expectPrinted(input, kijun1('1'), { 'c|-|0': '300', 'k|1|0': '315' });
    expect([...printed(input, kijun1('1')).keys()].every((key) => key.endsWith('|0'))).toBe(true);
  });

  it('使用外・マスタに無い・区分不正のビンは対象外で、警告になる', () => {
    const input = ticket({
      bins: [CEMENT_BIN, bin(5, 1, 0, false), bin(6, 9, 0)],
      planned: { 1: '300', 5: '100', 6: '100', 99: '100' },
      batches: [batch(1, '1', [[1, '315', '316']])],
    });
    expect(warningsOf(input)).toEqual([
      { kind: 'excluded', binNo: 5, reason: 'inactive' },
      { kind: 'excluded', binNo: 6, reason: 'invalidKind' },
      { kind: 'excluded', binNo: 99, reason: 'unknown' },
    ]);
    expect([...printed(input, kijun1('1')).keys()].every((key) => key.endsWith('|0'))).toBe(true);
    expectPrinted(input, kijun1('1'), { 'c|-|0': '300', 'k|1|0': '315' });
  });
});

describe('固定ケース: 骨材・水の表面水補正(7.3、8.3)と骨材の計(9.3、9.6)', () => {
  // セメント(列 0)・水(列 3)・細骨材(列 4)。製造量 1、容積割増 1、練量 1 の 1 バッチ。
  const bins = [bin(1, 1, 0), bin(2, 4, 0), bin(3, 3, 0)];
  const planned = { 1: '300', 2: '800', 3: '170' };
  const aggregateTicket = (
    rate: string | null,
    aggSet: string | null,
    aggMeasured: string | null,
  ) =>
    ticket({
      produced: '1',
      factor: '1',
      bins,
      planned,
      batches: [
        batch(1, '1', [
          [1, '300', '300'],
          [2, aggSet, aggMeasured, rate],
          [3, '170', '170'],
        ]),
      ],
    });

  it('表面水率が空の骨材は 0% として扱う', () => {
    expectPrinted(aggregateTicket(null, '800', '800'), kijun1('1', 0), {
      'g|1|4': '0.0',
      'h|1|4': '0.0000',
      'i|1|4': '800.0000',
      'i|1|3': '170.0000',
      'h|1|3': '0.0000',
      'k|1|4': '800',
      's|1|4': '800.0000',
    });
  });

  it('表面水率 5%: 骨材は増し、水は骨材の補正の分だけ減る(順算・逆算)', () => {
    expectPrinted(aggregateTicket('5', '840', '840'), kijun1('1', 0), {
      'g|1|4': '5.0',
      'i|1|4': '840.0000',
      'h|1|4': '40.0000',
      'i|1|3': '130.0000',
      'h|1|3': '-40.0000',
      // 逆算: 骨材は 840 ÷ 1.05 = 800(補正値 −40)。
      's|1|4': '800.0000',
      'r|1|4': '-40.0000',
    });
  });

  it('骨材の計: 個別列は〔A〕〔B〕・差・合否を出さず、計の列(7)に出す', () => {
    expectPrinted(
      aggregateTicket('5', '840', '840'),
      kijun1('1', 0),
      {
        'A|-|7': '840.0',
        'B|-|7': '840.0',
        'diff|-|7': '0%',
        'kijun|-|7': '±1%',
        'verdict|-|7': '合格',
        'p|-|4': '840',
      },
      ['A|-|4', 'B|-|4', 'diff|-|4', 'verdict|-|4'],
    );
  });

  it('骨材の計が空: 〔A〕〔B〕・差・合否は空欄で、基準だけ出す', () => {
    expectPrinted(aggregateTicket('5', null, null), kijun1('1', 0), { 'kijun|-|7': '±1%' }, [
      'A|-|7',
      'B|-|7',
      'diff|-|7',
      'verdict|-|7',
    ]);
  });
});

describe('固定ケース: 骨材が 2 列のとき計は先頭の列に結合し、2 列目以降は空欄(10.8)', () => {
  const twoAggregates = (): TicketInput =>
    ticket({
      produced: '1',
      factor: '1',
      bins: [bin(2, 4, 0), bin(5, 4, 0)],
      planned: { 2: '800', 5: '100' },
      batches: [
        batch(1, '1', [
          [2, '800', '801'],
          [5, '100', '100'],
        ]),
      ],
    });

  it('計(A=900.0 B=901.0)は列 7 にだけ出て、個別の 2 列は空欄', () => {
    expectPrinted(
      twoAggregates(),
      kijun1('1', 0),
      { 'A|-|7': '900.0', 'B|-|7': '901.0', 'kijun|-|7': '±1%' },
      ['A|-|4', 'A|-|5', 'B|-|4', 'B|-|5', 'diff|-|5', 'kijun|-|5', 'verdict|-|5'],
    );
  });

  it('2 列目に計の値を重ねて印字すると、重複印字として伝票キー・行 ID・列つきで報告する', () => {
    const input = twoAggregates();
    const { result } = calculated(input, kijun1('1', 0));
    const rows = buildPrintRows(result, { showKijun: true }).map((row) =>
      row.id === 'A'
        ? {
            ...row,
            cells: row.cells.map((cell, i) =>
              i === 1 ? { ...cell, covered: false, text: '900.0' } : cell,
            ),
          }
        : row,
    );
    const outcome = compareTicketResult(
      result,
      rows,
      ticketKeyOf(input.header),
      calculateReference(input, kijun1('1', 0)),
    );
    expect(outcome.mismatches).toHaveLength(1);
    const message = formatMismatches(outcome.mismatches);
    expect(message).toContain('伝票 2026-01-01-1-1-1');
    expect(message).toContain('行 A');
    expect(message).toContain('列5');
    expect(message).toContain('重複印字「900.0」');
  });

  it('結合の幅が区分の列数と違うと報告する', () => {
    const input = twoAggregates();
    const { result } = calculated(input, kijun1('1', 0));
    const rows = buildPrintRows(result, { showKijun: true }).map((row) =>
      row.id === 'B'
        ? { ...row, cells: row.cells.map((cell, i) => (i === 0 ? { ...cell, colSpan: 1 } : cell)) }
        : row,
    );
    const outcome = compareTicketResult(
      result,
      rows,
      ticketKeyOf(input.header),
      calculateReference(input, kijun1('1', 0)),
    );
    expect(formatMismatches(outcome.mismatches)).toContain('行 B 列4: 本番「幅 1」 別実装「幅 2」');
  });
});
