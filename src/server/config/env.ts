import { err, ok, type Result } from '@/domain/result';

/** process.env も渡せる、読み取り専用の環境変数の集合。 */
export type EnvSource = Readonly<Record<string, string | undefined>>;

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
const DEFAULT_LOG_LEVEL = 'info';

export interface AppConfig {
  readonly databasePath: string;
  readonly logDir: string | null;
  readonly logLevel: (typeof LOG_LEVELS)[number];
}

/** 設定名のみを持つ。環境変数の値は含めない(秘密情報対策)。 */
export type ConfigError = {
  readonly kind: 'config';
  readonly missing: readonly string[];
  readonly invalid: readonly string[];
};

function readTrimmed(env: EnvSource, name: string): string | null {
  const text = env[name]?.trim();
  return text ? text : null;
}

function isUncPath(path: string): boolean {
  return path.startsWith('\\\\') || path.startsWith('//');
}

function isLogLevel(text: string): text is AppConfig['logLevel'] {
  return (LOG_LEVELS as readonly string[]).includes(text);
}

/** 環境変数から起動設定を作る。process.env は読まず、渡された env だけを使う。 */
export function loadConfig(env: EnvSource): Result<AppConfig, ConfigError> {
  const missing: string[] = [];
  const invalid: string[] = [];

  const databasePath = readTrimmed(env, 'DATABASE_PATH');
  if (databasePath === null) missing.push('DATABASE_PATH');
  else if (isUncPath(databasePath)) invalid.push('DATABASE_PATH');

  const logLevelText = readTrimmed(env, 'LOG_LEVEL') ?? DEFAULT_LOG_LEVEL;
  if (!isLogLevel(logLevelText)) invalid.push('LOG_LEVEL');

  if (
    databasePath === null ||
    missing.length > 0 ||
    invalid.length > 0 ||
    !isLogLevel(logLevelText)
  ) {
    return err({ kind: 'config', missing, invalid });
  }
  return ok({ databasePath, logDir: readTrimmed(env, 'LOG_DIR'), logLevel: logLevelText });
}

/** ConfigError を起動時の表示用文字列にする。設定名のみを含む。 */
export function describeConfigError(error: ConfigError): string {
  const parts: string[] = [];
  if (error.missing.length > 0) parts.push(`未設定の設定: ${error.missing.join(', ')}`);
  if (error.invalid.length > 0) parts.push(`不正な設定: ${error.invalid.join(', ')}`);
  if (error.invalid.includes('DATABASE_PATH')) {
    parts.push(
      'DATABASE_PATH はサーバーのローカルディスク上の絶対パスにしてください(ネットワーク共有は不可)',
    );
  }
  return `起動設定が正しくありません。${parts.join(' / ')}`;
}
