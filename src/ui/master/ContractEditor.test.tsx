import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { ContractRow } from '@/domain/master/contract';
import type { Result } from '@/domain/result';
import { ContractEditor, type ContractEditorProps } from './ContractEditor';

const TOKYO: ContractRow = {
  contractCode: 'C001',
  contractorName: '東京建設',
  siteName: '東京現場',
  siteAddress: '東京都千代田区',
  phone: '03-1234-5678',
  remarks: null,
};
const OSAKA: ContractRow = {
  contractCode: 'C002',
  contractorName: '大阪建設',
  siteName: '大阪現場',
  siteAddress: null,
  phone: null,
  remarks: '備考あり',
};

function setup(overrides: Partial<ContractEditorProps> = {}) {
  const register = vi.fn<ContractEditorProps['register']>(
    async (): Promise<Result<ContractRow>> => ({ ok: true, value: TOKYO }),
  );
  const remove = vi.fn<ContractEditorProps['remove']>(async (): Promise<Result<null>> => ({
    ok: true,
    value: null,
  }));
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <ContractEditor
      rows={[TOKYO, OSAKA]}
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

describe('ContractEditor', () => {
  test('新規・登録・削除・閉じるの操作があり、閉じるで onClose が呼ばれる(11.1)', async () => {
    const { user, onClose } = setup();

    expect(button('新規')).toBeEnabled();
    expect(button('登録')).toBeEnabled();
    expect(button('削除')).toBeDisabled();
    await user.click(button('閉じる'));

    expect(onClose).toHaveBeenCalledOnce();
  });

  test('一覧に契約コード・施工者名・現場名が出て、行の選択で入力欄に反映される(11.2)', async () => {
    const { user } = setup();

    await user.click(rowOf('東京建設'));

    expect(field('契約コード')).toHaveValue('C001');
    expect(field('施工者名')).toHaveValue('東京建設');
    expect(field('現場名')).toHaveValue('東京現場');
    expect(field('現場住所')).toHaveValue('東京都千代田区');
    expect(field('電話番号')).toHaveValue('03-1234-5678');
    expect(field('備考')).toHaveValue('');
  });

  test('更新状態では契約コードが固定され、新規では入力できる(1.2)', async () => {
    const { user } = setup();
    expect(field('契約コード')).not.toHaveAttribute('readonly');

    await user.click(rowOf('大阪建設'));
    await user.type(field('契約コード'), 'X');

    expect(field('契約コード')).toHaveAttribute('readonly');
    expect(field('契約コード')).toHaveValue('C002');
  });

  test('入力に誤りがあるとサーバーを呼ばず、項目別のエラーが出る(1.5, 1.6)', async () => {
    const { user, register } = setup();
    await user.type(field('契約コード'), 'あ');
    await user.type(field('電話番号'), 'abc');

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).not.toHaveBeenCalled();
    expect(
      await screen.findByText('契約コードは半角英数字とハイフンで入力してください。'),
    ).toBeVisible();
    expect(screen.getByText('施工者名を入力してください。')).toBeVisible();
    expect(screen.getByText('現場名を入力してください。')).toBeVisible();
    expect(field('契約コード')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/電話番号は半角数字とハイフン/)).toBeVisible();
  });

  test('有効な入力では mode 付きの FormData で register が呼ばれ、成功が表示される(1.1)', async () => {
    const { user, register } = setup();
    await user.type(field('契約コード'), 'C100');
    await user.type(field('施工者名'), '新規建設');
    await user.type(field('現場名'), '新規現場');

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).toHaveBeenCalledOnce();
    const fd = register.mock.calls[0]![0];
    expect(fd.get('mode')).toBe('new');
    expect(fd.get('contractCode')).toBe('C100');
    expect(fd.get('contractorName')).toBe('新規建設');
    expect(fd.get('siteName')).toBe('新規現場');
    expect(fd.get('siteAddress')).toBe('');
    expect(await screen.findByRole('status')).toHaveTextContent('登録しました。');
  });

  test('更新状態の登録では mode が update になる', async () => {
    const { user, register } = setup();
    await user.click(rowOf('大阪建設'));

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register.mock.calls[0]![0].get('mode')).toBe('update');
    expect(register.mock.calls[0]![0].get('contractCode')).toBe('C002');
  });

  test('サーバーの失敗(conflict)のメッセージが表示される', async () => {
    const { user } = setup({
      register: async () => ({
        ok: false,
        error: { kind: 'conflict', message: 'すでに登録されています。一覧から選んでください。' },
      }),
    });
    await user.type(field('契約コード'), 'C001');
    await user.type(field('施工者名'), 'A');
    await user.type(field('現場名'), 'B');

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'すでに登録されています。一覧から選んでください。',
    );
  });

  test('サーバーが返した項目別エラーも表示される', async () => {
    const { user } = setup({
      register: async () => ({
        ok: false,
        error: { kind: 'validation', fieldErrors: { siteName: 'サーバー側の現場名エラー' } },
      }),
    });
    await user.click(rowOf('東京建設'));

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(await screen.findByText('サーバー側の現場名エラー')).toBeVisible();
  });

  test('削除の確認は既定が「いいえ」で、「いいえ」では remove を呼ばない', async () => {
    const { user, remove } = setup();
    await user.click(rowOf('東京建設'));

    await user.click(button('削除'));

    expect(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'いいえ' }),
    ).toHaveFocus();
    await answer(user, 'いいえ');
    expect(remove).not.toHaveBeenCalled();
  });

  test('削除の確認で「はい」を選ぶと contractCode 付きの FormData で remove が呼ばれる', async () => {
    const { user, remove } = setup();
    await user.click(rowOf('東京建設'));
    await user.click(button('削除'));

    await answer(user, 'はい');

    expect(remove).toHaveBeenCalledOnce();
    expect(remove.mock.calls[0]![0].get('contractCode')).toBe('C001');
    expect(await screen.findByRole('status')).toHaveTextContent('削除しました。');
  });

  test('削除がブロックされた(reference)メッセージが表示される', async () => {
    const { user } = setup({
      remove: async () => ({
        ok: false,
        error: { kind: 'reference', message: 'この契約は出荷予定が 2 件あるため削除できません。' },
      }),
    });
    await user.click(rowOf('東京建設'));
    await user.click(button('削除'));

    await answer(user, 'はい');

    expect(await screen.findByRole('alert')).toHaveTextContent('削除できません');
  });
});
