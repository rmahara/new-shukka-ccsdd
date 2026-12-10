/**
 * Node.js ランタイムの起動時に、サーバーの初期化(設定・DB・マイグレーション)を行う。
 * Node 専用の処理は Edge 向けのバンドルを壊さないよう、すべて動的 import 先(server/startup)に置く。
 * 失敗したときは abortStartup が標準エラーに出し、サーバーを終了コード非 0 で終了させる(起動時のみ)。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { initializeServer, abortStartup } = await import('@/server/startup');
  try {
    initializeServer(process.env);
  } catch (error) {
    abortStartup(error);
  }
}
