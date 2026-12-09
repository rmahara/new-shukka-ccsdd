import { describe, expect, test } from 'vitest';
import {
  describeConfigError,
  loadConfig,
  type ConfigError,
  type EnvSource,
} from '@/server/config/env';

function expectConfigError(env: EnvSource): ConfigError {
  const result = loadConfig(env);
  if (result.ok) throw new Error('エラーになるはずが成功した');
  return result.error;
}

describe('loadConfig', () => {
  test('DATABASE_PATH のみで正常に読み込め、既定値が入る', () => {
    const result = loadConfig({ DATABASE_PATH: 'D:/shukka-data/shukka.db' });
    expect(result).toEqual({
      ok: true,
      value: { databasePath: 'D:/shukka-data/shukka.db', logDir: null, logLevel: 'info' },
    });
  });

  test('全設定を指定すると前後の空白を除いて読み込む', () => {
    const result = loadConfig({
      DATABASE_PATH: '  D:/data/a.db  ',
      LOG_DIR: ' D:/logs ',
      LOG_LEVEL: ' debug ',
    });
    expect(result).toEqual({
      ok: true,
      value: { databasePath: 'D:/data/a.db', logDir: 'D:/logs', logLevel: 'debug' },
    });
  });

  test.each(['debug', 'info', 'warn', 'error'])('LOG_LEVEL=%s を受け付ける', (level) => {
    const result = loadConfig({ DATABASE_PATH: '/var/a.db', LOG_LEVEL: level });
    expect(result.ok && result.value.logLevel).toBe(level);
  });

  test('LOG_DIR と LOG_LEVEL が空白のみなら省略扱いにする', () => {
    const result = loadConfig({ DATABASE_PATH: '/var/a.db', LOG_DIR: '  ', LOG_LEVEL: '' });
    expect(result).toEqual({
      ok: true,
      value: { databasePath: '/var/a.db', logDir: null, logLevel: 'info' },
    });
  });

  test('DATABASE_PATH が未設定なら missing に設定名を入れる', () => {
    expect(expectConfigError({})).toEqual({
      kind: 'config',
      missing: ['DATABASE_PATH'],
      invalid: [],
    });
  });

  test.each(['', '   ', '\t'])('DATABASE_PATH が空白のみ(%j)なら missing', (value) => {
    expect(expectConfigError({ DATABASE_PATH: value }).missing).toEqual(['DATABASE_PATH']);
  });

  test.each(['\\\\server\\share\\a.db', '//server/share/a.db', '  \\\\server\\share\\a.db'])(
    'UNC パス(%j)は invalid',
    (value) => {
      expect(expectConfigError({ DATABASE_PATH: value })).toEqual({
        kind: 'config',
        missing: [],
        invalid: ['DATABASE_PATH'],
      });
    },
  );

  test('LOG_LEVEL が不正値なら invalid に設定名を入れる', () => {
    expect(expectConfigError({ DATABASE_PATH: '/var/a.db', LOG_LEVEL: 'verbose' })).toEqual({
      kind: 'config',
      missing: [],
      invalid: ['LOG_LEVEL'],
    });
  });

  test('不足と不正が同時にあれば両方を列挙する', () => {
    expect(expectConfigError({ LOG_LEVEL: 'x' })).toEqual({
      kind: 'config',
      missing: ['DATABASE_PATH'],
      invalid: ['LOG_LEVEL'],
    });
  });

  test('エラーに環境変数の値を含めない', () => {
    const secret = '\\\\secret-host\\share\\a.db';
    const error = expectConfigError({ DATABASE_PATH: secret, LOG_LEVEL: 'secret-level' });
    const text = JSON.stringify(error) + describeConfigError(error);
    expect(text).not.toContain('secret-host');
    expect(text).not.toContain('secret-level');
  });
});

describe('describeConfigError', () => {
  test('不足と不正の設定名を人が読める文字列にする', () => {
    const text = describeConfigError({
      kind: 'config',
      missing: ['DATABASE_PATH'],
      invalid: ['LOG_LEVEL'],
    });
    expect(text).toContain('DATABASE_PATH');
    expect(text).toContain('LOG_LEVEL');
  });

  test('UNC など DATABASE_PATH の不正はローカルディスク限定を示す', () => {
    const text = describeConfigError({ kind: 'config', missing: [], invalid: ['DATABASE_PATH'] });
    expect(text).toContain('DATABASE_PATH');
    expect(text).toContain('ローカルディスク');
  });
});

describe('loadConfig の保存先パスの扱い(補足)', () => {
  test('相対パスは許容する(E2E は相対パスの一時保存先を使う)', () => {
    const result = loadConfig({ DATABASE_PATH: './test-results/e2e-data/shukka.db' });
    expect(result.ok).toBe(true);
  });

  test('Windows の拡張パス(\\\\?\\C:\\...)も `\\\\` 始まりとして不正になる(安全側)', () => {
    const error = expectConfigError({ DATABASE_PATH: '\\\\?\\C:\\data\\shukka.db' });
    expect(error.invalid).toContain('DATABASE_PATH');
  });
});
