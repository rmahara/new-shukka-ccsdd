import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@/domain/result';
import type { PlanRegisterOutcome, PlanRow } from '@/domain/shukka/plan';
import { PlanEditor, type PlanEditorProps } from './PlanEditor';

const ROW_A: PlanRow = {
  shipDate: '2026-12-16',
  shipNo: 1,
  branchNo: 1,
  contractCode: 'C001',
  mixNo: 'M01',
  plannedQuantity: '12.5',
  startTime: '08:30',
  remarks: '朝一番',
  siteName: '東京現場',
  callName: '24-18-20',
};
const ROW_NO_NAMES: PlanRow = {
  ...ROW_A,
  shipNo: 2,
  contractCode: 'C009',
  mixNo: 'M09',
  plannedQuantity: '3',
  startTime: '13:00',
  remarks: null,
  siteName: null,
  callName: null,
};

const CONTRACTS = [
  { code: 'C001', label: 'C001 東京現場' },
  { code: 'C002', label: 'C002 大阪現場' },
];
const MIXES = [
  { code: 'M01', label: 'M01 24-18-20' },
  { code: 'M02', label: 'M02 30-18-20' },
];

const OUTCOME: PlanRegisterOutcome = { shipDate: '2026-12-16', shipNo: 1, branchNo: 1 };

function setup(overrides: Partial<PlanEditorProps> = {}) {
  const register = vi.fn<PlanEditorProps['register']>(
    async (): Promise<Result<PlanRegisterOutcome>> => ({ ok: true, value: OUTCOME }),
  );
  const remove = vi.fn<PlanEditorProps['remove']>(async (): Promise<Result<null>> => ({
    ok: true,
    value: null,
  }));
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <PlanEditor
      rows={[ROW_A, ROW_NO_NAMES]}
      shipDate="2026-12-16"
      contractOptions={CONTRACTS}
      mixOptions={MIXES}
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
  await user.selectOptions(screen.getByRole('combobox', { name: '契約の一覧' }), 'C002');
  await user.selectOptions(screen.getByRole('combobox', { name: '配合の一覧' }), 'M02');
  await user.type(field('予定数量'), '10');
  await user.type(field('開始時刻'), '09:00');
}

