'use client';

import { ErrorScreen, RENDER_ERROR_MESSAGE } from '@/ui/ErrorScreen';

type ErrorPageProps = {
  /** 受け取るが画面には出さない(内部情報を出さない方針)。記録は Next.js がサーバー側で行う。 */
  readonly error: unknown;
  readonly reset: () => void;
  readonly retry: () => void;
};

/** ルートレイアウト配下の予期しない描画エラーを、内部情報なしの固定文言で表示する。 */
export default function ErrorPage({ retry }: ErrorPageProps) {
  return <ErrorScreen message={RENDER_ERROR_MESSAGE} onRetry={retry} />;
}
