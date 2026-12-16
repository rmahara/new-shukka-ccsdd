import { render, screen, within } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import type { DecimalText } from '@/domain/numeric/decimal';
import { calculateTicket } from '@/domain/tanniryo/calculate';
import { buildPrintTable } from '@/domain/tanniryo/print-table';
import type {
  PrintBlock,
  PrintCell,
  PrintRow,
  PrintTable,
  TicketInput,
} from '@/domain/tanniryo/types';
import { PrintTableView } from './PrintTableView';

// --- 手で作った小さな表(列: セメント C1、細骨材 S1・S2。細骨材の計は先頭の列に結合) ---------

const cell = (text: string, over: Partial<PrintCell> = {}): PrintCell => ({
  text,
  colSpan: 1,
  covered: false,
  failed: false,
  ...over,
});
const covered = (): PrintCell => cell('', { covered: true });

const row = (
  id: PrintRow['id'],
  title: string,
  unit: PrintRow['unit'],
  cells: readonly PrintCell[],
  batchNo: number | null = null,
): PrintRow => ({ id, title, unit, batchNo, cells });

const FORWARD: PrintBlock = {
  kind: 'forward',
  rows: [
    row('c', '配合計画値', 'kg/m3', [cell('300.0'), cell('800.0'), cell('')]),
    row('e', '容積保証', 'kg/m3', [cell('315.0000'), cell('840.0000'), cell('')], 1),
    row('e', '容積保証', 'kg/m3', [cell('316.0000'), cell(''), cell('')], 2),
  ],
};

const JUDGE_WITH_KIJUN: PrintBlock = {
  kind: 'judge',
  rows: [
    row('A', '設定値の単位量〔A〕', 'kg/m3', [
      cell('300.0'),
      cell('1600.0', { colSpan: 2 }),
      covered(),
    ]),
    row('diff', '差', '', [cell('1.0'), cell('-2.0', { colSpan: 2 }), covered()]),
    row('kijun', '合否判定基準', '', [cell('2.0'), cell('2.0', { colSpan: 2 }), covered()]),
    row('verdict', '合否判定', '', [
      cell('合格'),
      cell('不合格', { colSpan: 2, failed: true }),
      covered(),
    ]),
  ],
};

const JUDGE_WITHOUT_KIJUN: PrintBlock = {
  kind: 'judge',
  rows: JUDGE_WITH_KIJUN.rows.filter((r) => r.id !== 'kijun'),
};

const BACKWARD: PrintBlock = {
  kind: 'backward',
  rows: [row('w', '逆算した配合値', 'kg/m3', [cell('299.5'), cell('801.0'), cell('')])],
};

function smallTable(judge: PrintBlock = JUDGE_WITH_KIJUN): PrintTable {
  return {
    header: {
      shipDate: '2026/12/01',
      shipNoBranch: '002-01',
      ticketNo: '03',
      contractorName: '東京建設',
      siteName: '第一現場',
      callName: 'Aスランプ',
      vehicleNo: '1234',
      producedQuantity: '5.50',
      volumeFactor: '1.050',
      mixNo: '24-18-20N',
      departureTime: '08:30',
      batchTimes: [
        { batchNo: 1, weighTime: '08:40' },
        { batchNo: 2, weighTime: '' },
      ],
    },
    columns: [
      { index: 0, kind: 1, heading: 'セメント', symbol: 'C1' },
      { index: 4, kind: 4, heading: '細骨材', symbol: 'S1' },
      { index: 5, kind: 4, heading: '細骨材', symbol: '' },
    ],
    blocks: [FORWARD, judge, BACKWARD],
    warnings: [],
    verdict: 'fail',
  };
}

// --- 取り出しの補助 ------------------------------------------------------------------

const CAPTION = /^単位量計量印字記録 .*002-01.*03/;

const tableOf = () => screen.getByRole('table', { name: CAPTION });
const anyTable = () => screen.getByRole('table');

function blockOf(kind: PrintBlock['kind']): HTMLElement {
  const block = tableOf().querySelector<HTMLElement>(`tbody[data-block="${kind}"]`);
  if (block === null) throw new Error(`ブロック ${kind} がありません`);
  return block;
}

