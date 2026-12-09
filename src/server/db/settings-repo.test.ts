import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SETTING_KEYS, hanteiKijunKey, type MaterialKind } from '@/domain/settings/keys';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import {
  readCompanyName,
  readGosaDigits,
  readHanteiKijun,
  readSetting,
  writeSetting,
} from '@/server/db/settings-repo';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');
const MATERIAL_KINDS: readonly MaterialKind[] = [1, 2, 3, 4, 5, 6];

describe('設定の読み書き', () => {
  let dir: string;
  let db: Db;
  const rowCount = (key: string): number =>
    (
      db.prepare('SELECT COUNT(*) AS c FROM settings WHERE setting_key = ?').get(key) as {
        c: number;
      }
    ).c;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-settings-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('未登録のキーは既定値を返す', () => {
    expect(readSetting(db, 'NO_SUCH_KEY')).toBeNull();
    for (const kind of MATERIAL_KINDS) expect(readHanteiKijun(db, kind)).toBe('0');
    expect(readGosaDigits(db)).toBe(0);
    expect(readCompanyName(db)).toBe('');
  });

  it.each(['abc', '', '-1', '1e3', ' 1', '1,000', '-0'])(
    '判定基準の保存値が不正(%j)なら 0 を返す',
    (value) => {
      writeSetting(db, hanteiKijunKey(1), value);
      expect(readHanteiKijun(db, 1)).toBe('0');
    },
  );

  it.each(['abc', '', '-1', '3', '01', '1.5', '１'])(
    '差の桁の保存値が不正(%j)なら 0 を返す',
    (value) => {
      writeSetting(db, SETTING_KEYS.gosaDigits, value);
      expect(readGosaDigits(db)).toBe(0);
    },
  );

  it('値が NULL で保存されている行は未登録と同じ既定値になる', () => {
    db.prepare('INSERT INTO settings (setting_key, setting_value) VALUES (?, NULL)').run(
      SETTING_KEYS.companyName,
    );
    expect(readSetting(db, SETTING_KEYS.companyName)).toBeNull();
    expect(readCompanyName(db)).toBe('');
  });

  it('新規登録して読み出せる', () => {
    writeSetting(db, 'SAMPLE_KEY', 'v1');
    expect(readSetting(db, 'SAMPLE_KEY')).toBe('v1');
  });

  it('同じキーを 2 回書くと 1 行のまま値が更新される', () => {
    writeSetting(db, 'SAMPLE_KEY', 'v1');
    writeSetting(db, 'SAMPLE_KEY', 'v2');
    expect(rowCount('SAMPLE_KEY')).toBe(1);
    expect(readSetting(db, 'SAMPLE_KEY')).toBe('v2');
  });

  it('更新しても備考(remarks)は保持される', () => {
    db.prepare('INSERT INTO settings (setting_key, setting_value, remarks) VALUES (?, ?, ?)').run(
      'SAMPLE_KEY',
      'v1',
      '備考メモ',
    );
    writeSetting(db, 'SAMPLE_KEY', 'v2');
    const row = db
      .prepare('SELECT setting_value, remarks FROM settings WHERE setting_key = ?')
      .get('SAMPLE_KEY');
    expect(row).toEqual({ setting_value: 'v2', remarks: '備考メモ' });
  });

  it('材料区分ごとに別のキーで判定基準を読み出し、混ざらない', () => {
    writeSetting(db, hanteiKijunKey(1), '3.5');
    writeSetting(db, hanteiKijunKey(2), '0.5');
    expect(readHanteiKijun(db, 1)).toBe('3.5');
    expect(readHanteiKijun(db, 2)).toBe('0.5');
    expect(readHanteiKijun(db, 3)).toBe('0');
    for (const kind of MATERIAL_KINDS) writeSetting(db, hanteiKijunKey(kind), `${kind}.25`);
    for (const kind of MATERIAL_KINDS) expect(readHanteiKijun(db, kind)).toBe(`${kind}.25`);
  });

  it.each([0, 1, 2] as const)('差の桁 %i を読み出せる', (digits) => {
    writeSetting(db, SETTING_KEYS.gosaDigits, String(digits));
    expect(readGosaDigits(db)).toBe(digits);
  });

  it('会社名の日本語が往復する', () => {
    writeSetting(db, SETTING_KEYS.companyName, '株式会社サンプル生コン');
    expect(readCompanyName(db)).toBe('株式会社サンプル生コン');
  });

  it('特殊文字や SQL 断片を値に入れても束縛で安全に保存・取得できる', () => {
    const nasty = "'; DROP TABLE settings;--";
    writeSetting(db, SETTING_KEYS.companyName, nasty);
    expect(readCompanyName(db)).toBe(nasty);
    const quoted = `a"b'c\\d%_\n\t😀`;
    writeSetting(db, nasty, quoted);
    expect(readSetting(db, nasty)).toBe(quoted);
    expect(rowCount(SETTING_KEYS.companyName)).toBe(1);
  });
});
