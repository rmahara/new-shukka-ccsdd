import Database from 'better-sqlite3';

export type ProbeResult = { readonly status: 'ok' };

/** DB ドライバが読み込めて動作することだけを確認する最小版(7.2 で実際の保存先の確認に置き換える)。 */
export function probeDatabase(): ProbeResult {
  const db = new Database(':memory:');
  try {
    db.prepare('SELECT 1').get();
    return { status: 'ok' };
  } finally {
    db.close();
  }
}