/** ブロック内で行の見出しが一致する行を、上から順にすべて返す。 */
function rowsTitled(kind: PrintBlock['kind'], title: string): HTMLTableRowElement[] {
  return within(blockOf(kind))
    .queryAllByText(title, { selector: 'th[scope="row"]' })
    .map((th) => th.closest('tr') as HTMLTableRowElement);
}

const dataCells = (tr: HTMLTableRowElement) => Array.from(tr.querySelectorAll('td'));
const textsOf = (tr: HTMLTableRowElement) => dataCells(tr).map((td) => td.textContent);

/** ヘッダの項目名(dt)に対応する値(dd)の文字列。 */
function headerValue(label: string): string | null {
  return screen.getByText(label, { selector: 'dt' }).nextElementSibling?.textContent ?? null;
}

describe('PrintTableView: ヘッダ', () => {
  test('伝票ヘッダの各項目を表示する', () => {
    render(<PrintTableView table={smallTable()} />);

    expect(headerValue('出荷日付')).toBe('2026/12/01');
    expect(headerValue('出荷No-枝番')).toBe('002-01');
    expect(headerValue('伝票No')).toBe('03');
    expect(headerValue('施工者名')).toBe('東京建設');
    expect(headerValue('現場名')).toBe('第一現場');
    expect(headerValue('呼び方')).toBe('Aスランプ');
    expect(headerValue('車番')).toBe('1234');
    expect(headerValue('製造量')).toBe('5.50');
    expect(headerValue('容積割増')).toBe('1.050');
    expect(headerValue('配合番号')).toBe('24-18-20N');
    expect(headerValue('発時刻')).toBe('08:30');
  });

  test('バッチごとの計量時刻を表示し、時刻なしは空にする', () => {
    render(<PrintTableView table={smallTable()} />);

    expect(headerValue('計量時刻 バッチ1')).toBe('08:40');
    expect(headerValue('計量時刻 バッチ2')).toBe('');
  });

  test('値なしの項目は空で表示する', () => {
    const base = smallTable();
    render(
      <PrintTableView
        table={{ ...base, header: { ...base.header, siteName: '', mixNo: '', batchTimes: [] } }}
      />,
    );

    expect(headerValue('現場名')).toBe('');
    expect(headerValue('配合番号')).toBe('');
    expect(screen.queryByText(/^計量時刻 バッチ/, { selector: 'dt' })).toBeNull();
  });
});

describe('PrintTableView: 見出し', () => {
  test('caption と、材料名・ビン記号の 2 段の列見出しを持つ', () => {
    render(<PrintTableView table={smallTable()} />);

    const headRows = within(tableOf()).getAllByRole('row').slice(0, 2);
    const headings = (tr: HTMLElement) =>
      Array.from(tr.querySelectorAll('th')).map((th) => th.textContent);
    expect(headings(headRows[0]!)).toEqual(['項目', '単位', 'セメント', '細骨材', '細骨材']);
    expect(headings(headRows[1]!)).toEqual(['C1', 'S1', '']);
  });

  test('見出しセルは scope で、データセルと関連づく', () => {
    render(<PrintTableView table={smallTable()} />);

    const table = tableOf();
    const headCells = Array.from(table.querySelectorAll('thead th'));
    expect(headCells).toHaveLength(8);
    for (const th of headCells) expect(th).toHaveAttribute('scope', 'col');
    // 左 2 列の見出しは 2 段にまたがる
    expect(within(table).getByText('項目')).toHaveAttribute('rowspan', '2');
    expect(within(table).getByText('単位')).toHaveAttribute('rowspan', '2');
    // 行の見出しは scope="row"、ブロックの題は scope="rowgroup"
    expect(rowsTitled('forward', '配合計画値')[0]!.querySelector('th')).toHaveAttribute(
      'scope',
      'row',
    );
    expect(within(blockOf('judge')).getByText('判定', { selector: 'th' })).toHaveAttribute(
      'scope',
      'rowgroup',
    );
  });

  test('3 つのブロックを順算・判定・逆算の順に出す', () => {
    render(<PrintTableView table={smallTable()} />);

    const kinds = Array.from(tableOf().querySelectorAll('tbody')).map((b) => b.dataset.block);
    expect(kinds).toEqual(['forward', 'judge', 'backward']);
  });

  test('横にスクロールできる領域に入っている', () => {
    render(<PrintTableView table={smallTable()} />);

    const region = screen.getByRole('region', { name: /横にスクロール/ });
    expect(region).toContainElement(tableOf());
    expect(region).toHaveAttribute('tabindex', '0');
  });
});

