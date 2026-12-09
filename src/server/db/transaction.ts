import type { Db } from '@/server/db/connection';

/** Promise を返す関数を型で弾くための条件型(better-sqlite3 は同期 API のため)。 */
type SyncResult<T> = T extends PromiseLike<unknown> ? never : T;

/**
 * 書き込みを1つのトランザクションで実行する。開始時に書き込みロックを取得する
 * (BEGIN IMMEDIATE)ため、中での「最大値+1」採番は他の書き込みと競合しない。
 * 途中で例外が起きたら全体を取り消し、その例外をそのまま再送出する。
 * 他の接続が書き込み中で待ち時間を超えた場合は SQLITE_BUSY の例外になる(分類は呼び出し側)。
 *
 * 入れ子で呼ぶと SAVEPOINT になり、内側の失敗は内側だけを取り消す。
 * fn は同期関数に限る(Promise を返したら例外にして全体を取り消す)。
 */
export function runInTransaction<T>(db: Db, fn: (tx: Db) => SyncResult<T>): T {
  const run = db.transaction((): T => {
    const result: unknown = fn(db);
    if (isPromiseLike(result)) {
      throw new Error(
        'runInTransaction には同期関数を渡してください(Promise を返す関数は使えません)。',
      );
    }
    return result as T;
  });
  return run.immediate();
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  );
}