describe('PlanEditor', () => {
  test('一覧の列が出て、現場名・呼び方が空の行も表示される(1.1)', () => {
    setup();

    const headers = screen.getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers).toEqual([
      '出荷日',
      '出荷No-枝番',
      '現場名',
      '呼び方',
      '予定数量',
      '開始時刻',
      '備考',
    ]);
    const first = within(rowOf('東京現場'))
      .getAllByRole('cell')
      .map((td) => td.textContent);
    expect(first).toEqual([
      '2026-12-16',
      '001-01',
      '東京現場',
      '24-18-20',
      '12.5',
      '08:30',
      '朝一番',
    ]);
    const second = within(rowOf('002-01'))
      .getAllByRole('cell')
      .map((td) => td.textContent);
    expect(second).toEqual(['2026-12-16', '002-01', '', '', '3', '13:00', '']);
  });

  test('新規の出荷日の初期値はページの日付になる', () => {
    setup({ shipDate: '2026-12-20' });

    expect(field('出荷日')).toHaveValue('2026-12-20');
  });

  test('行の選択で入力欄に反映され、出荷日・契約・配合が読み取り専用になる(2.1)', async () => {
    const { user } = setup();
    expect(field('出荷日')).not.toHaveAttribute('readonly');

    await user.click(rowOf('東京現場'));

    expect(field('出荷日')).toHaveAttribute('readonly');
    expect(field('契約')).toHaveValue('C001');
    expect(field('契約')).toHaveAttribute('readonly');
    expect(field('配合')).toHaveValue('M01');
    expect(field('配合')).toHaveAttribute('readonly');
    expect(field('予定数量')).toHaveValue('12.5');
    expect(field('開始時刻')).toHaveValue('08:30');
    expect(field('備考')).toHaveValue('朝一番');
    expect(field('予定数量')).not.toHaveAttribute('readonly');
  });

  test('新規登録は mode=new の FormData を送り、確認に番号を含めず、通知に「001-01」が出る(1.8, 1.9)', async () => {
    const { user, register } = setup();
    await fillNew(user);

    await user.click(button('登録'));
    const dialog = screen.getByRole('alertdialog');
    expect(dialog.textContent).not.toMatch(/\d/);
    await answer(user, 'はい');

    expect(register).toHaveBeenCalledOnce();
    const fd = register.mock.calls[0]![0];
    expect(Object.fromEntries(fd)).toEqual({
      mode: 'new',
      shipDate: '2026-12-16',
      contractCode: 'C002',
      mixNo: 'M02',
      plannedQuantity: '10',
      startTime: '09:00',
      remarks: '',
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      '登録しました。出荷No-枝番: 001-01',
    );
  });

  test('更新は shipNo と branchNo を送る(2.1)', async () => {
    const { user, register } = setup();
    await user.click(rowOf('東京現場'));
    await user.clear(field('予定数量'));
    await user.type(field('予定数量'), '20');

    await user.click(button('登録'));
    await answer(user, 'はい');

    const fd = register.mock.calls[0]![0];
    expect(Object.fromEntries(fd)).toMatchObject({
      mode: 'update',
      shipDate: '2026-12-16',
      shipNo: '1',
      branchNo: '1',
      contractCode: 'C001',
      mixNo: 'M01',
      plannedQuantity: '20',
    });
  });

  test('新規登録の直後は、採番した番号で更新できる', async () => {
    const { user, register } = setup();
    await fillNew(user);
    await user.click(button('登録'));
    await answer(user, 'はい');
    await screen.findByRole('status');

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).toHaveBeenCalledTimes(2);
    expect(Object.fromEntries(register.mock.calls[1]![0])).toMatchObject({
      mode: 'update',
      shipNo: '1',
      branchNo: '1',
    });
  });

  test('入力に誤りがあればアクションを呼ばず項目別のエラーを出す', async () => {
    const { user, register } = setup();

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).not.toHaveBeenCalled();
    expect(await screen.findAllByRole('alert')).not.toHaveLength(0);
  });

  test('アクションが返した契約・配合の未登録エラーが入力欄の近くに出る(10.1, 10.2)', async () => {
    const register = vi.fn<PlanEditorProps['register']>(
      async (): Promise<Result<PlanRegisterOutcome>> => ({
        ok: false,
        error: {
          kind: 'validation',
          fieldErrors: {
            contractCode: '契約が登録されていません',
            mixNo: '配合が登録されていません',
          },
        },
      }),
    );
    const { user } = setup({ register });
    await fillNew(user);

    await user.click(button('登録'));
    await answer(user, 'はい');

    const contractInput = await screen.findByRole('textbox', { name: '契約' });
    expect(contractInput).toHaveAccessibleDescription('契約が登録されていません');
    expect(screen.getByRole('textbox', { name: '配合' })).toHaveAccessibleDescription(
      '配合が登録されていません',
    );
  });

  test('削除の確認は既定が「いいえ」で、planKey を送る(2.4)', async () => {
    const { user, remove } = setup();
    await user.click(rowOf('東京現場'));

    await user.click(button('削除'));

    expect(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'いいえ' }),
    ).toHaveFocus();
    await answer(user, 'はい');
    expect(remove).toHaveBeenCalledOnce();
    expect(remove.mock.calls[0]![0].get('planKey')).toBe('2026-12-16|1|1');
  });

  test('閉じるで onClose が呼ばれる', async () => {
    const { user, onClose } = setup();

    await user.click(button('閉じる'));

    expect(onClose).toHaveBeenCalledOnce();
  });
});
