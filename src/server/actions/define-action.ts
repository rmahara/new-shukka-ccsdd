import type { z } from 'zod';
import { err, ok, type Result } from '@/domain/result';
import { toFieldErrors } from '@/domain/validation';
import { classifyError, type ActionMessages } from '@/server/actions/classify-error';
import { revalidateAppPath } from '@/server/actions/revalidate';
import { getDb, type Db } from '@/server/db/connection';
import { runInTransaction } from '@/server/db/transaction';
import { logUnexpected, type UnexpectedContext } from '@/server/logging/logger';

export {
  ActionFailure,
  BUSY_MESSAGE,
  DEFAULT_MESSAGES,
  NotFoundError,
  UNAVAILABLE_MESSAGE,
  UNEXPECTED_MESSAGE,
  type ActionMessages,
} from '@/server/actions/classify-error';

/** Promise を返す handler を型で弾く(better-sqlite3 は同期 API)。 */
type SyncResult<T> = T extends PromiseLike<unknown> ? never : T;

export interface ActionSpec<S extends z.ZodType, T> {
  /** ログ用の操作名。 */
  readonly name: string;
  /** 画面と共有するスキーマ。 */
  readonly schema: S;
  /** トランザクション内で実行する(同期関数のみ)。 */
  readonly handler: (input: z.output<S>, tx: Db) => SyncResult<T>;
  /** 業務画面が既定の文言を上書きする。 */
  readonly messages?: ActionMessages | undefined;
  /** 成功後に再取得を要求するパス(7.12)。失敗時は要求しない。 */
  readonly revalidate?: readonly string[] | undefined;
}

export interface ActionDeps {
  readonly getDb: () => Db;
  /** 既定は pino の logUnexpected。 */
  readonly logUnexpected?: (context: UnexpectedContext, error: unknown) => void;
  /** 既定は next/cache の revalidatePath。 */
  readonly revalidate?: (path: string) => void;
}

/**
 * FormData を検証前のオブジェクトにする。同名キーが複数あれば配列、1つなら単独の値にする。
 * File はそのまま渡す(文字列のスキーマでは検証エラーになる)。
 */
export function formDataToObject(formData: FormData): Record<string, unknown> {
  const entries: [string, unknown][] = [];
  for (const key of new Set(formData.keys())) {
    const values = formData.getAll(key);
    entries.push([key, values.length === 1 ? values[0] : values]);
  }
  return Object.fromEntries(entries);
}

/** 記録の失敗を結果に影響させない(logUnexpected 自体も握りつぶすが、差し替えに備える)。 */
function safeLog(
  log: (context: UnexpectedContext, error: unknown) => void,
  context: UnexpectedContext,
  error: unknown,
): void {
  try {
    log(context, error);
  } catch {
    // 記録の失敗で利用者への結果を壊さない
  }
}

/** DB の取得先・ログ・再取得を差し替えられる実体(テストは一時 DB とスパイを注入する)。 */
export function createAction(deps: ActionDeps) {
  const log = deps.logUnexpected ?? logUnexpected;
  const revalidate = deps.revalidate ?? revalidateAppPath;

  return function action<S extends z.ZodType, T>(
    spec: ActionSpec<S, T>,
  ): (formData: FormData) => Promise<Result<T>> {
    return (formData) => {
      const context: UnexpectedContext = {
        operation: spec.name,
        requestId: crypto.randomUUID(),
      };
      try {
        const parsed = spec.schema.safeParse(formDataToObject(formData));
        if (!parsed.success) {
          return Promise.resolve(
            err({ kind: 'validation', fieldErrors: toFieldErrors(parsed.error) }),
          );
        }
        const input: z.output<S> = parsed.data;
        const value = runInTransaction<T>(deps.getDb(), (tx) => spec.handler(input, tx));
        // コミット後の再取得の失敗は保存済みの成功を取り消せないため、結果は成功のまま記録だけ残す
        for (const path of spec.revalidate ?? []) {
          try {
            revalidate(path);
          } catch (revalidateError: unknown) {
            safeLog(log, context, revalidateError);
          }
        }
        return Promise.resolve(ok(value));
      } catch (error: unknown) {
        const classified = classifyError(error, spec.messages);
        if (classified.shouldLog) safeLog(log, context, error);
        return Promise.resolve(err(classified.error));
      }
    };
  };
}

/**
 * Server Action の共通ラッパー(既定で getDb() を使う)。'use server' はここには付けず、
 * 公開する関数を定義する各 spec の actions ファイルが付ける。
 */
export const defineAction = createAction({ getDb });
