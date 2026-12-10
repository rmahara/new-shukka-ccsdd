import type { Db } from '@/server/db/connection';
import { probeDatabase } from '@/server/db/health-probe';
import { logUnexpected, type UnexpectedContext } from '@/server/logging/logger';

const HTTP_OK = 200;
const HTTP_SERVICE_UNAVAILABLE = 503;

export type HealthBody =
  { readonly status: 'ok'; readonly schemaVersion: string } | { readonly status: 'unavailable' };

export interface HealthResult {
  readonly status: number;
  readonly body: HealthBody;
}

type LogUnexpected = (context: UnexpectedContext, error: unknown) => void;

/**
 * 単一接続(getDb)を使い回して保存先の状態を確認する。失敗の原因はログにだけ残し、
 * 応答には内部情報(パス・SQL・例外メッセージ)を含めない。
 */
export function checkHealth(getDb: () => Db, log: LogUnexpected = logUnexpected): HealthResult {
  try {
    return { status: HTTP_OK, body: probeDatabase(getDb()) };
  } catch (error) {
    try {
      log({ operation: 'health', requestId: crypto.randomUUID() }, error);
    } catch {
      // 記録の失敗でヘルスチェックの応答を壊さない
    }
    return { status: HTTP_SERVICE_UNAVAILABLE, body: { status: 'unavailable' } };
  }
}
