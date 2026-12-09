import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SETTING_KEYS, hanteiKijunKey } from '@/domain/settings/keys';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import {
  SEED_BINS,
  SEED_CONTRACTS,
  SEED_MIXES,
  SEED_MIX_BIN_AMOUNTS,
  SEED_SETTINGS,
} from '@/server/db/seed/data-masters';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../../migrations');
const AGGREGATE_KINDS = { fine: 4, coarse: 5, admixture: 2 } as const;
const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;
const REAL_PHONE_PATTERN = /0[789]0-?\d{4}-?\d{4}|0[1-9]\d{0,3}-\d{1,4}-\d{4}/;

const duplicates = (values: readonly string[]): string[] =>
  values.filter((v, i) => values.indexOf(v) !== i);

describe('マスタ系サンプルデータ(件数・整合)', () => {
  it('件数が現行どおり(設定 9、ビン 13、契約 6、配合 5、単位量 39)', () => {
    expect(SEED_SETTINGS).toHaveLength(9);
    expect(SEED_BINS).toHaveLength(13);
    expect(SEED_CONTRACTS).toHaveLength(6);
    expect(SEED_MIXES).toHaveLength(5);
    expect(SEED_MIX_BIN_AMOUNTS).toHaveLength(39);
  });

  it('主キーが重複しない', () => {
    expect(duplicates(SEED_SETTINGS.map((s) => s.setting_key))).toEqual([]);
    expect(duplicates(SEED_BINS.map((b) => String(b.bin_no)))).toEqual([]);
    expect(duplicates(SEED_CONTRACTS.map((c) => c.contract_code))).toEqual([]);
    expect(duplicates(SEED_MIXES.map((m) => m.mix_no))).toEqual([]);
    expect(duplicates(SEED_MIX_BIN_AMOUNTS.map((a) => `${a.mix_no}/${a.bin_no}`))).toEqual([]);
  });

  it('単位量の mix_no / bin_no は配合・ビンに存在する', () => {
    const mixNos = new Set(SEED_MIXES.map((m) => m.mix_no));
    const binNos = new Set(SEED_BINS.map((b) => b.bin_no));
    for (const a of SEED_MIX_BIN_AMOUNTS) {
      expect(mixNos.has(a.mix_no)).toBe(true);
      expect(binNos.has(a.bin_no)).toBe(true);
    }
  });

  it('契約コード・配合番号・ビン番号が現行どおり(出荷系サンプルの参照元)', () => {
    expect(SEED_CONTRACTS.map((c) => c.contract_code)).toEqual([
      'K001',
      'K002',
      'K003',
      'K004',
      'K005',
      'K006',
    ]);
    expect(SEED_MIXES.map((m) => m.mix_no)).toEqual([
      'A04163',
      'A05301',
      'B02418',
      'A02418',
      'A01808',
    ]);
    expect(SEED_BINS.map((b) => b.bin_no)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });
});

describe('マスタ系サンプルデータ(検証用ケース 3.4)', () => {
  const kindOf = (binNo: number): number | undefined =>
    SEED_BINS.find((b) => b.bin_no === binNo)?.material_kind;
  const binsOfMix = (mixNo: string, kind: number): number[] =>
    SEED_MIX_BIN_AMOUNTS.filter((a) => a.mix_no === mixNo && kindOf(a.bin_no) === kind).map(
      (a) => a.bin_no,
    );

  it('骨材 3 ビンの配合を含む(A04163 は細骨材 3 ビン、A02418 は細骨材 3 ビン)', () => {
    expect(binsOfMix('A04163', AGGREGATE_KINDS.fine)).toEqual([4, 5, 6]);
    expect(binsOfMix('A02418', AGGREGATE_KINDS.fine)).toEqual([4, 5, 6]);
  });

  it('混和材ありの配合を含む(B02418 はビン 9 のフライアッシュ)', () => {
    expect(binsOfMix('B02418', AGGREGATE_KINDS.admixture)).toEqual([9]);
  });

  it('ビンの計量桁・材料区分・使用フラグが現行どおり', () => {
    const byNo = (n: number) => SEED_BINS.find((b) => b.bin_no === n);
    expect(byNo(7)).toMatchObject({ material_kind: 3, weigh_decimals: 1, bin_symbol: 'W1' });
    expect(byNo(11)).toMatchObject({ material_kind: 6, weigh_decimals: 2, bin_symbol: 'AE1' });
    expect(byNo(1)).toMatchObject({ material_kind: 5, weigh_decimals: 0, bin_symbol: 'G1' });
    expect(SEED_BINS.every((b) => b.is_active === 1)).toBe(true);
  });
});

describe('マスタ系サンプルデータ(形式)', () => {
  it('小数は文字列で、現行の桁を保つ', () => {
    const amount = (mix: string, bin: number) =>
      SEED_MIX_BIN_AMOUNTS.find((a) => a.mix_no === mix && a.bin_no === bin);
    expect(amount('A02418', 11)).toMatchObject({ input_amount: '3.30', unit_amount: '3.30' });
    expect(amount('A04163', 7)).toMatchObject({ input_amount: '172.0', unit_amount: '172.0' });
    expect(amount('A04163', 4)).toMatchObject({
      input_amount: '843',
      unit_amount: '337',
      blend_ratio: '40',
    });
    expect(amount('A04163', 5)).toMatchObject({ input_amount: null, unit_amount: '295' });
    expect(SEED_MIXES.map((m) => m.volume_factor)).toEqual(Array(5).fill('1.015'));
    expect(SEED_MIXES[0]?.fine_aggregate_ratio).toBe('47.0');
  });

  it('小数列の値はすべて小数の文字列(number ではない)', () => {
    const values: (string | null)[] = [
      ...SEED_MIXES.flatMap((m) => [m.volume_factor, m.fine_aggregate_ratio]),
      ...SEED_MIX_BIN_AMOUNTS.flatMap((a) => [a.input_amount, a.unit_amount, a.blend_ratio]),
    ];
    for (const v of values) {
      if (v !== null) {
        expect(typeof v).toBe('string');
        expect(v).toMatch(DECIMAL_TEXT);
      }
    }
  });

  it('設定キーはすべて SETTING_KEYS / hanteiKijunKey 由来', () => {
    const allowed = new Set<string>([
      SETTING_KEYS.companyName,
      SETTING_KEYS.factoryName,
      SETTING_KEYS.gosaDigits,
      ...[1, 2, 3, 4, 5, 6].map((k) => hanteiKijunKey(k)),
    ]);
    expect(new Set(SEED_SETTINGS.map((s) => s.setting_key))).toEqual(allowed);
    const value = (k: string) => SEED_SETTINGS.find((s) => s.setting_key === k)?.setting_value;
    expect(value(hanteiKijunKey(1))).toBe('1');
    expect(value(hanteiKijunKey(2))).toBe('2');
    expect(value(hanteiKijunKey(4))).toBe('3');
    expect(value(SETTING_KEYS.gosaDigits)).toBe('0');
  });

  it('実番号らしき電話番号を含まない(000 始まりの架空形式)', () => {
    for (const c of SEED_CONTRACTS) {
      expect(c.phone).toMatch(/^000-\d{3}-\d{4}$/);
      expect(c.phone).not.toMatch(REAL_PHONE_PATTERN);
    }
  });
});

describe('マスタ系サンプルデータ(マスタ系スキーマへの挿入)', () => {
  let dir: string;
  let db: Db;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-seed-masters-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('外部キー有効の接続で、親 → 子の順に全件挿入できる', () => {
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    const insertSetting = db.prepare(
      'INSERT INTO settings (setting_key, setting_value, remarks) VALUES (@setting_key, @setting_value, @remarks)',
    );
    const insertBin = db.prepare(
      'INSERT INTO bins (bin_no, material_kind, material_name, weigh_decimals, is_active, bin_symbol) ' +
        'VALUES (@bin_no, @material_kind, @material_name, @weigh_decimals, @is_active, @bin_symbol)',
    );
    const insertContract = db.prepare(
      'INSERT INTO contracts (contract_code, contractor_name, site_name, site_address, phone, remarks) ' +
        'VALUES (@contract_code, @contractor_name, @site_name, @site_address, @phone, @remarks)',
    );
    const insertMix = db.prepare(
      'INSERT INTO mixes (mix_no, nominal_name, nominal_strength, slump_cm, max_aggregate_mm, cement_type, ' +
        'volume_factor, remarks, fine_aggregate_ratio) VALUES (@mix_no, @nominal_name, @nominal_strength, ' +
        '@slump_cm, @max_aggregate_mm, @cement_type, @volume_factor, @remarks, @fine_aggregate_ratio)',
    );
    const insertAmount = db.prepare(
      'INSERT INTO mix_bin_amounts (mix_no, bin_no, input_amount, unit_amount, blend_ratio) ' +
        'VALUES (@mix_no, @bin_no, @input_amount, @unit_amount, @blend_ratio)',
    );

    db.transaction(() => {
      SEED_SETTINGS.forEach((r) => insertSetting.run(r));
      SEED_BINS.forEach((r) => insertBin.run(r));
      SEED_CONTRACTS.forEach((r) => insertContract.run(r));
      SEED_MIXES.forEach((r) => insertMix.run(r));
      SEED_MIX_BIN_AMOUNTS.forEach((r) => insertAmount.run(r));
    })();

    const count = (t: string): number =>
      (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    expect(count('settings')).toBe(9);
    expect(count('bins')).toBe(13);
    expect(count('contracts')).toBe(6);
    expect(count('mixes')).toBe(5);
    expect(count('mix_bin_amounts')).toBe(39);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    const stored = db
      .prepare("SELECT unit_amount FROM mix_bin_amounts WHERE mix_no = 'A02418' AND bin_no = 11")
      .get() as { unit_amount: string };
    expect(stored.unit_amount).toBe('3.30');
  });
});
