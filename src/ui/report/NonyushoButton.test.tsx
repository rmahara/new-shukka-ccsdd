import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { reportMessages } from '@/domain/report/messages';
import { NonyushoButton } from './NonyushoButton';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

beforeEach(() => push.mockClear());
afterEach(cleanup);

const button = () => screen.getByRole('button', { name: '納入書' });

describe('NonyushoButton', () => {
  test('「納入書」ボタンがアクセシブルな名前を持つ type=button で出る', () => {
    render(<NonyushoButton selectedKey={null} />);

    expect(button()).toHaveAttribute('type', 'button');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('未選択でクリックすると、role=alert でメッセージを出し、遷移しない(2.3)', async () => {
    const user = userEvent.setup();
    render(<NonyushoButton selectedKey={null} />);

    await user.click(button());

    expect(screen.getByRole('alert')).toHaveTextContent(reportMessages.nonyushoNotSelected);
    expect(push).not.toHaveBeenCalled();
  });

  test('選択中でクリックすると、伝票キーをエンコードした納入書の URL へ遷移する(2.1)', async () => {
    const user = userEvent.setup();
    render(<NonyushoButton selectedKey="2026-12-01|1|1|1" />);

    await user.click(button());

    expect(push).toHaveBeenCalledExactlyOnceWith('/report/nonyusho?ticket=2026-12-01%7C1%7C1%7C1');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  test('保存前の新規入力(予定キー + 区切りだけ)は未選択と同じ扱いにする', async () => {
    const user = userEvent.setup();
    render(<NonyushoButton selectedKey="2026-12-01|1|1|" />);

    await user.click(button());

    expect(screen.getByRole('alert')).toHaveTextContent(reportMessages.nonyushoNotSelected);
    expect(push).not.toHaveBeenCalled();
  });

  test('選択が変わるとメッセージが消える', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<NonyushoButton selectedKey={null} />);
    await user.click(button());
    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(<NonyushoButton selectedKey="2026-12-01|1|1|1" />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
