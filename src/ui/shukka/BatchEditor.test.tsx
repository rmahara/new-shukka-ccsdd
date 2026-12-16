import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@/domain/result';
import type { BatchFormContext, BatchRegisterOutcome, BatchRow } from '@/domain/shukka/batch';
import type { BatchDetailBin, BatchDetailStored } from '@/domain/shukka/batch-details';
import { shukkaMessages } from '@/domain/shukka/messages';
import { BatchEditor, NEW_BATCH_BINS_KEY, type BatchEditorProps } from './BatchEditor';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/shukka/batches',
}));

const ROW_A: BatchRow = {
  shipDate: '2026-12-16',
  shipNo: 1,
  branchNo: 1,
  ticketSeq: 1,
  batchNo: 1,
  dailyBatchSeq: 1,
  weighTime: '08:30',
  batchVolume: '1.5',
};
const ROW_BLANK: BatchRow = {
  ...ROW_A,
  shipNo: 2,
  dailyBatchSeq: 0,
  weighTime: null,
  batchVolume: null,
};
const KEY_A = '2026-12-16|1|1|1|1';

const CEMENT: BatchDetailBin = {
  binNo: 1,
  weighDecimals: 1,
  materialKind: 1,
  label: 'ビン1 セメント',
};
const SAND: BatchDetailBin = { binNo: 4, weighDecimals: 0, materialKind: 4, label: 'ビン4 砂' };
const STORED_A: readonly BatchDetailStored[] = [
  { binNo: 1, setValue: '300.0', measuredValue: '301.5', surfaceWaterRate: '' },
];

const CONTEXT: BatchFormContext = {
  date: '2026-12-16',
  nextDailyBatchSeq: 5,
  tickets: [
    {
      ticketKey: '2026-12-16|1|1|1',
      planNo: '001-01',
      ticketSeq: 1,
      contractCode: 'C001',
      mixNo: 'M01',
      vehicleNo: '1234',
      siteName: '東京現場',
      callName: '24-18-20',
      nextBatchNo: 2,
    },
    {
      ticketKey: '2026-12-16|2|1|1',
      planNo: '002-01',
      ticketSeq: 1,
      contractCode: 'C009',
      mixNo: 'M09',
      vehicleNo: '9999',
      siteName: null,
      callName: null,
      nextBatchNo: 1,
    },
  ],
};

const OUTCOME: BatchRegisterOutcome = {
  ticketKey: { shipDate: '2026-12-16', shipNo: 1, branchNo: 1, ticketSeq: 1 },
  batchNo: 2,
};

function setup(overrides: Partial<BatchEditorProps> = {}) {
  const register = vi.fn<BatchEditorProps['register']>(
    async (): Promise<Result<BatchRegisterOutcome>> => ({ ok: true, value: OUTCOME }),
  );
  const remove = vi.fn<BatchEditorProps['remove']>(async (): Promise<Result<null>> => ({
    ok: true,
    value: null,
  }));
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <BatchEditor
      rows={[ROW_A, ROW_BLANK]}
      context={CONTEXT}
      detailsByBatch={{ [KEY_A]: STORED_A }}
      binsByBatch={{ [NEW_BATCH_BINS_KEY]: [CEMENT, SAND], [KEY_A]: [CEMENT, SAND] }}
      register={register}
      remove={remove}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { user, register, remove, onClose };
}

const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByRole('textbox', { name });
const rowOf = (text: string) => screen.getByRole('row', { name: new RegExp(text) });
const answer = async (user: ReturnType<typeof userEvent.setup>, name: 'はい' | 'いいえ') =>
  user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name }));

async function fillNew(user: ReturnType<typeof userEvent.setup>) {
  await user.selectOptions(screen.getByRole('combobox', { name: '伝票' }), '2026-12-16|1|1|1');
  await user.type(field('計量時刻'), '09:00');
  await user.type(field('練量'), '1.5');
  await user.type(field('ビン1 セメントの設定値'), '300.0');
  await user.type(field('ビン1 セメントの計量値'), '299.5');
}

