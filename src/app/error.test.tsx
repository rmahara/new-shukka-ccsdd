import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RENDER_ERROR_MESSAGE } from '@/ui/ErrorScreen';
import ErrorPage from './error';

const SECRET_MESSAGE = 'SQLITE_ERROR: no such table at C:\\secret\\path';
const DIGEST = '1234567890digest';

const makeError = (): Error & { digest: string } => {
  const error = Object.assign(new Error(SECRET_MESSAGE), { digest: DIGEST });
  error.stack = `Error: ${SECRET_MESSAGE}\n    at C:\\secret\\path\\file.ts:1:1`;
  return error;
};

describe('app/error.tsx', () => {
  it('内部情報(例外メッセージ・パス・SQL・スタック・digest)を画面に出さない', () => {
    const { container } = render(<ErrorPage error={makeError()} reset={vi.fn()} retry={vi.fn()} />);

    for (const html of [container.textContent ?? '', container.innerHTML]) {
      expect(html).not.toContain('SQLITE');
      expect(html).not.toContain('no such table');
      expect(html).not.toContain('secret');
      expect(html).not.toContain('C:\\');
      expect(html).not.toContain('at ');
      expect(html).not.toContain(DIGEST);
    }
  });

  it('固定文言・再試行ボタン・トップへのリンクを表示し、role="alert" を持つ', () => {
    render(<ErrorPage error={makeError()} reset={vi.fn()} retry={vi.fn()} />);

    expect(screen.getByRole('alert')).toHaveTextContent(RENDER_ERROR_MESSAGE);
    expect(screen.getByRole('button', { name: '再試行' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'トップへ戻る' })).toHaveAttribute('href', '/');
  });

  it('再試行ボタンで retry が呼ばれる(reset は呼ばれない)', async () => {
    const retry = vi.fn();
    const reset = vi.fn();
    render(<ErrorPage error={makeError()} reset={reset} retry={retry} />);

    await userEvent.click(screen.getByRole('button', { name: '再試行' }));

    expect(retry).toHaveBeenCalledTimes(1);
    expect(reset).not.toHaveBeenCalled();
  });

  it('Error でない値が渡されても落ちずに固定文言を表示する', () => {
    render(<ErrorPage error={undefined} reset={vi.fn()} retry={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent(RENDER_ERROR_MESSAGE);
  });
});
