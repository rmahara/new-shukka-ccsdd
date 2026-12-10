import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RENDER_ERROR_MESSAGE } from '@/ui/ErrorScreen';
import GlobalError from './global-error';

const SECRET_MESSAGE = 'SQLITE_ERROR: no such table at C:\\secret\\path';

// <html> は DOM コンテナ内に描画できないため、サーバー描画の文字列で外枠を検査する
const renderHtml = (error: unknown): string =>
  renderToStaticMarkup(<GlobalError error={error} reset={vi.fn()} retry={vi.fn()} />);

describe('app/global-error.tsx', () => {
  it('<html lang="ja"> と <body> を自前で描画する', () => {
    const html = renderHtml(new Error(SECRET_MESSAGE));

    expect(html).toMatch(/^<html lang="ja">/);
    expect(html).toContain('<body');
    expect(html).toContain('</body></html>');
  });

  it('固定文言・再試行ボタン・トップへのリンク・role="alert" を含む', () => {
    const html = renderHtml(new Error(SECRET_MESSAGE));

    expect(html).toContain(RENDER_ERROR_MESSAGE);
    expect(html).toContain('role="alert"');
    expect(html).toContain('再試行');
    expect(html).toContain('href="/"');
  });

  it('内部情報(例外メッセージ・パス・SQL)を出力しない', () => {
    const error = Object.assign(new Error(SECRET_MESSAGE), { digest: 'abc123digest' });
    const html = renderHtml(error);

    expect(html).not.toContain('SQLITE');
    expect(html).not.toContain('secret');
    expect(html).not.toContain('abc123digest');
  });

  it('エラーが Error でなくても落ちない', () => {
    expect(renderHtml(null)).toContain(RENDER_ERROR_MESSAGE);
  });
});
