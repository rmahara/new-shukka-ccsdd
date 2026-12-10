import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const FAILED_START_PORT = 3121;
const EXIT_TIMEOUT_MS = 30_000;
const NEXT_BIN = join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');

interface StartResult {
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly stderr: string;
}

/**
 * ビルド済みの本番サーバーを、指定の環境変数で起動して終了を待つ。
 * npx を介さず node で直接起動するので、kill が子孫まで届く。
 */
function startAndWaitForExit(env: NodeJS.ProcessEnv): Promise<StartResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [NEXT_BIN, 'start', '-p', String(FAILED_START_PORT)], {
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      child.once('exit', () => resolve({ exitCode: null, timedOut: true, stderr }));
    }, EXIT_TIMEOUT_MS);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, timedOut: false, stderr });
    });
  });
}

function baseEnv(logDir: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, LOG_DIR: logDir };
  delete env.DATABASE_PATH;
  delete env.LOG_LEVEL;
  return env;
}

test.describe('失敗起動', () => {
  let logDir: string;

  test.beforeEach(() => {
    logDir = mkdtempSync(join(tmpdir(), 'shukka-e2e-log-'));
  });

  test.afterEach(() => {
    rmSync(logDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  });

  test('保存先の設定がないと、設定名を出して終了コード非 0 で終了する', async () => {
    const result = await startAndWaitForExit(baseEnv(logDir));

    expect(result.timedOut).toBe(false);
    expect(result.exitCode).not.toBe(0);
    expect(result.exitCode).not.toBeNull();
    expect(result.stderr).toContain('DATABASE_PATH');
  });

  test('不正なログレベルだと、設定名を出して終了コード非 0 で終了する', async () => {
    const result = await startAndWaitForExit({
      ...baseEnv(logDir),
      DATABASE_PATH: join(logDir, 'unused.db'),
      LOG_LEVEL: 'bogus',
    });

    expect(result.timedOut).toBe(false);
    expect(result.exitCode).not.toBe(0);
    expect(result.exitCode).not.toBeNull();
    expect(result.stderr).toContain('LOG_LEVEL');
  });
});
