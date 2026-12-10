import type { Db } from '@/server/db/connection';
import { getSchemaVersion } from '@/server/db/migrate';

export type ProbeResult = { readonly status: 'ok'; readonly schemaVersion: string };

/**
 * 渡された接続で問い合わせを実行し、保存先を使える状態か確認する。
 * スキーマが 1 つも適用されていない場合も異常として例外にする。接続の不具合による例外はそのまま投げる。
 */
export function probeDatabase(db: Db): ProbeResult {
  db.prepare('SELECT 1').get();
  const schemaVersion = getSchemaVersion(db);
  if (schemaVersion === null) {
    throw new Error('スキーマが適用されていません');
  }
  return { status: 'ok', schemaVersion };
}
