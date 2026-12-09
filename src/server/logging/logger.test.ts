import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { AppConfig } from '@/server/config/env';
import { createLogger, getLogger, logUnexpected } from '@/server/logging/logger';

class MemoryStream extends Writable {
  text = '';
  override _write(chunk: Buffer | string, _enc: BufferEncoding, done: () => void): void {
    this.text += chunk.toString();
    done();
  }
}

let tempRoot: string;
beforeEach(() => {
  tempRoot = mkdtempSync(join(tmpdir(), 'logger-test-'));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(tempRoot, { recursive: true, force: true });
});

function configFor(logDir: string | null): AppConfig {
  return { databasePath: 'x.db', logDir, logLevel: 'info' };
}

function readLines(text: string): Record<string, unknown>[] {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe('logger', () => {
  test('秘密情報を含むオブジェクトを記録しても、ファイルにも標準出力にも出ない(ネスト含む)', () => {
    const stdout = new MemoryStream();
    const logDir = join(tempRoot, 'logs');
    const logger = createLogger(configFor(logDir), { stdout });

    logger.info(
      {
        user: 'taro',
        password: 'pw-SECRET-1',
        nested: { token: 'tk-SECRET-2', deeper: { Authorization: 'Bearer SECRET-3' } },
        headers: { cookie: 'sid=SECRET-4' },
        list: [{ secret: 'SECRET-5' }],
        apiKey: 'SECRET-6',
      },
      'hello',
    );

    const fileText = readFileSync(join(logDir, 'app.log'), 'utf8');
    for (const text of [fileText, stdout.text]) {
      expect(text).toContain('taro');
      expect(text).not.toContain('SECRET');
    }
  });

  test('logUnexpected は時刻・operation・requestId・種別・スタックを記録する', () => {
    const stdout = new MemoryStream();
    const logDir = join(tempRoot, 'logs');
    const logger = createLogger(configFor(logDir), { stdout });

    logUnexpected({ operation: 'saveShukka', requestId: 'req-1' }, new TypeError('boom'), logger);

    const [file] = readLines(readFileSync(join(logDir, 'app.log'), 'utf8'));
    const [out] = readLines(stdout.text);
    for (const line of [file, out]) {
      expect(line?.operation).toBe('saveShukka');
      expect(line?.requestId).toBe('req-1');
      expect(Number.isNaN(Date.parse(String(line?.time)))).toBe(false);
      const error = line?.err as Record<string, unknown>;
      expect(error.type).toBe('TypeError');
      expect(error.message).toBe('boom');
      expect(String(error.stack)).toContain('TypeError: boom');
    }
  });

  test('Error でない値(文字列・オブジェクト・null)でも落ちず、秘密情報は出ない', () => {
    const stdout = new MemoryStream();
    const logger = createLogger(configFor(null), { stdout });
    const context = { operation: 'op', requestId: 'r' };

    expect(() => {
      logUnexpected(context, 'plain failure', logger);
      logUnexpected(context, { code: 7, password: 'SECRET-X' }, logger);
      logUnexpected(context, null, logger);
    }).not.toThrow();

    expect(stdout.text).toContain('plain failure');
    expect(stdout.text).not.toContain('SECRET');
    expect(readLines(stdout.text)).toHaveLength(3);
  });

  test('LOG_DIR が未作成でも作られる', () => {
    const logDir = join(tempRoot, 'a', 'b', 'logs');
    expect(existsSync(logDir)).toBe(false);
    const logger = createLogger(configFor(logDir), { stdout: new MemoryStream() });
    logger.info('x');
    expect(existsSync(join(logDir, 'app.log'))).toBe(true);
  });

  test('LOG_DIR が無ければ標準出力のみに出す', () => {
    const stdout = new MemoryStream();
    createLogger(configFor(null), { stdout }).info('only-stdout');
    expect(stdout.text).toContain('only-stdout');
  });

  test('ログ水準未満は出さない', () => {
    const stdout = new MemoryStream();
    createLogger({ ...configFor(null), logLevel: 'error' }, { stdout }).info('quiet');
    expect(stdout.text).toBe('');
  });

  test('出力関数が例外を投げても呼び出し元に伝えない', () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const broken = {
      error: () => {
        throw new Error('disk full');
      },
    } as unknown as Parameters<typeof logUnexpected>[2];
    expect(() =>
      logUnexpected({ operation: 'op', requestId: 'r' }, new Error('e'), broken),
    ).not.toThrow();
    expect(stderr).toHaveBeenCalledTimes(1);
  });

  test('getLogger は設定が無効でも標準出力のみで記録し、同じ実体を返す', () => {
    const key = Symbol.for('new-shukka.logger');
    const holder = globalThis as Record<symbol, unknown>;
    const previous = holder[key];
    delete holder[key];
    vi.stubEnv('DATABASE_PATH', '');
    vi.stubEnv('LOG_DIR', join(tempRoot, 'should-not-exist'));
    const writes: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    });
    try {
      const logger = getLogger();
      logger.info('fallback-ok');
      expect(getLogger()).toBe(logger);
      expect(writes.join('')).toContain('fallback-ok');
      expect(existsSync(join(tempRoot, 'should-not-exist'))).toBe(false);
    } finally {
      if (previous === undefined) delete holder[key];
      else holder[key] = previous;
    }
  });
});

