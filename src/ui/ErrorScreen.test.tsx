import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ErrorScreen, RENDER_ERROR_MESSAGE } from './ErrorScreen';

describe('ErrorScreen', () => {
  it('渡された文言を role="alert" で表示する', () => {
    render(<ErrorScreen message="固定の文言です" onRetry={() => undefined} />);

    expect(screen.getByRole('alert')).toHaveTextContent('固定の文言です');
  });

  it('再試行ボタンを押すと onRetry が 1 回呼ばれる', async () => {
    const onRetry = vi.fn();
    render(<ErrorScreen message={RENDER_ERROR_MESSAGE} onRetry={onRetry} />);

    await userEvent.click(screen.getByRole('button', { name: '再試行' }));

    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('トップへ戻るリンクがトップ(/)を指す', () => {
    render(<ErrorScreen message={RENDER_ERROR_MESSAGE} onRetry={() => undefined} />);

    expect(screen.getByRole('link', { name: 'トップへ戻る' })).toHaveAttribute('href', '/');
  });

  it('固定文言は処理の失敗を示し、内部情報を連想させる語を含まない', () => {
    expect(RENDER_ERROR_MESSAGE).toContain('処理に失敗しました');
    expect(RENDER_ERROR_MESSAGE).not.toMatch(/SQL|Error|digest|stack/i);
  });
});
