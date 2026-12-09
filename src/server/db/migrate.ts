/*
 * 各ファイルの SQL は 1 つのトランザクション(BEGIN IMMEDIATE)内で実行する。そのため
 * - SQL 内に BEGIN / COMMIT / ROLLBACK を書かない
 * - PRAGMA foreign_keys はトランザクション内では効かない(外部キーの付け替えは別の手順で行う)
 * 並行起動に備え、適用済みかどうかはトランザクション内(書き込みロック取得後)で再確認する。
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from '@/server/db/connection';
import { runInTransaction } from '@/server/db/transaction';

/** `YYYYMMDDHHMM_<name>.sql`。名前は英小文字・数字・アンダースコア。 */
const MIGRATION_FILE_PATTERN = /^\d{12}_[a-z0-9_]+\.sql$/;
const SQL_EXTENSION = '.sql';

export interface MigrationResult {
  /** 今回適用したファイル名(適用順)。 */
  readonly applied: readonly string[];
  /** 適用済みの最新バージョン(最大の id)。1 件も無ければ null。 */
  readonly version: string | null;
}

export interface MigrationFile {
  readonly fileName: string;
  readonly id: string;
  readonly sql: string;
  readonly checksum: string;
}

/** 先頭の BOM を除き、改行を LF にそろえる(エディタや Windows の変換で内容が変わらないように)。 */
function normalizeSql(sql: string): string {
  return sql.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** 正規化(BOM 除去・LF 化)した内容の SHA-256。 */
export function computeChecksum(sql: string): string {
  return createHash('sha256').update(normalizeSql(sql), 'utf8').digest('hex');
}

function ensureMigrationsTable(db: Db): void {
  db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       id TEXT PRIMARY KEY,
       checksum TEXT NOT NULL,
       applied_at TEXT NOT NULL
     ) STRICT`,
  );
}

/**
 * ディレクトリ内の SQL ファイルをファイル名の辞書順で読む。
 * 先頭が「.」のファイル(.gitkeep など)は対象外。それ以外で規則に合わない名前は例外にする。
 */
export function readMigrationFiles(migrationsDir: string): MigrationFile[] {
  const names = readdirSync(migrationsDir).filter((name) => !name.startsWith('.'));
  const invalid = names.filter((name) => !MIGRATION_FILE_PATTERN.test(name));
  if (invalid.length > 0) {
    throw new Error(
      `マイグレーションのファイル名が規則(YYYYMMDDHHMM_<name>.sql)に合いません: ${invalid.join(', ')}`,
    );
  }
  return names.sort().map((fileName) => {
    const sql = normalizeSql(readFileSync(join(migrationsDir, fileName), 'utf8'));
    return {
      fileName,
      id: fileName.slice(0, -SQL_EXTENSION.length),
      sql,
      checksum: computeChecksum(sql),
    };
  });
}

function loadAppliedChecksums(db: Db): Map<string, string> {
  const rows = db.prepare('SELECT id, checksum FROM schema_migrations').all() as {
    id: string;
    checksum: string;
  }[];
  return new Map(rows.map((row) => [row.id, row.checksum]));
}

class ModifiedMigrationError extends Error {
  constructor(fileName: string) {
    super(
      `適用済みのマイグレーション ${fileName} が書き換えられています。` +
        '適用済みのファイルは変更せず、新しいファイルを追加してください。',
    );
    this.name = 'ModifiedMigrationError';
  }
}

function assertNotModified(files: readonly MigrationFile[], applied: Map<string, string>): void {
  for (const file of files) {
    const recorded = applied.get(file.id);
    if (recorded !== undefined && recorded !== file.checksum) {
      throw new ModifiedMigrationError(file.fileName);
    }
  }
}

/**
 * 1 ファイルを適用する。書き込みロック取得後に記録を引き直し、別プロセスが先に適用済みなら
 * 何もせず false を返す(チェックサム不一致なら書き換えとして例外)。適用したら true。
 */
export function applyMigrationFile(db: Db, file: MigrationFile): boolean {
  try {
    return runInTransaction(db, (tx) => {
      const row = tx.prepare('SELECT checksum FROM schema_migrations WHERE id = ?').get(file.id) as
        { checksum: string } | undefined;
      if (row !== undefined) {
        if (row.checksum !== file.checksum) throw new ModifiedMigrationError(file.fileName);
        return false;
      }
      tx.exec(file.sql);
      tx.prepare('INSERT INTO schema_migrations (id, checksum, applied_at) VALUES (?, ?, ?)').run(
        file.id,
        file.checksum,
        new Date().toISOString(),
      );
      return true;
    });
  } catch (error) {
    if (error instanceof ModifiedMigrationError) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`マイグレーション ${file.fileName} の適用に失敗しました: ${reason}`, {
      cause: error,
    });
  }
}

/** 現在適用済みの最新バージョン(最大の id)。記録が無ければ null。 */
export function getSchemaVersion(db: Db): string | null {
  const hasTable = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
    .get();
  if (hasTable === undefined) return null;
  const row = db.prepare('SELECT MAX(id) AS version FROM schema_migrations').get() as {
    version: string | null;
  };
  return row.version;
}

/**
 * 未適用のマイグレーションを辞書順に適用する。各ファイルは1トランザクションで、失敗時は
 * そのファイルだけ取り消して中止する(適用済みの分は残る)。他プロセスが先に適用したファイルはスキップする。適用済みファイルの内容が
 * 記録時と変わっていたら、何も適用せずに例外にする。
 */
export function applyMigrations(db: Db, migrationsDir: string): MigrationResult {
  ensureMigrationsTable(db);
  const files = readMigrationFiles(migrationsDir);
  const appliedChecksums = loadAppliedChecksums(db);
  assertNotModified(files, appliedChecksums);

  const applied: string[] = [];
  for (const file of files) {
    if (appliedChecksums.has(file.id)) continue;
    if (applyMigrationFile(db, file)) applied.push(file.fileName);
  }

  return { applied, version: getSchemaVersion(db) };
}
