import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, test, vi } from 'vitest';
import type { BinRegisterOutcome, BinRow } from '@/domain/master/bin';
import { masterMessages } from '@/domain/master/messages';
import type { Result } from '@/domain/result';
import { BinEditor, type BinEditorProps } from './BinEditor';

const CEMENT: BinRow = {
  binNo: 1,
  materialKind: 1,
  materialName: 'N セメント',
  weighDecimals: 1,
  isActive: true,
  binSymbol: 'C1',
};
const POWDER: BinRow = {
  binNo: 2,
  materialKind: 2,
  materialName: '膨張材',
  weighDecimals: 2,
  isActive: true,
  binSymbol: 'A1',
};
const LIQUID: BinRow = {
  binNo: 7,
  materialKind: 6,
  materialName: 'AE 減水剤',
  weighDecimals: 0,
  isActive: false,
  binSymbol: 'L1',
};

const saved = (row: BinRow): Result<BinRegisterOutcome> => ({
  ok: true,
  value: { status: 'saved', row },
});
const needsConfirmation: Result<BinRegisterOutcome> = {
  ok: true,
  value: { status: 'needs_confirmation', message: masterMessages.binDecimalsReduceWarning },
};

function setup(overrides: Partial<BinEditorProps> = {}) {
  const register = vi.fn<BinEditorProps['register']>(async () => saved(CEMENT));
  const remove = vi.fn<BinEditorProps['remove']>(async (): Promise<Result<null>> => ({
    ok: true,
    value: null,
  }));
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(
    <BinEditor
      rows={[CEMENT, POWDER, LIQUID]}
      register={register}
      remove={remove}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { user, register, remove, onClose };
}

const button = (name: string) => screen.getByRole('button', { name });
const text = (name: string) => screen.getByRole('textbox', { name });
const kindSelect = () => screen.getByRole('combobox', { name: '材料区分' });
const activeBox = () => screen.getByRole('checkbox', { name: '使用' });
const rowOf = (name: string) => screen.getByRole('row', { name: new RegExp(name) });
const answer = async (user: ReturnType<typeof userEvent.setup>, name: 'はい' | 'いいえ') =>
  user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name }));

async function fillNewBin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(text('ビン番号'), '3');
  await user.selectOptions(kindSelect(), '4');
  await user.type(text('材料名'), '川砂');
  await user.type(text('ビン記号'), 'S1');
  await user.type(text('計量値の小数桁'), '2');
}

