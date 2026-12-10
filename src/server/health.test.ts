import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkHealth } from '@/server/health';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations, getSchemaVersion } from '@/server/db/migrate';

const SECRET_MESSAGE = 'SQLITE_CANTOPEN: unable to open C:\\secret\\path\\app.db';
const silentLog = vi.fn();

describe('checkHealth', () => {
  let dir: string;
  let db: Db;

  beforeEach(() => {
    silentLog.mockReset();
    dir = mkdtempSync(join(tmpdir(), 'health-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, resolve(process.cwd(), 'migrations'));
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('正常なら 200 と ok・スキーマの版を返す', () => {
    const result = checkHealth(() => db, silentLog);
    expect(result).toEqual({
      status: 200,
      body: { status: 'ok', schemaVersion: getSchemaVersion(db) },
    });
    expect(silentLog).not.toHaveBeenCalled();
  });

  it('getDb が例外なら 503 と unavailable を返し、原因を記録する', () => {
    const error = new Error(SECRET_MESSAGE);
    const result = checkHealth(() => {
      throw error;
    }, silentLog);
    expect(result).toEqual({ status: 503, body: { status: 'unavailable' } });
    expect(silentLog).toHaveBeenCalledWith(
      expect.objectContaining({ operation: 'health', requestId: expect.any(String) }),
      error,
    );
  });

  it('応答の本文に例外メッセージ・パス・SQLITE を含めない', () => {
    const result = checkHealth(() => {
      throw new Error(SECRET_MESSAGE);
    }, silentLog);
    const text = JSON.stringify(result.body);
    expect(text).not.toContain('SQLITE');
    expect(text).not.toContain('secret');
    expect(text).not.toContain('app.db');
  });

  it('probe が例外(閉じた接続)でも 503 を返す', () => {
    db.close();
    const result = checkHealth(() => db, silentLog);
    expect(result).toEqual({ status: 503, body: { status: 'unavailable' } });
    expect(silentLog).toHaveBeenCalledTimes(1);
  });

  it('記録の失敗があっても 503 を返す', () => {
    const throwingLog = vi.fn(() => {
      throw new Error('log failed');
    });
    const result = checkHealth(() => {
      throw new Error('x');
    }, throwingLog);
    expect(result.status).toBe(503);
  });
});