describe('PrintTableView: 行', () => {
  test('行の題・単位・各列の値を出す', () => {
    render(<PrintTableView table={smallTable()} />);

    const [planned] = rowsTitled('forward', '配合計画値');
    expect(textsOf(planned!)).toEqual(['kg/m3', '300.0', '800.0', '']);
  });

  test('バッチごとの行は、バッチ番号を行の見出しに含める', () => {
    render(<PrintTableView table={smallTable()} />);

    const headings = within(blockOf('forward'))
      .getAllByRole('row')
      .map((tr) => tr.querySelector('th')?.textContent);
    expect(headings).toEqual(['順算', '配合計画値', '容積保証 バッチ1', '容積保証 バッチ2']);
    const [first, second] = [
      screen.getByText('容積保証 バッチ1').closest('tr') as HTMLTableRowElement,
      screen.getByText('容積保証 バッチ2').closest('tr') as HTMLTableRowElement,
    ];
    expect(textsOf(first)).toEqual(['kg/m3', '315.0000', '840.0000', '']);
    expect(textsOf(second)).toEqual(['kg/m3', '316.0000', '', '']);
  });

  test('値なしのセルは空のセルとして出す', () => {
    render(<PrintTableView table={smallTable()} />);

    const tr = screen.getByText('容積保証 バッチ2').closest('tr') as HTMLTableRowElement;
    expect(dataCells(tr)).toHaveLength(4);
    expect(dataCells(tr)[2]).toBeEmptyDOMElement();
  });

  test('複数のバッチの行がバッチ番号の順に並ぶ', () => {
    render(<PrintTableView table={smallTable()} />);

    const titles = rowsTitled('forward', '配合計画値').length;
    expect(titles).toBe(1);
    const batchRows = within(blockOf('forward')).getAllByText(/^容積保証 バッチ\d+$/);
    expect(batchRows.map((th) => th.textContent)).toEqual(['容積保証 バッチ1', '容積保証 バッチ2']);
  });
});

describe('PrintTableView: 結合セル', () => {
  test('colSpan を属性にし、結合された側のセルは出さない', () => {
    render(<PrintTableView table={smallTable()} />);

    const [rowA] = rowsTitled('judge', '設定値の単位量〔A〕');
    const cells = dataCells(rowA!);
    // 単位 + セメント + 細骨材(2 列分)の 3 つ。結合された側(S2)は出ない
    expect(cells.map((td) => td.textContent)).toEqual(['kg/m3', '300.0', '1600.0']);
    expect(cells[1]).not.toHaveAttribute('colspan');
    expect(cells[2]).toHaveAttribute('colspan', '2');
  });

  test('差・基準・合否の行も結合する', () => {
    render(<PrintTableView table={smallTable()} />);

    for (const title of ['差', '合否判定基準', '合否判定']) {
      const [tr] = rowsTitled('judge', title);
      expect(dataCells(tr!)).toHaveLength(3);
      expect(dataCells(tr!)[2]).toHaveAttribute('colspan', '2');
    }
  });

  test('どの行でも、セルの幅の合計は単位の列と材料の列の数に一致する', () => {
    render(<PrintTableView table={smallTable()} />);

    for (const tr of tableOf().querySelectorAll<HTMLTableRowElement>('tbody tr')) {
      if (tr.querySelector('th[scope="rowgroup"]') !== null) continue;
      const width = dataCells(tr).reduce((sum, td) => sum + td.colSpan, 0);
      expect(width).toBe(1 + 3);
    }
  });
});

describe('PrintTableView: 不合格', () => {
  test('「不合格」の文字と枠線(クラス・属性)で示す', () => {
    render(<PrintTableView table={smallTable()} />);

    const [verdict] = rowsTitled('judge', '合否判定');
    const [passCell, failCell] = [dataCells(verdict!)[1]!, dataCells(verdict!)[2]!];
    expect(failCell).toHaveTextContent('不合格');
    expect(failCell).toHaveAttribute('data-failed', 'true');
    expect(failCell.className).toMatch(/failed/);
    expect(passCell).toHaveTextContent('合格');
    expect(passCell).not.toHaveAttribute('data-failed');
    expect(passCell.className).not.toMatch(/failed/);
  });

  test('不合格のセルは 1 つだけ(合格のセルには印を付けない)', () => {
    render(<PrintTableView table={smallTable()} />);

    expect(tableOf().querySelectorAll('[data-failed="true"]')).toHaveLength(1);
  });
});

