import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLogger } from '@/server/logging/logger';
import { closeDb, getDb } from '@/server/db/connection';
import { abortStartup, initializeServer } from '@/server/startup';

const BUSINESS_TABLES = [
  'contracts',
  'mixes',
  'mix_bin_amounts',
  'bins',
  'settings',
  'shipment_plans',
  'plan_instructed_amounts',
  'shipment_tickets',
  'batch_records',
] as const;

function memoryStream(chunks: string[]): Writable {
  return new Writable({
    write(chunk: Buffer, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
}

describe('initializeServer', () => {
  let dir: string;
  let logLines: string[];
  let logger: ReturnType<typeof createLogger>;
  let dbPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-startup-'));
    dbPath = join(dir, 'data', 'shukka.db');
    logLines = [];
    logger = createLogger(
      { databasePath: dbPath, logDir: null, logLevel: 'info' },
      { stdout: memoryStream(logLines) },
    );
  });
  afterEach(() => {
    closeDb();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const env = () => ({ DATABASE_PATH: dbPath });

  it('空の保存先にスキーマを作り、getDb() から同じ接続を取得できる', () => {
    const result = initializeServer(env(), { logger });
    expect(result.applied).toHaveLength(2);
    const db = getDb();
    const rows = db.prepare('SELECT id FROM schema_migrations ORDER BY id').all();
    expect(rows).toHaveLength(2);
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(getDb()).toBe(db);
  });

  it('保存先のディレクトリが未作成でも自動で作る', () => {
    expect(existsSync(join(dir, 'data'))).toBe(false);
    initializeServer(env(), { logger });
    expect(existsSync(dbPath)).toBe(true);
  });

  it('2 回呼んでもマイグレーションを再適用しない', () => {
    const first = initializeServer(env(), { logger });
    const second = initializeServer(env(), { logger });
    expect(first.applied).toHaveLength(2);
    expect(second.applied).toHaveLength(0);
    expect(second.version).toBe(first.version);
  });

  it('サンプルデータを投入しない', () => {
    initializeServer(env(), { logger });
    const db = getDb();
    for (const table of BUSINESS_TABLES) {
      const row = db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
      expect(row.n, table).toBe(0);
    }
  });

  it('起動成功をログに出す', () => {
    initializeServer(env(), { logger });
    expect(logLines.join('')).toContain('サーバーの初期化が完了しました');
  });

  it('DATABASE_PATH が無いと設定名を含むエラーにする', () => {
    expect(() => initializeServer({}, { logger })).toThrow(/DATABASE_PATH/);
    expect(logLines.join('')).toContain('DATABASE_PATH');
  });

  it('不正な設定(UNC パス・LOG_LEVEL)は設定名を含むエラーにし、値は含めない', () => {
    const secret = '\\\\secret-server\\share\\x.db';
    let message = '';
    try {
      initializeServer({ DATABASE_PATH: secret, LOG_LEVEL: 'bogus-level' }, { logger });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('DATABASE_PATH');
    expect(message).toContain('LOG_LEVEL');
    expect(message).not.toContain('secret-server');
    expect(message).not.toContain('bogus-level');
    expect(logLines.join('')).not.toContain('secret-server');
  });

  it('マイグレーションのディレクトリが見つからないとパス付きのエラーにする', () => {
    const missing = join(dir, 'no-such-migrations');
    expect(() => initializeServer(env(), { logger, migrationsDir: missing })).toThrow(
      `マイグレーションのディレクトリが見つかりません: ${missing}`,
    );
  });

  it('既定のマイグレーションのディレクトリは cwd 直下の migrations を指す', () => {
    // vitest は プロジェクトルートで実行される。既定値で 2 ファイルが見つかる
    expect(initializeServer(env(), { logger }).applied).toHaveLength(2);
  });
});

describe('abortStartup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('メッセージを標準エラーに出し、終了コード 1 で終了する', () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const writes: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    abortStartup(new Error('起動設定が正しくありません。未設定の設定: DATABASE_PATH'));
    expect(writes.join('')).toContain('DATABASE_PATH');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('Error 以外の値も文字列にして出力する', () => {
    vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    const writes: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    abortStartup('boom');
    expect(writes.join('')).toContain('boom');
  });
});
