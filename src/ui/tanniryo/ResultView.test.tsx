import { render, screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import type { DecimalText } from '@/domain/numeric/decimal';
import { calculateTicket } from '@/domain/tanniryo/calculate';
import { conditionToSearchParams } from '@/domain/tanniryo/condition';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { buildPrintTable } from '@/domain/tanniryo/print-table';
import type {
  BuildResult,
  PrintTable,
  TanniryoCondition,
  TicketHeader,
  TicketInput,
  TicketResult,
  TicketResultEntry,
  TicketVerdict,
  TicketWarning,
} from '@/domain/tanniryo/types';
import { ResultView } from './ResultView';

const t = (text: string): DecimalText => text as DecimalText;

const CONDITION: TanniryoCondition = {
  shipDateFrom: '2026-12-01',
  shipDateTo: '2026-12-05',
  shipNoFrom: '002',
  shipNoTo: '',
  kijunByKind: { 1: t('2'), 2: t('3'), 3: t('4'), 4: t('5'), 5: t('6'), 6: t('7') },
  gosaDigits: 1,
  showKijun: true,
};

function header(shipNo: number, ticketSeq: number, siteName = '第一現場'): TicketHeader {
  return {
    shipDate: '2026-12-01',
    shipNo,
    branchNo: 1,
    ticketSeq,
    contractorName: '東京建設',
    siteName,
    mixNo: 'M1',
    callName: '呼び方',
    vehicleNo: '1234',
    departureTime: '08:00',
    producedQuantity: t('2'),
    volumeFactor: t('1'),
  };
}

/** 手で作った小さな表(ヘッダ以外は最小)。 */
function smallTable(
  h: TicketHeader,
  verdict: TicketVerdict,
  warnings: readonly TicketWarning[] = [],
): PrintTable {
  return {
    header: {
      shipDate: '2026/12/01',
      shipNoBranch: `00${h.shipNo}-01`,
      ticketNo: `0${h.ticketSeq}`,
      contractorName: h.contractorName,
      siteName: h.siteName,
      callName: '',
      vehicleNo: '',
      producedQuantity: '',
      volumeFactor: '',
      mixNo: '',
      departureTime: '',
      batchTimes: [],
    },
    columns: [{ index: 0, kind: 1, heading: 'セメント', symbol: 'C1' }],
    blocks: [{ kind: 'forward', rows: [] }],
    warnings,
    verdict,
  };
}

function calculatedEntry(
  h: TicketHeader,
  verdict: TicketVerdict,
  warnings: readonly TicketWarning[] = [],
): TicketResultEntry {
  const result = { verdict, warnings } as unknown as TicketResult;
  return {
    outcome: { kind: 'calculated', header: h, result },
    table: smallTable(h, verdict, warnings),
  };
}

function failedEntry(h: TicketHeader, reason: string): TicketResultEntry {
  return { outcome: { kind: 'failed', header: h, reason }, table: null };
}

const ok = (...tickets: TicketResultEntry[]): BuildResult => ({ kind: 'ok', tickets });

const renderView = (result: BuildResult) =>
  render(<ResultView condition={CONDITION} result={result} />);

const sectionOf = (name: RegExp): HTMLElement => {
  const section = screen.getByRole('heading', { level: 3, name }).closest('section');
  if (section === null) throw new Error('伝票の section がありません');
  return section;
};

describe('ResultView: 条件の要約・伝票数', () => {
  test('使った条件(範囲・判定基準 6 区分・差の桁・基準の印字)を表示する', () => {
    renderView(ok(calculatedEntry(header(2, 1), 'pass')));

    const summary = screen.getByLabelText('使った条件');
    const text = summary.textContent ?? '';
    expect(text).toContain('2026-12-01 〜 2026-12-05');
    expect(text).toContain('002 〜');
    expect(within(summary).getByText('判定基準(セメント)').nextElementSibling).toHaveTextContent(
      '2 %',
    );
    expect(within(summary).getByText('判定基準(水)').nextElementSibling).toHaveTextContent('4 %');
    expect(
      within(summary).getByText('判定基準(混和剤(液体))').nextElementSibling,
    ).toHaveTextContent('7 %');
    expect(within(summary).getByText('差の桁').nextElementSibling).toHaveTextContent('1 桁');
    expect(within(summary).getByText('基準の印字').nextElementSibling).toHaveTextContent(
      '印字する',
    );
  });

  test('基準を印字しない条件と、範囲の指定なしを表示する', () => {
    render(
      <ResultView
        condition={{ ...CONDITION, showKijun: false, shipNoFrom: '', shipNoTo: '' }}
        result={ok(calculatedEntry(header(2, 1), 'pass'))}
      />,
    );

    const summary = screen.getByLabelText('使った条件');
    expect(within(summary).getByText('出荷No').nextElementSibling).toHaveTextContent('指定なし');
    expect(within(summary).getByText('基準の印字').nextElementSibling).toHaveTextContent(
      '印字しない',
    );
  });

  test('対象の伝票数を表示する', () => {
    renderView(ok(calculatedEntry(header(2, 1), 'pass'), calculatedEntry(header(3, 1), 'none')));

    expect(screen.getByText('対象の伝票数: 2 件')).toBeInTheDocument();
  });
});

describe('ResultView: 伝票ごとの見出しと合否', () => {
  test.each([
    ['fail', '不合格あり'],
    ['pass', 'すべて合格'],
    ['none', '判定なし'],
  ] as const)('合否 %s を文字「%s」で示す', (verdict, label) => {
    renderView(ok(calculatedEntry(header(2, 1), verdict)));

    const heading = screen.getByRole('heading', { level: 3 });
    expect(heading).toHaveTextContent(label);
  });

  test('複数の伝票を、見出し(出荷日・出荷No-枝番・伝票No・現場名)つきの section に分けて表示する', () => {
    renderView(
      ok(
        calculatedEntry(header(2, 1, '第一現場'), 'pass'),
        calculatedEntry(header(3, 4, '第二現場'), 'fail'),
      ),
    );

    const first = sectionOf(/002-01/);
    expect(within(first).getByRole('heading', { level: 3 })).toHaveTextContent(
      '2026/12/01 出荷No-枝番 002-01 伝票No 01 第一現場',
    );
    expect(first).toHaveTextContent('すべて合格');
    const second = sectionOf(/003-01/);
    expect(second).toHaveTextContent('伝票No 04 第二現場');
    expect(second).toHaveTextContent('不合格あり');
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2);
  });

  test('PrintTableView が各伝票の表を描画する(伝票数ぶんの table)', () => {
    renderView(
      ok(
        calculatedEntry(header(2, 1), 'pass'),
        calculatedEntry(header(3, 1), 'pass'),
        calculatedEntry(header(4, 1), 'none'),
      ),
    );

    expect(screen.getAllByRole('table')).toHaveLength(3);
  });
});