describe('BatchEditor', () => {
  test('出荷日の入力欄が文脈の日付で出る', () => {
    setup();

    expect(screen.getByLabelText('出荷日')).toHaveValue('2026-12-16');
  });

  test('一覧はバッチごとに 1 行で、累計バッチ数 0・未登録の時刻と練量は空欄(9.7)', () => {
    setup();

    expect(
      within(screen.getByRole('region', { name: '一覧' }))
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['当日累計バッチ数', '計量時刻', '出荷No-枝番', '伝票No', 'バッチ数', '練量']);
    const bodyRows = within(
      within(screen.getByRole('region', { name: '一覧' })).getAllByRole('rowgroup')[1]!,
    ).getAllByRole('row');
    expect(bodyRows).toHaveLength(2);
    expect(
      within(bodyRows[0]!)
        .getAllByRole('cell')
        .map((td) => td.textContent),
    ).toEqual(['1', '08:30', '001-01', '1', '1', '1.5']);
    expect(
      within(bodyRows[1]!)
        .getAllByRole('cell')
        .map((td) => td.textContent),
    ).toEqual(['', '', '002-01', '1', '1', '']);
  });

  test('新規では伝票の選択肢と、編集できる当日累計バッチ数・バッチ数の目安が出る(7.2)', async () => {
    const { user } = setup();
    const select = screen.getByRole('combobox', { name: '伝票' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['', '001-01 1 東京現場 24-18-20', '002-01 1']);
    expect(field('当日累計バッチ数')).toHaveValue('5');
    expect(field('当日累計バッチ数')).not.toHaveAttribute('readonly');

    await user.selectOptions(select, '2026-12-16|1|1|1');

    expect(field('バッチ数')).toHaveValue('2');
    expect(field('バッチ数')).not.toHaveAttribute('readonly');
    await user.clear(field('バッチ数'));
    await user.type(field('バッチ数'), '4');
    expect(field('バッチ数')).toHaveValue('4');
    await user.clear(field('当日累計バッチ数'));
    await user.type(field('当日累計バッチ数'), '9');
    expect(field('当日累計バッチ数')).toHaveValue('9');
  });

  test('その日の伝票がなければ案内を出し、登録できない(7.1)', () => {
    setup({ rows: [], context: { ...CONTEXT, tickets: [] } });

    expect(screen.getByText(shukkaMessages.noTicketsOnDay)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '登録' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '閉じる' })).toBeEnabled();
  });

  test('行の選択で更新になり、伝票・バッチ数は読み取り専用、当日累計バッチ数は変えられ、明細が入る(7.7)', async () => {
    const { user } = setup();

    await user.click(rowOf('08:30'));

    expect(screen.getByRole('combobox', { name: '伝票' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: '伝票' })).toHaveValue('2026-12-16|1|1|1');
    expect(field('バッチ数')).toHaveValue('1');
    expect(field('バッチ数')).toHaveAttribute('readonly');
    expect(field('当日累計バッチ数')).toHaveValue('1');
    expect(field('当日累計バッチ数')).not.toHaveAttribute('readonly');
    expect(field('計量時刻')).toHaveValue('08:30');
    expect(field('練量')).toHaveValue('1.5');
    expect(field('ビン1 セメントの設定値')).toHaveValue('300.0');
    expect(field('ビン1 セメントの計量値')).toHaveValue('301.5');
  });

  test('新規登録は mode=new・ticketKey と、入力した明細の JSON rows を送り、通知が出る', async () => {
    const { user, register } = setup();
    await fillNew(user);

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).toHaveBeenCalledOnce();
    const sent = Object.fromEntries(register.mock.calls[0]![0]);
    expect(JSON.parse(String(sent.rows))).toEqual([
      { binNo: 1, setValue: '300.0', measuredValue: '299.5', surfaceWaterRate: '' },
      { binNo: 4, setValue: '', measuredValue: '', surfaceWaterRate: '' },
    ]);
    expect({ ...sent, rows: undefined }).toEqual({
      mode: 'new',
      ticketKey: '2026-12-16|1|1|1',
      dailyBatchSeq: '5',
      batchNo: '2',
      weighTime: '09:00',
      batchVolume: '1.5',
      rows: undefined,
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      '登録しました。出荷No-枝番: 001-01 / 伝票No: 1 / バッチ数: 2',
    );
  });

  test('更新は mode=update と batchKey を送る', async () => {
    const { user, register } = setup();
    await user.click(rowOf('08:30'));
    await user.clear(field('当日累計バッチ数'));
    await user.type(field('当日累計バッチ数'), '8');

    await user.click(button('登録'));
    await answer(user, 'はい');

    const sent = Object.fromEntries(register.mock.calls[0]![0]);
    expect(sent).toMatchObject({
      mode: 'update',
      batchKey: KEY_A,
      dailyBatchSeq: '8',
      weighTime: '08:30',
      batchVolume: '1.5',
    });
    expect(sent).not.toHaveProperty('ticketKey');
    expect(JSON.parse(String(sent.rows))[0]).toEqual({
      binNo: 1,
      setValue: '300.0',
      measuredValue: '301.5',
      surfaceWaterRate: '',
    });
  });

  test('新規登録の直後も、伝票・バッチ数が空にならず読み取り専用で、採番したバッチで更新・削除できる', async () => {
    const { user, register, remove } = setup();
    await fillNew(user);
    await user.click(button('登録'));
    await answer(user, 'はい');
    await screen.findByRole('status');

    expect(screen.getByRole('combobox', { name: '伝票' })).toHaveValue('2026-12-16|1|1|1');
    expect(field('バッチ数')).toHaveValue('2');
    expect(field('バッチ数')).toHaveAttribute('readonly');

    await user.click(button('登録'));
    await answer(user, 'はい');
    expect(Object.fromEntries(register.mock.calls[1]![0])).toMatchObject({
      mode: 'update',
      batchKey: '2026-12-16|1|1|1|2',
    });
    await screen.findByRole('status');

    await user.click(button('削除'));
    await answer(user, 'はい');
    expect(remove.mock.calls[0]![0].get('batchKey')).toBe('2026-12-16|1|1|1|2');
  });

  test('明細に誤りがあればアクションを呼ばず、ビンごとのエラーを出す', async () => {
    const { user, register } = setup();
    await user.selectOptions(screen.getByRole('combobox', { name: '伝票' }), '2026-12-16|1|1|1');
    await user.type(field('計量時刻'), '09:00');
    await user.type(field('練量'), '1.5');
    await user.type(field('ビン1 セメントの設定値'), '300.0');

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).not.toHaveBeenCalled();
    expect(field('ビン1 セメントの計量値')).toHaveAttribute('aria-invalid', 'true');
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
  });

  test('ヘッダに誤りがあればアクションを呼ばず項目別のエラーを出す', async () => {
    const { user, register } = setup();

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: '伝票' })).toHaveAttribute('aria-invalid', 'true');
    expect(field('計量時刻')).toHaveAttribute('aria-invalid', 'true');
  });

  test('削除の確認は既定が「いいえ」で、batchKey を送る', async () => {
    const { user, remove } = setup();
    await user.click(rowOf('08:30'));

    await user.click(button('削除'));

    expect(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'いいえ' }),
    ).toHaveFocus();
    await answer(user, 'はい');
    expect(remove).toHaveBeenCalledOnce();
    expect(remove.mock.calls[0]![0].get('batchKey')).toBe(KEY_A);
  });

  test('閉じるで onClose が呼ばれる', async () => {
    const { user, onClose } = setup();

    await user.click(button('閉じる'));

    expect(onClose).toHaveBeenCalledOnce();
  });
});