describe('logger の秘密情報マスク', () => {
  function logAndCollect(payload: Record<string, unknown>): { file: string; out: string } {
    const stdout = new MemoryStream();
    const logDir = join(tempRoot, 'logs');
    const logger = createLogger(configFor(logDir), { stdout });
    logger.info(payload, 'masked');
    return { file: readFileSync(join(logDir, 'app.log'), 'utf8'), out: stdout.text };
  }

  function expectNoSecret(payload: Record<string, unknown>): void {
    const { file, out } = logAndCollect(payload);
    for (const text of [file, out]) {
      expect(text).toContain('visible-value');
      expect(text).not.toContain('SECRET');
    }
  }

  test('ハイフン付きヘッダー(set-cookie, x-api-key, proxy-authorization)が出ない', () => {
    expectNoSecret({
      keep: 'visible-value',
      'set-cookie': ['sid=SECRET-1'],
      'x-api-key': 'SECRET-2',
      headers: {
        'x-api-key': 'SECRET-3',
        'Set-Cookie': 'SECRET-4',
        'Proxy-Authorization': 'Basic SECRET-5',
      },
      req: { headers: { 'X-API-KEY': 'SECRET-6' } },
    });
  });

  test('大文字小文字・表記ゆれ(PASSWORD, apikey, api_key, ApiKey, Passwd)が出ない', () => {
    expectNoSecret({
      keep: 'visible-value',
      PASSWORD: 'SECRET-1',
      apikey: 'SECRET-2',
      api_key: 'SECRET-3',
      ApiKey: 'SECRET-4',
      Passwd: 'SECRET-5',
      dbCredentials: 'SECRET-6',
      clientSecret: 'SECRET-7',
    });
  });

  test('配列の中・深いネストの秘密が出ない', () => {
    expectNoSecret({
      keep: 'visible-value',
      list: [{ a: [{ b: { password: 'SECRET-1' } }] }],
      l1: { l2: { l3: { l4: { l5: { l6: { l7: { token: 'SECRET-2' } } } } } } },
    });
  });

  test('方式の深さ制限を超えるネストは、秘密を含めて切り詰める(漏らさない)', () => {
    let deep: Record<string, unknown> = { password: 'SECRET-1', note: 'SECRET-2' };
    for (let i = 0; i < 40; i += 1) deep = { child: deep };
    expectNoSecret({ keep: 'visible-value', deep });
  });

  test('Error に付いた追加プロパティ(err.config.password など)が出ない', () => {
    const stdout = new MemoryStream();
    const logDir = join(tempRoot, 'logs');
    const logger = createLogger(configFor(logDir), { stdout });
    const error = Object.assign(new Error('request failed'), {
      config: { password: 'SECRET-1', headers: { 'x-api-key': 'SECRET-2' } },
      env: { DB_PASSWORD: 'SECRET-3' },
      environment: { anything: 'SECRET-4' },
      cause: Object.assign(new Error('inner'), { token: 'SECRET-5' }),
    });
    logUnexpected({ operation: 'op', requestId: 'req-9' }, error, logger);

    for (const text of [readFileSync(join(logDir, 'app.log'), 'utf8'), stdout.text]) {
      expect(text).not.toContain('SECRET');
      const line = readLines(text)[0];
      const logged = line?.err as Record<string, unknown>;
      expect(logged.type).toBe('Error');
      expect(logged.message).toBe('request failed');
      expect(String(logged.stack)).toContain('request failed');
    }
  });

  test('循環参照があっても落ちず、秘密は出ない', () => {
    const circular: Record<string, unknown> = { password: 'SECRET-1', keep: 'visible-value' };
    circular.self = circular;
    expectNoSecret({ circular, keep: 'visible-value' });
  });

  test('固定項目(time, level, msg, operation, requestId, err.type/message/stack)は消えない', () => {
    const stdout = new MemoryStream();
    const logger = createLogger(configFor(null), { stdout });
    logUnexpected({ operation: 'saveShukka', requestId: 'req-7' }, new RangeError('bad'), logger);
    const line = readLines(stdout.text)[0] ?? {};
    expect(line.level).toBe(50);
    expect(line.msg).toBe('unexpected error');
    expect(line.operation).toBe('saveShukka');
    expect(line.requestId).toBe('req-7');
    expect(typeof line.time).toBe('string');
    const logged = line.err as Record<string, unknown>;
    expect(logged.type).toBe('RangeError');
    expect(logged.message).toBe('bad');
    expect(typeof logged.stack).toBe('string');
  });

  test('logger 自身は process.env を記録しない', () => {
    vi.stubEnv('SOME_SECRET_ENV', 'SECRET-ENV-VALUE');
    const { file, out } = logAndCollect({ keep: 'visible-value' });
    for (const text of [file, out]) expect(text).not.toContain('SECRET-ENV-VALUE');
  });
});
