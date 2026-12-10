'use client';

import { ErrorScreen, RENDER_ERROR_MESSAGE } from '@/ui/ErrorScreen';

type GlobalErrorProps = {
  /** 受け取るが画面には出さない(内部情報を出さない方針)。 */
  readonly error: unknown;
  readonly reset: () => void;
  readonly retry: () => void;
};

/** ルートレイアウト自体のエラー。レイアウトを置き換えるため html/body を自前で描画する。 */
export default function GlobalError({ retry }: GlobalErrorProps) {
  return (
    <html lang="ja">
      <body>
        <ErrorScreen message={RENDER_ERROR_MESSAGE} onRetry={retry} />
      </body>
    </html>
  );
}
