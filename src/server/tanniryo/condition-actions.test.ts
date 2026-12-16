import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import {
  readGosaDigits,
  readHanteiKijun,
  readSetting,
  writeSetting,
} from '@/server/db/settings-repo';
import { createConditionActions } from '@/server/tanniryo/condition-actions';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');

const KIJUN_KEYS = [1, 2, 3, 4, 5, 6].map((kind) => `HANTEI_KIJUN_${String(kind)}`);
const SAVED_KEYS = [...KIJUN_KEYS, 'GOSA_INJI_KETA'].sort();

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

const validEntries = (overrides: Record<string, string> = {}): Record<string, string> => ({
  kijun1: '1.50',
  kijun2: '2',
  kijun3: '3',
  kijun4: '4',
  kijun5: '5',
  kijun6: '6',
  gosaDigits: '2',
  ...overrides,
});

describe('判定基準と差の桁の保存の処理', () => {
  let dir: string;
  let db: Db;
  let save: ReturnType<typeof createConditionActions>['saveJudgeSettings'];

  const settingKeys = (): string[] =>
    (
      db.prepare('SELECT setting_key FROM settings ORDER BY setting_key').all() as {
        setting_key: string;
      }[]
    ).map((r) => r.setting_key);

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-tanniryo-actions-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
    save = createConditionActions({ getDb: () => db, logUnexpected: vi.fn() }).saveJudgeSettings;
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('正しい入力で 7 件が保存され、既存の読み出し関数が値を返す(2.1, 2.4)', async () => {
    const result = await save(form(validEntries()));
    expect(result).toEqual({ ok: true, value: { saved: true } });
    expect(readHanteiKijun(db, 1)).toBe('1.50');
    expect(readHanteiKijun(db, 2)).toBe('2');
    expect(readHanteiKijun(db, 6)).toBe('6');
    expect(readGosaDigits(db)).toBe(2);
  });

  it('既存の設定値を上書きする(2.1)', async () => {
    for (const key of KIJUN_KEYS) writeSetting(db, key, '9');
    writeSetting(db, 'GOSA_INJI_KETA', '1');
    await save(form(validEntries({ kijun3: '0', gosaDigits: '0' })));
    expect(readHanteiKijun(db, 3)).toBe('0');
    expect(readHanteiKijun(db, 1)).toBe('1.50');
    expect(readGosaDigits(db)).toBe(0);
  });

  it('基準の一部が誤りなら、正しい区分も含めて 1 件も保存せず、誤りを項目ごとに返す(2.2)', async () => {
    const before = settingKeys();
    const result = await save(form(validEntries({ kijun2: 'abc', kijun5: '-1' })));
    expect(result.ok).toBe(false);
    if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
    expect(result.error.fieldErrors).toEqual({
      kijun2: tanniryoMessages.kijunInvalid(2),
      kijun5: tanniryoMessages.kijunInvalid(5),
    });
    expect(settingKeys()).toEqual(before);
    expect(readSetting(db, 'HANTEI_KIJUN_1')).toBeNull();
  });

  it('差の桁だけが誤りでも何も保存しない(2.2)', async () => {
    const result = await save(form(validEntries({ gosaDigits: '3' })));
    expect(result.ok).toBe(false);
    if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
    expect(Object.keys(result.error.fieldErrors)).toEqual(['gosaDigits']);
    expect(readSetting(db, 'HANTEI_KIJUN_1')).toBeNull();
    expect(readSetting(db, 'GOSA_INJI_KETA')).toBeNull();
  });

  it('基準と差の桁の両方が誤りなら、両方を返す(2.2)', async () => {
    const result = await save(form(validEntries({ kijun1: '', gosaDigits: '' })));
    if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
    expect(Object.keys(result.error.fieldErrors).sort()).toEqual(['gosaDigits', 'kijun1']);
  });

  it('項目が送られていないときも、空の入力として項目ごとの誤りにする(2.2)', async () => {
    const result = await save(form({}));
    if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
    expect(Object.keys(result.error.fieldErrors).sort()).toEqual(
      ['gosaDigits', ...['kijun1', 'kijun2', 'kijun3', 'kijun4', 'kijun5', 'kijun6']].sort(),
    );
  });

  it('保存するキーは 7 件に限られ、日付・出荷No・基準を印字するは保存しない(2.5)', async () => {
    const before = settingKeys();
    await save(
      form(
        validEntries({
          shipDateFrom: '2026-12-01',
          shipDateTo: '2026-12-31',
          shipNoFrom: '001',
          shipNoTo: '999',
          showKijun: '1',
        }),
      ),
    );
    const added = settingKeys().filter((k) => !before.includes(k));
    expect(added.sort()).toEqual(SAVED_KEYS.filter((k) => !before.includes(k)));
    expect(settingKeys().sort()).toEqual([...new Set([...before, ...SAVED_KEYS])].sort());
  });
});
