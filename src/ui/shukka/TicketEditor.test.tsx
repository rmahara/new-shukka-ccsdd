import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@/domain/result';
import { shukkaMessages } from '@/domain/shukka/messages';
import type { TicketFormContext, TicketRegisterOutcome, TicketRow } from '@/domain/shukka/ticket';
import { TicketEditor, type TicketEditorProps } from './TicketEditor';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/shukka/tickets',
}));

const ROW_A: TicketRow = {
  shipDate: '2026-12-16',
  shipNo: 1,
  branchNo: 1,
  ticketSeq: 1,
  contractCode: 'C001',
  mixNo: 'M01',
  vehicleNo: '1234',
  producedQuantity: '4.5',
  departureTime: '08:30',
  dailyTicketSeq: 1,
  siteName: '東京現場',
  callName: '24-18-20',
};
const ROW_NO_NAMES: TicketRow = {
  ...ROW_A,
  shipNo: 2,
  ticketSeq: 1,
  vehicleNo: '9999',
  producedQuantity: '3',
  departureTime: '13:00',
  dailyTicketSeq: 0,
  siteName: null,
  callName: null,
};

const CONTEXT: TicketFormContext = {
  date: '2026-12-16',
  nextDailyTicketSeq: 7,
  plans: [
    {
      planKey: '2026-12-16|1|1',
      planNo: '001-01',
      contractCode: 'C001',
      mixNo: 'M01',
      siteName: '東京現場',
      callName: '24-18-20',
      nextTicketSeq: 3,
    },
    {
      planKey: '2026-12-16|2|1',
      planNo: '002-01',
      contractCode: 'C009',
      mixNo: 'M09',
      siteName: null,
      callName: null,
      nextTicketSeq: 1,
    },
  ],
};

const OUTCOME: TicketRegisterOutcome = {
  planKey: { shipDate: '2026-12-16', shipNo: 1, branchNo: 1 },
  ticketSeq: 3,
  dailyTicketSeq: 7,
};

function setup(overrides: Partial<TicketEditorProps> = {}) {
  const register = vi.fn<TicketEditorProps['register']>(
    async (): Promise<Result<TicketRegisterOutcome>> => ({ ok: true, value: OUTCOME }),
  );
  const remove = vi.fn<TicketEditorProps['remove']>(async (): Promise<Result<null>> => ({
    ok: true,
    value: null,
  }));
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <TicketEditor
      rows={[ROW_A, ROW_NO_NAMES]}
      context={CONTEXT}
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
  await user.selectOptions(screen.getByRole('combobox', { name: '予定' }), '2026-12-16|1|1');
  await user.type(field('車番'), '5555');
  await user.type(field('製造量'), '4');
  await user.type(field('発時刻'), '09:00');
}

