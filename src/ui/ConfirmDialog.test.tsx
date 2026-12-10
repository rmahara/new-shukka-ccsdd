import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

const DELETE_MESSAGE = '選択した行を削除します。よろしいですか。';

type Props = Parameters<typeof ConfirmDialog>[0];

const baseProps: Props = {
  open: true,
  message: DELETE_MESSAGE,
  defaultChoice: 'no',
  onAnswer: () => undefined,
};

const getDialog = (): HTMLDialogElement => {
  const dialog = document.querySelector('dialog');
  if (dialog === null) throw new Error('dialog 要素が描画されていません');
  return dialog;
};

describe('ConfirmDialog', () => {
  it('open が false のときはダイアログが閉じている', () => {
    render(<ConfirmDialog {...baseProps} open={false} />);

    expect(getDialog().open).toBe(false);
    expect(screen.queryByRole('button', { name: 'いいえ' })).not.toBeInTheDocument();
  });

  it('削除の確認(既定「いいえ」)を開くと、既定のフォーカスが「いいえ」にある', () => {
    render(<ConfirmDialog {...baseProps} defaultChoice="no" />);

    expect(getDialog().open).toBe(true);
    expect(screen.getByRole('button', { name: 'いいえ' })).toHaveFocus();
  });

  it('既定が「はい」のときは「はい」にフォーカスが当たる', () => {
    render(<ConfirmDialog {...baseProps} defaultChoice="yes" />);

    expect(screen.getByRole('button', { name: 'はい' })).toHaveFocus();
  });

  it('「はい」「いいえ」の押下で、それぞれの回答が 1 回だけ呼び出し元に返る', async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    render(<ConfirmDialog {...baseProps} onAnswer={onAnswer} />);

    await user.click(screen.getByRole('button', { name: 'はい' }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenLastCalledWith('yes');

    await user.click(screen.getByRole('button', { name: 'いいえ' }));
    expect(onAnswer).toHaveBeenCalledTimes(2);
    expect(onAnswer).toHaveBeenLastCalledWith('no');
  });

  it('回答してもダイアログ自身は閉じず、open プロップに従う', async () => {
    const user = userEvent.setup();
    render(<ConfirmDialog {...baseProps} onAnswer={() => undefined} />);

    await user.click(screen.getByRole('button', { name: 'はい' }));

    expect(getDialog().open).toBe(true);
  });

  it('Esc(cancel イベント)は「いいえ」の回答になり、ブラウザ既定の閉じ方はされない', () => {
    const onAnswer = vi.fn();
    render(<ConfirmDialog {...baseProps} defaultChoice="yes" onAnswer={onAnswer} />);
    const dialog = getDialog();

    const cancelEvent = new Event('cancel', { cancelable: true });
    fireEvent(dialog, cancelEvent);

    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith('no');
    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(dialog.open).toBe(true);
  });

  it('メッセージはダイアログの名前・説明として読め、文字列のまま表示される', () => {
    const html = '<b>強調</b>を含む & メッセージ';
    render(<ConfirmDialog {...baseProps} message={html} />);

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveAccessibleDescription(html);
    expect(screen.getByText(html)).toBeInTheDocument();
    expect(dialog.querySelector('b')).toBeNull();
  });

  it('open が false になると閉じ、再び true になると再度開いて既定のフォーカスが当たる', () => {
    const { rerender } = render(<ConfirmDialog {...baseProps} defaultChoice="no" />);
    expect(screen.getByRole('button', { name: 'いいえ' })).toHaveFocus();

    rerender(<ConfirmDialog {...baseProps} open={false} defaultChoice="no" />);
    expect(getDialog().open).toBe(false);

    rerender(<ConfirmDialog {...baseProps} open defaultChoice="yes" />);
    expect(getDialog().open).toBe(true);
    expect(screen.getByRole('button', { name: 'はい' })).toHaveFocus();
  });

  it('背景(ダイアログ自体)のクリックでは回答も閉じる動作も起きない', async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    render(<ConfirmDialog {...baseProps} onAnswer={onAnswer} />);
    const dialog = getDialog();

    await user.click(dialog);

    expect(onAnswer).not.toHaveBeenCalled();
    expect(dialog.open).toBe(true);
  });

  it('Tab で 2 つのボタンを行き来でき、既定ボタンで Enter を押すと既定の回答になる', async () => {
    const user = userEvent.setup();
    const onAnswer = vi.fn();
    render(<ConfirmDialog {...baseProps} defaultChoice="no" onAnswer={onAnswer} />);
    const yes = screen.getByRole('button', { name: 'はい' });
    const no = screen.getByRole('button', { name: 'いいえ' });
    expect(no).toHaveFocus();

    await user.tab({ shift: true });
    expect(yes).toHaveFocus();
    await user.tab();
    expect(no).toHaveFocus();

    act(() => no.focus());
    await user.keyboard('{Enter}');
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenLastCalledWith('no');

    act(() => yes.focus());
    await user.keyboard(' ');
    expect(onAnswer).toHaveBeenCalledTimes(2);
    expect(onAnswer).toHaveBeenLastCalledWith('yes');
  });
});
