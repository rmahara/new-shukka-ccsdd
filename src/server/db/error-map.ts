export type DbErrorKind = 'conflict' | 'reference' | 'busy' | 'unavailable' | 'unexpected';

const CONFLICT_CODES: ReadonlySet<string> = new Set([
  'SQLITE_CONSTRAINT_PRIMARYKEY',
  'SQLITE_CONSTRAINT_UNIQUE',
]);
const REFERENCE_CODES: ReadonlySet<string> = new Set(['SQLITE_CONSTRAINT_FOREIGNKEY']);

/** 基本コード、または「基本コード + _ + 拡張」(例 SQLITE_BUSY_SNAPSHOT)に一致するか。前方一致ではない。 */
function isCodeFamily(code: string, base: string): boolean {
  if (code === base) return true;
  if (!code.startsWith(`${base}_`)) return false;
  return /^[A-Z0-9]+(?:_[A-Z0-9]+)*$/.test(code.slice(base.length + 1));
}

function readCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * better-sqlite3 の例外(SqliteError.code)を種別に分類する。種別だけを返し、
 * 元の message やスタックは含めない(ログは呼び出し側の責務)。
 * NOT NULL・CHECK 違反や、READONLY・FULL・CORRUPT など設計にないコードは unexpected。
 */
export function mapDbError(error: unknown): { readonly kind: DbErrorKind } {
  const code = readCode(error);
  if (code === undefined) return { kind: 'unexpected' };
  if (CONFLICT_CODES.has(code)) return { kind: 'conflict' };
  if (REFERENCE_CODES.has(code)) return { kind: 'reference' };
  if (isCodeFamily(code, 'SQLITE_BUSY') || isCodeFamily(code, 'SQLITE_LOCKED')) {
    return { kind: 'busy' };
  }
  if (isCodeFamily(code, 'SQLITE_CANTOPEN') || isCodeFamily(code, 'SQLITE_IOERR')) {
    return { kind: 'unavailable' };
  }
  return { kind: 'unexpected' };
}
