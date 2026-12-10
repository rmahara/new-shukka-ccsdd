import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const initializeServer = vi.fn();
const abortStartup = vi.fn();
vi.mock('@/server/startup', () => ({ initializeServer, abortStartup }));

describe('register', () => {
  beforeEach(() => {
    initializeServer.mockReset();
    abortStartup.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('Node.js ランタイムでは process.env で初期化を実行する', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    const { register } = await import('@/instrumentation');
    await register();
    expect(initializeServer).toHaveBeenCalledWith(process.env);
    expect(abortStartup).not.toHaveBeenCalled();
  });

  it('Edge ランタイムでは何もしない', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    const { register } = await import('@/instrumentation');
    await register();
    expect(initializeServer).not.toHaveBeenCalled();
    expect(abortStartup).not.toHaveBeenCalled();
  });

  it('初期化の失敗は起動の中止に渡す', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    const failure = new Error('起動設定が正しくありません。未設定の設定: DATABASE_PATH');
    initializeServer.mockImplementation(() => {
      throw failure;
    });
    const { register } = await import('@/instrumentation');
    await register();
    expect(abortStartup).toHaveBeenCalledWith(failure);
  });
});