describe('PrintTableView: 基準を印字しない表と、警告・合否のまとめ', () => {
  test('基準の行が入っていない表でも崩れず、基準の行を出さない', () => {
    render(<PrintTableView table={smallTable(JUDGE_WITHOUT_KIJUN)} />);

    expect(screen.queryByText('合否判定基準')).toBeNull();
    expect(rowsTitled('judge', '合否判定')).toHaveLength(1);
    expect(within(blockOf('judge')).getAllByRole('row')).toHaveLength(4); // 題 + A + 差 + 合否
  });

  test('警告と全体の合否のまとめは出さない(ResultView の担当)', () => {
    const table: PrintTable = {
      ...smallTable(),
      warnings: [{ kind: 'overflow', binNo: 3, materialKind: 4 }],
    };
    render(<PrintTableView table={table} />);

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/すべて合格|不合格あり/)).toBeNull();
  });

  test('列が 0 件の表でも描画できる', () => {
    const base = smallTable();
    const empty: PrintTable = {
      ...base,
      columns: [],
      blocks: base.blocks.map((b) => ({
        ...b,
        rows: b.rows.map((r) => ({ ...r, cells: [] })),
      })),
    };
    render(<PrintTableView table={empty} />);

    expect(tableOf()).toBeInTheDocument();
  });
});

// --- 実データ(calculateTicket → buildPrintTable)で、例外なく描画でき、形が表のとおりであること ---

const t = (text: string): DecimalText => text as DecimalText;

function realTicket(): TicketInput {
  const detail = (binNo: number, set: string, measured: string) => ({
    binNo,
    setValue: t(set),
    measuredValue: t(measured),
    surfaceWaterRate: binNo === 4 ? t('5') : null,
  });
  const batch = (batchNo: number, cement: string, fine: string) => ({
    batchNo,
    weighTime: `08:0${batchNo}`,
    volume: t('1'),
    details: [detail(1, '300', cement), detail(4, '800', fine), detail(6, '1000', '1000')],
  });
  const bin = (binNo: number, materialKind: number) => ({
    binNo,
    materialKind,
    symbol: `B${binNo}`,
    decimals: 1,
    isActive: true,
  });
  return {
    header: {
      shipDate: '2026-12-01',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 1,
      contractorName: '施工者',
      siteName: '現場',
      mixNo: 'M1',
      callName: '呼び方',
      vehicleNo: '1234',
      departureTime: '08:00',
      producedQuantity: t('2'),
      volumeFactor: t('1'),
    },
    bins: [bin(1, 1), bin(4, 4), bin(6, 5)],
    plannedAmounts: { 1: t('300'), 4: t('800'), 6: t('1000') },
    instructedAmounts: {},
    batches: [batch(1, '301', '820'), batch(2, '299', '820')],
  };
}

describe('PrintTableView: 実データ', () => {
  test('計算結果から作った表を例外なく描画でき、行数・列数が表のとおりである', () => {
    const outcome = calculateTicket(realTicket(), {
      kijunByKind: { 1: t('2'), 2: t('2'), 3: t('2'), 4: t('2'), 5: t('2'), 6: t('2') },
      gosaDigits: 1,
    });
    if (outcome.kind !== 'calculated') throw new Error('計算できる伝票のはずです');
    const table = buildPrintTable(outcome, { showKijun: true });

    render(<PrintTableView table={table} />);

    const body = Array.from(anyTable().querySelectorAll('tbody'));
    expect(body).toHaveLength(table.blocks.length);
    const dataRows = anyTable().querySelectorAll('tbody tr:not(:has(th[scope="rowgroup"]))');
    expect(dataRows).toHaveLength(table.blocks.reduce((n, b) => n + b.rows.length, 0));
    for (const tr of dataRows) {
      const width = Array.from(tr.querySelectorAll('td')).reduce((sum, td) => sum + td.colSpan, 0);
      expect(width).toBe(1 + table.columns.length);
    }
    expect(anyTable().querySelectorAll('thead th[scope="col"]')).toHaveLength(
      2 + 2 * table.columns.length,
    );
  });
});