describe('ResultView: 警告', () => {
  test('どのビンが対象外・あふれかを warningLines の文言で表示する', () => {
    const warnings: TicketWarning[] = [
      { kind: 'excluded', binNo: 7, reason: 'inactive' },
      { kind: 'overflow', binNo: 9, materialKind: 4 },
    ];
    renderView(ok(calculatedEntry(header(2, 1), 'pass', warnings)));

    const list = within(sectionOf(/002-01/)).getByRole('list', { name: '警告' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(warnings.map(tanniryoMessages.warningText));
    expect(items[0]).toHaveTextContent('ビン 7 は対象外にしました(使用外)。');
    expect(items[1]).toHaveTextContent('ビン 9 は細骨材の列数を超えた');
  });

  test('警告が無い伝票には警告の欄を出さない', () => {
    renderView(ok(calculatedEntry(header(2, 1), 'pass')));

    expect(screen.queryByRole('list', { name: '警告' })).not.toBeInTheDocument();
  });

  test('警告は、その警告のある伝票の section にだけ出る', () => {
    renderView(
      ok(
        calculatedEntry(header(2, 1), 'pass'),
        calculatedEntry(header(3, 1), 'pass', [{ kind: 'excluded', binNo: 5, reason: 'unknown' }]),
      ),
    );

    expect(within(sectionOf(/002-01/)).queryByRole('list')).not.toBeInTheDocument();
    expect(within(sectionOf(/003-01/)).getByRole('list', { name: '警告' })).toBeInTheDocument();
  });
});

describe('ResultView: 計算できない伝票', () => {
  test.each([
    ['配合が見つからない', tanniryoMessages.failedMixNotFound],
    ['ビンが無い', tanniryoMessages.failedNoBins],
    ['データを読み取れない', tanniryoMessages.failedUnreadable],
  ])('理由(%s)を表示し、表と合否は出さない。他の伝票は続けて表示する', (_name, reason) => {
    renderView(
      ok(
        calculatedEntry(header(2, 1), 'pass'),
        failedEntry(header(3, 2, '第三現場'), reason),
        calculatedEntry(header(4, 1), 'fail'),
      ),
    );

    const failed = sectionOf(/003-01/);
    expect(failed).toHaveTextContent(reason);
    expect(failed).toHaveTextContent('伝票No 02 第三現場');
    expect(within(failed).queryByRole('table')).not.toBeInTheDocument();
    expect(failed).not.toHaveTextContent('すべて合格');
    expect(failed).not.toHaveTextContent('不合格あり');
    expect(within(sectionOf(/002-01/)).getByRole('table')).toBeInTheDocument();
    expect(within(sectionOf(/004-01/)).getByRole('table')).toBeInTheDocument();
    expect(screen.getAllByRole('table')).toHaveLength(2);
  });
});

describe('ResultView: 該当なし', () => {
  test('文言だけを表示し、条件の要約・件数・見出し・表は出さない', () => {
    const { container } = renderView({ kind: 'empty' });

    expect(screen.getByText('条件に合う出荷実績がありません。')).toBeInTheDocument();
    expect(container).toHaveTextContent(/^条件に合う出荷実績がありません。$/);
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText(/対象の伝票数/)).not.toBeInTheDocument();
  });
});

// --- 実データ(calculateTicket → buildPrintTable) -------------------------------------

function realTicket(): TicketInput {
  const detail = (binNo: number, set: string, measured: string) => ({
    binNo,
    setValue: t(set),
    measuredValue: t(measured),
    surfaceWaterRate: null,
  });
  const bin = (binNo: number, materialKind: number, isActive = true) => ({
    binNo,
    materialKind,
    symbol: `B${binNo}`,
    decimals: 1,
    isActive,
  });
  return {
    header: header(2, 1),
    bins: [bin(1, 1), bin(4, 4), bin(8, 5, false)],
    plannedAmounts: { 1: t('300'), 4: t('800'), 8: t('900') }, // 8 は使用外のビン(警告になる)
    instructedAmounts: {},
    batches: [
      {
        batchNo: 1,
        weighTime: '08:01',
        volume: t('1'),
        details: [detail(1, '300', '301'), detail(4, '800', '820')],
      },
    ],
  };
}

describe('ResultView: 実データ', () => {
  test('calculateTicket → buildPrintTable の出力を、見出し・合否・警告・表つきで表示する', () => {
    const outcome = calculateTicket(realTicket(), {
      kijunByKind: CONDITION.kijunByKind,
      gosaDigits: 1,
    });
    if (outcome.kind !== 'calculated') throw new Error('計算できる伝票のはずです');
    const table = buildPrintTable(outcome, { showKijun: true });

    renderView(ok({ outcome, table }));

    const section = sectionOf(/002-01/);
    expect(section).toHaveTextContent('2026/12/01 出荷No-枝番 002-01 伝票No 01 第一現場');
    expect(section).toHaveTextContent(VERDICT_TEXTS[outcome.result.verdict]);
    expect(within(section).getByRole('table')).toBeInTheDocument();
    expect(table.warnings.length).toBeGreaterThan(0);
    expect(within(section).getAllByRole('listitem')).toHaveLength(table.warnings.length);
    expect(screen.getByText('対象の伝票数: 1 件')).toBeInTheDocument();
  });
});

const VERDICT_TEXTS: Readonly<Record<TicketVerdict, string>> = {
  fail: '不合格あり',
  pass: 'すべて合格',
  none: '判定なし',
};

describe('ResultView: PDF を出力 リンク', () => {
  const pdfLink = () => screen.queryByRole('link', { name: 'PDF を出力' });

  test('対象伝票があるとき、使った条件と同じ条件の URL で出す', () => {
    renderView(ok(calculatedEntry(header(2, 1), 'pass')));

    expect(pdfLink()).toHaveAttribute(
      'href',
      `/report/tanniryo/pdf?${conditionToSearchParams(CONDITION).toString()}`,
    );
  });

  test('結果の見出しの直後(条件の要約より前)にある', () => {
    renderView(ok(calculatedEntry(header(2, 1), 'pass')));

    const heading = screen.getByRole('heading', { level: 2, name: '結果' });
    expect(heading.nextElementSibling).toBe(pdfLink());
    expect(pdfLink()?.nextElementSibling).toBe(screen.getByLabelText('使った条件'));
  });

  test('計算できない伝票だけでも、対象伝票があるので出す', () => {
    renderView(ok(failedEntry(header(3, 1), tanniryoMessages.failedMixNotFound)));

    expect(pdfLink()).toBeInTheDocument();
  });

  test('該当なし(対象伝票なし)のときは出さない', () => {
    renderView({ kind: 'empty' });

    expect(pdfLink()).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
