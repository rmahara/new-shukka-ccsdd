import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '@/server/db/connection';
import { readReportDefaults } from '@/server/report/report-defaults';
import { openTempDb, seedShipmentChain, type TempDb } from '../../../tests/shukka-fixtures';
import { seedJudgeSettings } from '../../../tests/tanniryo-fixtures';

// 「今日」は 2026-12-16(日本時間)に固定する
const TODAY = '2026-12-16';

let temp: TempDb;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0));
  temp = openTempDb();
});
afterEach(() => {
  vi.useRealTimers();
  temp.cleanup();
});

/** 全テーブルの行の内容をまとめた文字列(読み取りで変わっていないことの確認用)。 */
const snapshotAll = (db: Db): string => {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  return tables
    .map(({ name }) => `${name}:${JSON.stringify(db.prepare(`SELECT * FROM "${name}"`).all())}`)
    .sort()
    .join('\n');
};

describe('readReportDefaults', () => {
  it('実績がなければ、出荷日の開始・終了は今日になる', () => {
    const defaults = readReportDefaults(temp.db);
    expect(defaults.shipDateFrom).toBe(TODAY);
    expect(defaults.shipDateTo).toBe(TODAY);
  });

  it('実績があれば、出荷日の開始・終了は実績の最小〜最大になる', () => {
    seedShipmentChain(temp.db, { shipDate: '2026-12-03', shipNo: 1 });
    seedShipmentChain(temp.db, { shipDate: '2026-12-10', shipNo: 1 });
    seedShipmentChain(temp.db, { shipDate: '2026-12-07', shipNo: 1 });
    const defaults = readReportDefaults(temp.db);
    expect(defaults.shipDateFrom).toBe('2026-12-03');
    expect(defaults.shipDateTo).toBe('2026-12-10');
  });

  it('未登録の判定基準と差の桁は 0、そのほかの項目は空・false', () => {
    expect(readReportDefaults(temp.db)).toEqual({
      shipDateFrom: TODAY,
      shipDateTo: TODAY,
      shipNoFrom: '',
      shipNoTo: '',
      kijun1: '0',
      kijun2: '0',
      kijun3: '0',
      kijun4: '0',
      kijun5: '0',
      kijun6: '0',
      gosaDigits: '0',
      showKijun: false,
    });
  });

  it('保存済みの判定基準と差の桁はその値(文字列)になる', () => {
    seedJudgeSettings(temp.db, {
      kijun: { 1: '1.1', 2: '2.2', 3: '3.3', 4: '4.4', 5: '5.5', 6: '6.6' },
      gosaDigits: '2',
    });
    const defaults = readReportDefaults(temp.db);
    expect([
      defaults.kijun1,
      defaults.kijun2,
      defaults.kijun3,
      defaults.kijun4,
      defaults.kijun5,
      defaults.kijun6,
    ]).toEqual(['1.1', '2.2', '3.3', '4.4', '5.5', '6.6']);
    expect(defaults.gosaDigits).toBe('2');
  });

  it('一部だけ保存されているとき、残りは 0 になる', () => {
    seedJudgeSettings(temp.db, { kijun: { 3: '1.5' } });
    const defaults = readReportDefaults(temp.db);
    expect(defaults.kijun3).toBe('1.5');
    expect(defaults.kijun1).toBe('0');
    expect(defaults.gosaDigits).toBe('0');
  });

  it('読み取りのみで、実行の前後でデータが変わらない', () => {
    seedShipmentChain(temp.db, { shipDate: '2026-12-03' });
    seedJudgeSettings(temp.db, { kijun: { 1: '2.5' }, gosaDigits: '1' });
    const before = snapshotAll(temp.db);
    readReportDefaults(temp.db);
    expect(snapshotAll(temp.db)).toBe(before);
  });
});
