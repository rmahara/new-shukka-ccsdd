import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Logger } from 'pino';
import { describeConfigError, loadConfig, type EnvSource } from '@/server/config/env';
import { openDatabase, registerDb } from '@/server/db/connection';
import { applyMigrations, type MigrationResult } from '@/server/db/migrate';
import { getLogger } from '@/server/logging/logger';

export interface StartupDeps {
  /** 省略時は getLogger()。 */
  readonly logger?: Pick<Logger, 'info' | 'error'>;
  /** 省略時は `process.cwd()/migrations`(`next start` はプロジェクトルートで起動する前提)。 */
  readonly migrationsDir?: string;
}

/** import.meta.dirname はバンドル後に .next/server を指すため使わず、実行時の作業ディレクトリ基準にする。 */
export function defaultMigrationsDir(): string {
  return resolve(process.cwd(), 'migrations');
}

function failStartup(logger: Pick<Logger, 'error'>, error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  try {
    logger.error({ err: error }, `サーバーの初期化に失敗しました: ${message}`);
  } catch {
    // 記録できなくても、元のエラーを呼び出し側(標準エラーへの出力と終了)に伝える
  }
  throw error instanceof Error ? error : new Error(message);
}

function initialize(env: EnvSource, migrationsDir: string, logger: Pick<Logger, 'info'>) {
  const loaded = loadConfig(env);
  if (!loaded.ok) throw new Error(describeConfigError(loaded.error));
  if (!existsSync(migrationsDir)) {
    throw new Error(`マイグレーションのディレクトリが見つかりません: ${migrationsDir}`);
  }
  const db = openDatabase(loaded.value.databasePath);
  try {
    const result = applyMigrations(db, migrationsDir);
    registerDb(db);
    logger.info(
      { applied: result.applied.length, version: result.version },
      'サーバーの初期化が完了しました',
    );
    return result;
  } catch (error) {
    db.close();
    throw error;
  }
}

/**
 * 起動時の初期化: 設定の検証 → DB 接続(保存先ディレクトリは自動作成)→ 未適用のマイグレーション。
 * 失敗はログに記録して例外にする。サンプルデータは投入しない。
 */
export function initializeServer(env: EnvSource, deps: StartupDeps = {}): MigrationResult {
  const logger = deps.logger ?? getLogger();
  try {
    return initialize(env, deps.migrationsDir ?? defaultMigrationsDir(), logger);
  } catch (error) {
    return failStartup(logger, error);
  }
}

const STARTUP_FAILURE_EXIT_CODE = 1;

/**
 * 起動の失敗を標準エラーに出し、プロセスを終了コード 1 で終了させる。起動時にだけ呼ぶこと。
 * Next.js が register() の例外で処理を継続しても、サーバーが半端な状態で動き続けないようにする。
 */
export function abortStartup(error: unknown): never {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`サーバーを起動できません: ${message}\n`);
  return process.exit(STARTUP_FAILURE_EXIT_CODE);
}