describe('BinEditor', () => {
  test('新規・登録・削除・閉じるの操作があり、閉じるで onClose が呼ばれる(11.1)', async () => {
    const { user, onClose } = setup();

    expect(button('新規')).toBeEnabled();
    expect(button('登録')).toBeEnabled();
    expect(button('削除')).toBeDisabled();
    await user.click(button('閉じる'));

    expect(onClose).toHaveBeenCalledOnce();
  });

  test('新規では「使用」が既定でオンになる(3.7)', async () => {
    const { user } = setup();
    expect(activeBox()).toBeChecked();

    await user.click(rowOf('AE 減水剤'));
    expect(activeBox()).not.toBeChecked();
    await user.click(button('新規'));

    expect(activeBox()).toBeChecked();
  });

  test('材料区分は 1〜6 の順に並び、混和材と混和剤が区別されるラベルで表示される(3.10)', () => {
    setup();

    const labels = within(kindSelect())
      .getAllByRole('option')
      .map((option) => option.textContent);

    expect(labels).toEqual([
      '選択してください',
      'セメント',
      '混和材(粉体)',
      '水',
      '細骨材',
      '粗骨材',
      '混和剤(液体)',
    ]);
  });

  test('一覧にビン番号・区分・材料名・ビン記号・小数桁・使用が出て、行の選択で入力欄に反映される(11.2)', async () => {
    const { user } = setup();
    expect(rowOf('AE 減水剤')).toHaveTextContent('混和剤(液体)');
    expect(rowOf('AE 減水剤')).toHaveTextContent('未使用');

    await user.click(rowOf('膨張材'));

    expect(text('ビン番号')).toHaveValue('2');
    expect(kindSelect()).toHaveValue('2');
    expect(text('材料名')).toHaveValue('膨張材');
    expect(text('ビン記号')).toHaveValue('A1');
    expect(text('計量値の小数桁')).toHaveValue('2');
    expect(activeBox()).toBeChecked();
  });

  test('更新状態ではビン番号が固定され、FormData に binNo が入る(3.9)', async () => {
    const { user, register } = setup();
    expect(text('ビン番号')).not.toHaveAttribute('readonly');

    await user.click(rowOf('膨張材'));
    await user.type(text('ビン番号'), '9');

    expect(text('ビン番号')).toHaveAttribute('readonly');
    expect(text('ビン番号')).toHaveValue('2');
    await user.click(button('登録'));
    await answer(user, 'はい');
    expect(register.mock.calls[0]![0].get('binNo')).toBe('2');
    expect(register.mock.calls[0]![0].get('mode')).toBe('update');
  });

  test('入力に誤りがあるとサーバーを呼ばず、項目別のエラーが出る(3.1)', async () => {
    const { user, register } = setup();
    await user.type(text('ビン記号'), 'あ');

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).not.toHaveBeenCalled();
    expect(await screen.findByText('ビン番号を入力してください。')).toBeVisible();
    expect(screen.getByText('材料区分を選んでください。')).toBeVisible();
    expect(screen.getByText('材料名を入力してください。')).toBeVisible();
    expect(screen.getByText(/ビン記号は半角英数字/)).toBeVisible();
    expect(screen.getByText('計量値の小数桁を入力してください。')).toBeVisible();
    expect(text('ビン記号')).toHaveAttribute('aria-invalid', 'true');
    expect(kindSelect()).toHaveAttribute('aria-invalid', 'true');
  });

  test('有効な入力では mode と各キー付きの FormData で register が呼ばれ、成功が表示される(3.1)', async () => {
    const { user, register } = setup();
    await fillNewBin(user);

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register).toHaveBeenCalledOnce();
    const fd = register.mock.calls[0]![0];
    expect(fd.get('mode')).toBe('new');
    expect(fd.get('binNo')).toBe('3');
    expect(fd.get('materialKind')).toBe('4');
    expect(fd.get('materialName')).toBe('川砂');
    expect(fd.get('binSymbol')).toBe('S1');
    expect(fd.get('weighDecimals')).toBe('2');
    expect(fd.get('isActive')).toBe('on');
    expect(fd.get('confirmedDecimalsReduction')).toBeNull();
    expect(await screen.findByRole('status')).toHaveTextContent('登録しました。');
  });

  test('「使用」を外すと isActive が真として送られない', async () => {
    const { user, register } = setup();
    await fillNewBin(user);
    await user.click(activeBox());

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(register.mock.calls[0]![0].get('isActive')).toBeNull();
  });

  test('確認が必要な結果では桁減らしの警告が「いいえ」既定で出て、「はい」で確認済みの印付きで再送信される(4.1, 4.2)', async () => {
    const register = vi
      .fn<BinEditorProps['register']>()
      .mockResolvedValueOnce(needsConfirmation)
      .mockResolvedValueOnce(saved({ ...CEMENT, weighDecimals: 0 }));
    const { user } = setup({ register });
    await user.click(rowOf('N セメント'));
    await user.clear(text('計量値の小数桁'));
    await user.type(text('計量値の小数桁'), '0');

    await user.click(button('登録'));
    await answer(user, 'はい');

    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(masterMessages.binDecimalsReduceWarning);
    expect(within(dialog).getByRole('button', { name: 'いいえ' })).toHaveFocus();
    expect(register).toHaveBeenCalledOnce();

    await answer(user, 'はい');

    expect(await screen.findByRole('status')).toHaveTextContent('登録しました。');
    expect(register).toHaveBeenCalledTimes(2);
    const first = register.mock.calls[0]![0];
    const second = register.mock.calls[1]![0];
    expect(first.get('confirmedDecimalsReduction')).toBeNull();
    expect(second.get('confirmedDecimalsReduction')).toBe('on');
    for (const key of ['mode', 'binNo', 'materialKind', 'materialName', 'binSymbol']) {
      expect(second.get(key)).toBe(first.get(key));
    }
    expect(second.get('weighDecimals')).toBe('0');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  test('桁減らしの警告で「いいえ」を選ぶと再送信せず、小数桁の項目エラーになる(4.3)', async () => {
    const register = vi.fn<BinEditorProps['register']>().mockResolvedValue(needsConfirmation);
    const { user } = setup({ register });
    await user.click(rowOf('N セメント'));
    await user.clear(text('計量値の小数桁'));
    await user.type(text('計量値の小数桁'), '0');
    await user.click(button('登録'));
    await answer(user, 'はい');
    await screen.findByRole('alertdialog');

    await answer(user, 'いいえ');

    expect(await screen.findByText(masterMessages.binDecimalsReduceDeclined)).toBeVisible();
    expect(text('計量値の小数桁')).toHaveAttribute('aria-invalid', 'true');
    expect(register).toHaveBeenCalledOnce();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  test('桁減らしの警告は Esc でも「いいえ」と同じ扱いになる(4.3)', async () => {
    const register = vi.fn<BinEditorProps['register']>().mockResolvedValue(needsConfirmation);
    const { user } = setup({ register });
    await user.click(rowOf('N セメント'));
    await user.click(button('登録'));
    await answer(user, 'はい');
    await screen.findByRole('alertdialog');

    // jsdom は Esc から cancel を発火しないため、ブラウザが出す cancel イベントを直接送る。
    fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }));

    expect(await screen.findByText(masterMessages.binDecimalsReduceDeclined)).toBeVisible();
    expect(register).toHaveBeenCalledOnce();
  });

  describe('桁減らしの確認を閉じた後のフォーカス(7.2)', () => {
    /** 桁減らしの確認が出るところまで進める。 */
    async function openReduction(register: BinEditorProps['register']) {
      const { user } = setup({ register });
      await user.click(rowOf('N セメント'));
      await user.click(button('登録'));
      await answer(user, 'はい');
      await screen.findByRole('alertdialog');
      return user;
    }
    const needsConfirm = () =>
      vi.fn<BinEditorProps['register']>().mockResolvedValue(needsConfirmation);

    test('「いいえ」で閉じ、送信が終わると「登録」ボタンにフォーカスが戻る', async () => {
      const user = await openReduction(needsConfirm());
      await answer(user, 'いいえ');
      await screen.findByText(masterMessages.binDecimalsReduceDeclined);
      await waitFor(() => expect(button('登録')).toHaveFocus());
    });

    test('Esc で閉じ、送信が終わると「登録」ボタンにフォーカスが戻る', async () => {
      await openReduction(needsConfirm());
      fireEvent(screen.getByRole('alertdialog'), new Event('cancel', { cancelable: true }));
      await screen.findByText(masterMessages.binDecimalsReduceDeclined);
      await waitFor(() => expect(button('登録')).toHaveFocus());
    });

    test('「はい」で保存できたあとも「登録」ボタンにフォーカスが戻る', async () => {
      const register = vi
        .fn<BinEditorProps['register']>()
        .mockResolvedValueOnce(needsConfirmation)
        .mockResolvedValueOnce(saved(CEMENT));
      const user = await openReduction(register);
      await answer(user, 'はい');
      await screen.findByRole('status');
      await waitFor(() => expect(button('登録')).toHaveFocus());
    });
  });

  test('サーバーの失敗(conflict)のメッセージが表示される', async () => {
    const { user } = setup({
      register: async () => ({
        ok: false,
        error: { kind: 'conflict', message: masterMessages.binNoDuplicate },
      }),
    });
    await fillNewBin(user);

    await user.click(button('登録'));
    await answer(user, 'はい');

    expect(await screen.findByRole('alert')).toHaveTextContent(masterMessages.binNoDuplicate);
  });

  test('削除の確認は既定が「いいえ」で、「いいえ」では remove を呼ばない(5.1)', async () => {
    const { user, remove } = setup();
    await user.click(rowOf('N セメント'));

    await user.click(button('削除'));

    expect(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'いいえ' }),
    ).toHaveFocus();
    await answer(user, 'いいえ');
    expect(remove).not.toHaveBeenCalled();
  });

  test('削除の確認で「はい」を選ぶと binNo 付きの FormData で remove が呼ばれる(5.1)', async () => {
    const { user, remove } = setup();
    await user.click(rowOf('N セメント'));
    await user.click(button('削除'));

    await answer(user, 'はい');

    expect(remove).toHaveBeenCalledOnce();
    expect(remove.mock.calls[0]![0].get('binNo')).toBe('1');
    expect(await screen.findByRole('status')).toHaveTextContent('削除しました。');
  });

  test('削除がブロックされた(reference)メッセージが表示される', async () => {
    const message = masterMessages.binDeleteBlocked(2, 1);
    const { user } = setup({
      remove: async () => ({ ok: false, error: { kind: 'reference', message } }),
    });
    await user.click(rowOf('N セメント'));
    await user.click(button('削除'));

    await answer(user, 'はい');

    expect(await screen.findByRole('alert')).toHaveTextContent('削除できません');
  });
});