describe('TicketEditor', () => {
  test('出荷日の入力欄が文脈の日付で出る', () => {
    setup();

    expect(screen.getByLabelText('出荷日')).toHaveValue('2026-12-16');
  });

  test('一覧の列が出て、現場名・呼び方が空の行と累計台数 0 の空欄も表示される(4.1)', () => {
    setup();

    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      '出荷No-枝番',
      '伝票No',
      '現場名',
      '呼び方',
      '車番',
      '製造量',
      '発時刻',
      '当日伝票累計台数',
    ]);
    expect(
      within(rowOf('東京現場'))
        .getAllByRole('cell')
        .map((td) => td.textContent),
    ).toEqual(['001-01', '1', '東京現場', '24-18-20', '1234', '4.5', '08:30', '1']);
    expect(
      within(rowOf('9999'))
        .getAllByRole('cell')
        .map((td) => td.textContent),
    ).toEqual(['002-01', '1', '', '', '9999', '3', '13:00', '']);
  });

  test('予定の選択肢は「出荷No-枝番 現場名 呼び方」で、選ぶと契約・配合と番号の目安が出る(4.2, 4.3)', async () => {
    const { user } = setup();
    const select = screen.getByRole('combobox', { name: '予定' });
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['', '001-01 東京現場 24-18-20', '002-01']);

    await user.selectOptions(select, '2026-12-16|1|1');

    expect(field('契約')).toHaveValue('C001');
    expect(field('契約')).toHaveAttribute('readonly');
    expect(field('配合')).toHaveValue('M01');
    expect(field('配合')).toHaveAttribute('readonly');
    expect(field('次の伝票No(目安)')).toHaveValue('3');
    expect(field('次の当日伝票累計台数(目安)')).toHaveValue('7');
  });

  test('その日の予定がなければ案内を出し、登録できない(4.4)', () => {
    setup({ rows: [], context: { ...CONTEXT, plans: [] } });

    expect(screen.getByText(shukkaMessages.noPlansOnDay)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '登録' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '閉じる' })).toBeEnabled();
  });

  test('行の選択で更新になり、予定・契約・配合は読み取り専用、車番・製造量・発時刻だけ変えられる(5.3)', async () => {
    const { user } = setup();

    await user.click(rowOf('東京現場'));

    expect(screen.getByRole('combobox', { name: '予定' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: '予定' })).toHaveValue('2026-12-16|1|1');
    expect(field('契約')).toHaveValue('C001');
    expect(field('契約')).toHaveAttribute('readonly');
    expect(field('配合')).toHaveAttribute('readonly');
    expect(field('車番')).toHaveValue('1234');
    expect(field('車番')).not.toHaveAttribute('readonly');
    expect(field('製造量')).toHaveValue('4.5');
    expect(field('製造量')).not.toHaveAttribute('readonly');
    expect(field('発時刻')).toHaveValue('08:30');
    expect(field('発時刻')).not.toHaveAttribute('readonly');
  });

  test('新規登録は mode=new と planKey を送り、通知に出荷No-枝番と伝票No が出る(4.11)', async () => {
    const { user, register } = setup();
    await fillNew(user);

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).toHaveBeenCalledOnce();
    expect(Object.fromEntries(register.mock.calls[0]![0])).toEqual({
      mode: 'new',
      planKey: '2026-12-16|1|1',
      vehicleNo: '5555',
      producedQuantity: '4',
      departureTime: '09:00',
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      '登録しました。出荷No-枝番: 001-01 / 伝票No: 3',
    );
  });

  test('更新は mode=update と ticketKey を送る', async () => {
    const { user, register } = setup();
    await user.click(rowOf('東京現場'));
    await user.clear(field('車番'));
    await user.type(field('車番'), '7777');

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(Object.fromEntries(register.mock.calls[0]![0])).toEqual({
      mode: 'update',
      ticketKey: '2026-12-16|1|1|1',
      vehicleNo: '7777',
      producedQuantity: '4.5',
      departureTime: '08:30',
    });
  });

  test('新規登録の直後は、採番した伝票で更新できる', async () => {
    const { user, register } = setup();
    await fillNew(user);
    await user.click(button('登録'));
    await answer(user, 'はい');
    await screen.findByRole('status');

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(Object.fromEntries(register.mock.calls[1]![0])).toMatchObject({
      mode: 'update',
      ticketKey: '2026-12-16|1|1|3',
    });
  });

  test('新規登録の直後も、契約・配合が読み取り専用で表示される', async () => {
    const { user } = setup();
    await fillNew(user);
    await user.click(button('登録'));
    await answer(user, 'はい');
    await screen.findByRole('status');

    expect(field('契約')).toHaveValue('C001');
    expect(field('契約')).toHaveAttribute('readonly');
    expect(field('配合')).toHaveValue('M01');
    expect(field('配合')).toHaveAttribute('readonly');
  });

  test('新規登録の直後に削除すると、採番した ticketKey が送られる', async () => {
    const { user, remove } = setup();
    await fillNew(user);
    await user.click(button('登録'));
    await answer(user, 'はい');
    await screen.findByRole('status');

    await user.click(button('削除'));
    await answer(user, 'はい');

    expect(remove.mock.calls[0]![0].get('ticketKey')).toBe('2026-12-16|1|1|3');
  });

  test('現場名・呼び方が無い予定も選べ、契約・配合が出る', async () => {
    const { user } = setup();

    await user.selectOptions(screen.getByRole('combobox', { name: '予定' }), '2026-12-16|2|1');

    expect(field('契約')).toHaveValue('C009');
    expect(field('配合')).toHaveValue('M09');
  });

  test('入力に誤りがあればアクションを呼ばず項目別のエラーを出す', async () => {
    const { user, register } = setup();

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).not.toHaveBeenCalled();
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
  });

  test('削除の確認は既定が「いいえ」で、ticketKey を送る', async () => {
    const { user, remove } = setup();
    await user.click(rowOf('東京現場'));

    await user.click(button('削除'));

    expect(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'いいえ' }),
    ).toHaveFocus();
    await answer(user, 'はい');
    expect(remove).toHaveBeenCalledOnce();
    expect(remove.mock.calls[0]![0].get('ticketKey')).toBe('2026-12-16|1|1|1');
  });

  test('閉じるで onClose が呼ばれる', async () => {
    const { user, onClose } = setup();

    await user.click(button('閉じる'));

    expect(onClose).toHaveBeenCalledOnce();
  });
});
