/** 再帰の深さの上限。超えた部分は秘密を含めて丸ごと切り詰める(漏らさない側に倒す)。 */
export const MAX_SANITIZE_DEPTH = 8;

export const REDACTED = '[Redacted]';
export const TRUNCATED = '[Truncated]';
const CIRCULAR = '[Circular]';
const BINARY = '[Binary]';

/** キー名に含まれていたら値を伏せる語(大文字小文字は無視)。 */
const SECRET_KEY_PATTERN =
  /password|passwd|token|secret|authorization|cookie|api[-_]?key|credential/i;
/** 環境変数をまとめて持ちうる項目。完全一致で値ごと伏せる。 */
const ENV_KEY_PATTERN = /^(env|environment)$/i;

export function isSecretKey(key: string): boolean {
  return SECRET_KEY_PATTERN.test(key) || ENV_KEY_PATTERN.test(key);
}

type PlainRecord = Record<string, unknown>;

function readOwnEnumerable(source: object, skip: ReadonlySet<string>): PlainRecord {
  const entries: PlainRecord = {};
  for (const key of Object.keys(source)) {
    if (skip.has(key)) continue;
    try {
      entries[key] = (source as PlainRecord)[key];
    } catch {
      entries[key] = '[Unreadable]';
    }
  }
  return entries;
}

function errorToRecord(error: Error): PlainRecord {
  return {
    ...readOwnEnumerable(error, new Set(['type', 'message', 'stack'])),
    type: error.name,
    message: error.message,
    stack: error.stack,
  };
}

function sanitizeEntries(entries: PlainRecord, depth: number, ancestors: object[]): PlainRecord {
  const result: PlainRecord = {};
  for (const [key, child] of Object.entries(entries)) {
    result[key] = isSecretKey(key) ? REDACTED : walk(child, depth + 1, ancestors);
  }
  return result;
}

function walk(value: unknown, depth: number, ancestors: object[]): unknown {
  if (typeof value === 'function' || typeof value === 'symbol') return String(value);
  if (typeof value !== 'object' || value === null) return value;
  if (depth > MAX_SANITIZE_DEPTH) return TRUNCATED;
  if (ancestors.includes(value)) return CIRCULAR;
  if (value instanceof Date) return value.toISOString();
  if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) return BINARY;

  const path = [...ancestors, value];
  if (Array.isArray(value)) return value.map((item) => walk(item, depth + 1, path));
  const entries =
    value instanceof Error ? errorToRecord(value) : readOwnEnumerable(value, new Set());
  return sanitizeEntries(entries, depth, path);
}

/**
 * ログに出す値から、キー名が秘密情報らしい項目を伏せた複製を返す(元の値は変更しない)。
 * キー名ベースの判定のため、文字列の値の中身(例: message 内の password=XXX)は対象外。
 */
export function sanitizeForLog(record: PlainRecord): PlainRecord {
  return sanitizeEntries(record, 0, [record]);
}
