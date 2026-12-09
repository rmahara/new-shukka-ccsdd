import { join } from 'node:path';
import type { Writable } from 'node:stream';
import pino, { type Logger } from 'pino';
import { loadConfig, type AppConfig } from '@/server/config/env';
import { sanitizeForLog } from '@/server/logging/sanitize';

const LOG_FILE_NAME = 'app.log';
export interface LoggerOptions {
  /** 標準出力の差し替え先(テスト用)。省略時は process.stdout。 */
  readonly stdout?: Writable;
}

export interface UnexpectedContext {
  readonly operation: string;
  readonly requestId: string;
}

/** 設定から JSON ログの出力先(標準出力 + LOG_DIR のファイル)を持つロガーを作る。 */
export function createLogger(config: AppConfig, options: LoggerOptions = {}): Logger {
  const streams: pino.StreamEntry[] = [{ stream: options.stdout ?? process.stdout }];
  if (config.logDir !== null) {
    streams.push({
      stream: pino.destination({
        dest: join(config.logDir, LOG_FILE_NAME),
        mkdir: true,
        sync: true,
      }),
    });
  }
  return pino(
    {
      level: config.logLevel,
      timestamp: pino.stdTimeFunctions.isoTime,
      // 秘密情報のマスクは redact のパス列挙ではなく、キー名の部分一致による再帰処理で行う
      // pino 既定の err シリアライザは整形済みの値を作り直してしまうため、恒等にして sanitize 側で整形する
      serializers: { err: (value: unknown) => value },
      formatters: { log: sanitizeForLog, bindings: sanitizeForLog },
    },
    pino.multistream(streams),
  );
}

const LOGGER_KEY = Symbol.for('new-shukka.logger');
type GlobalWithLogger = typeof globalThis & { [LOGGER_KEY]?: Logger };

const FALLBACK_CONFIG: AppConfig = { databasePath: '', logDir: null, logLevel: 'info' };

/** 1プロセス1つのロガー。開発時のホットリロードでも増やさない。 */
export function getLogger(): Logger {
  const holder = globalThis as GlobalWithLogger;
  const existing = holder[LOGGER_KEY];
  if (existing) return existing;
  const loaded = loadConfig(process.env);
  // 設定が不正でも記録は止めない。標準出力のみ・info の既定で出す(設定の不備は起動側が報告する)
  const logger = createLogger(loaded.ok ? loaded.value : FALLBACK_CONFIG);
  holder[LOGGER_KEY] = logger;
  return logger;
}

function toErrorFields(error: unknown): { err: unknown; detail?: unknown } {
  if (error instanceof Error) return { err: error };
  if (typeof error === 'string') return { err: { type: 'NonError', message: error } };
  return {
    err: { type: 'NonError', message: 'Non-Error value thrown' },
    detail: error,
  };
}

/** 予期しないエラーを記録する。記録の失敗で業務処理を壊さない。 */
export function logUnexpected(
  context: UnexpectedContext,
  error: unknown,
  logger: Logger = getLogger(),
): void {
  try {
    logger.error(
      { operation: context.operation, requestId: context.requestId, ...toErrorFields(error) },
      'unexpected error',
    );
  } catch (loggingError) {
    const reason = loggingError instanceof Error ? loggingError.name : 'unknown';
    process.stderr.write(`ログの出力に失敗しました: ${reason} (operation=${context.operation})\n`);
  }
}
