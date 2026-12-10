import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { describeConfigError, loadConfig } from '@/server/config/env';

export type Db = Database.Database;

export interface OpenOptions {
  /** 他の書き込みを待つ時間(ミリ秒)。省略時は 5000。 */
  readonly busyTimeoutMs?: number;
}

const DEFAULT_BUSY_TIMEOUT_MS = 5000;

const IN_MEMORY_PATHS: readonly string[] = [':memory:', ''];

/**
 * WAL にできなかった場合は例外にする。ネットワーク共有などでは SQLite がエラーにせず
 * 別モードで動き続け、データ破損の危険があるため。メモリ DB / 一時 DB の 'memory' のみ許容する。
 */
export function assertWalMode(mode: string, path: string): void {
  const normalized = mode.toLowerCase();
  if (normalized === 'wal') return;
  if (normalized === 'memory' && IN_MEMORY_PATHS.includes(path)) return;
  throw new Error(
    `保存先「${path}」を WAL モードで開けませんでした(現在のモード: ${mode})。` +
      '保存先はサーバーのローカルディスクに置いてください(ネットワーク共有は使えません)。',
  );
}

function resolveBusyTimeout(value: number | undefined): number {
  const timeout = value ?? DEFAULT_BUSY_TIMEOUT_MS;
  if (!Number.isInteger(timeout) || timeout < 0) {
    throw new Error(`busyTimeoutMs は 0 以上の整数で指定してください(指定値: ${String(value)})。`);
  }
  return timeout;
}

/** 保存先を開き(ディレクトリが無ければ作成)、WAL・待ち時間・外部キーを設定した接続を返す。 */
export function openDatabase(path: string, options: OpenOptions = {}): Db {
  const busyTimeoutMs = resolveBusyTimeout(options.busyTimeoutMs);
  if (!IN_MEMORY_PATHS.includes(path)) mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  try {
    assertWalMode(String(db.pragma('journal_mode = WAL', { simple: true })), path);
    db.pragma(`busy_timeout = ${busyTimeoutMs}`);
    db.pragma('foreign_keys = ON');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

const DB_KEY = Symbol.for('new-shukka.db');
type GlobalWithDb = typeof globalThis & { [DB_KEY]?: Db };

/**
 * 1プロセス1つの接続。開発時のホットリロードでも増やさない。
 * 設定が不正なら例外にする(起動初期化が先に設定を検証する前提)。
 */
export function getDb(): Db {
  const holder = globalThis as GlobalWithDb;
  const existing = holder[DB_KEY];
  if (existing?.open) return existing;
  const loaded = loadConfig(process.env);
  if (!loaded.ok) throw new Error(describeConfigError(loaded.error));
  const db = openDatabase(loaded.value.databasePath);
  holder[DB_KEY] = db;
  return db;
}

/** 起動初期化で開いた接続を、getDb() が返す 1 プロセス 1 接続として登録する。 */
export function registerDb(db: Db): void {
  const holder = globalThis as GlobalWithDb;
  const previous = holder[DB_KEY];
  holder[DB_KEY] = db;
  // 同じプロセスで初期化が繰り返されても、接続を増やさない
  if (previous && previous !== db && previous.open) previous.close();
}

/** 保持している接続を閉じて解放する(終了処理・テスト用)。 */
export function closeDb(): void {
  const holder = globalThis as GlobalWithDb;
  const existing = holder[DB_KEY];
  delete holder[DB_KEY];
  if (existing?.open) existing.close();
}
