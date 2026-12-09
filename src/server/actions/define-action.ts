import type { z } from 'zod';
import { err, ok, type AppError, type Result } from '@/domain/result';
import { toFieldErrors } from '@/domain/validation';
import { getDb, type Db } from '@/server/db/connection';
import { mapDbError } from '@/server/db/error-map';
import { runInTransaction } from '@/server/db/transaction';

/** handler が投げる。更新・削除の対象がすでに無いことを表し、not_found に変換される。 */
export class NotFoundError extends Error {
  constructor(message = '対象のデータが見つかりません') {
    super(message);
    this.name = 'NotFoundError';
  }
}

type OverridableKind = 'conflict' | 'reference' | 'not_found';
export type ActionMessages = Partial<Record<OverridableKind, string>>;

export const DEFAULT_MESSAGES: Readonly<Record<OverridableKind, string>> = {
  conflict: 'すでに登録されています',
  reference: '関連するデータがあるため操作できません',
  not_found: 'ほかの利用者が削除した可能性があります',
};

/** 暫定の固定文言(5.2 で busy/unavailable/unexpected ごとの文言とログ記録に差し替える)。 */
export const UNEXPECTED_MESSAGE = '処理に失敗しました。時間をおいて再度お試しください。';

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
}

export interface ActionDeps {
  readonly getDb: () => Db;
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

/** 例外を AppError に分類する。5.2 でここに busy/unavailable の変換とログ記録を足す。 */
function classifyError(error: unknown, messages: ActionMessages | undefined): AppError {
  if (error instanceof NotFoundError) {
    return { kind: 'not_found', message: messages?.not_found ?? DEFAULT_MESSAGES.not_found };
  }
  const { kind } = mapDbError(error);
  if (kind === 'conflict' || kind === 'reference') {
    return { kind, message: messages?.[kind] ?? DEFAULT_MESSAGES[kind] };
  }
  return { kind: 'unexpected', message: UNEXPECTED_MESSAGE };
}

/** DB の取得先を差し替えられる実体(テストは一時 DB を注入する)。 */
export function createAction(deps: ActionDeps) {
  return function action<S extends z.ZodType, T>(
    spec: ActionSpec<S, T>,
  ): (formData: FormData) => Promise<Result<T>> {
    return (formData) => {
      try {
        const parsed = spec.schema.safeParse(formDataToObject(formData));
        if (!parsed.success) {
          return Promise.resolve(
            err({ kind: 'validation', fieldErrors: toFieldErrors(parsed.error) }),
          );
        }
        const input: z.output<S> = parsed.data;
        const value = runInTransaction<T>(deps.getDb(), (tx) => spec.handler(input, tx));
        return Promise.resolve(ok(value));
      } catch (error: unknown) {
        return Promise.resolve(err(classifyError(error, spec.messages)));
      }
    };
  };
}

/**
 * Server Action の共通ラッパー(既定で getDb() を使う)。'use server' はここには付けず、
 * 公開する関数を定義する各 spec の actions ファイルが付ける。
 */
export const defineAction = createAction({ getDb });
