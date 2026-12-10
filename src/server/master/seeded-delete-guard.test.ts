import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { masterMessages } from '@/domain/master/messages';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { seedSampleData } from '@/server/db/seed';
import { createBinActions } from '@/server/master/bin-actions';
import { createContractActions } from '@/server/master/contract-actions';
import { createMixActions } from '@/server/master/mix-actions';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

/** 1 件の数値を返す SQL(COUNT など)。 */
const scalar = (db: Db, sql: string, ...params: (string | number)[]): number =>
  (db.prepare(sql).get(...params) as { c: number }).c;

/** 1 件の文字列を返す SQL。該当がなければ失敗させる(前提が崩れたことを明示する)。 */
const pickText = (db: Db, sql: string): string => {
  const row = db.prepare(sql).get() as { v: string } | undefined;
  if (row === undefined) throw new Error(`シードに前提の行がありません: ${sql}`);
  return row.v;
};

describe('シード投入済みの DB でのマスタ削除の拒否(統合)', () => {
  let dir: string;
  let db: Db;
  let contracts: ReturnType<typeof createContractActions>;
  let bins: ReturnType<typeof createBinActions>;
  let mixes: ReturnType<typeof createMixActions>;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-seeded-guard-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
    const seeded = seedSampleData(db);
    if (seeded.status !== 'seeded') throw new Error('シードが投入されていません');
    const deps = { getDb: () => db, logUnexpected: vi.fn(), revalidate: vi.fn() };
    contracts = createContractActions(deps);
    bins = createBinActions(deps);
    mixes = createMixActions(deps);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  describe('契約', () => {
    const usedContract = (): string =>
      pickText(
        db,
        `SELECT contract_code AS v FROM shipment_plans
          WHERE contract_code IN (SELECT contract_code FROM shipment_tickets)
          ORDER BY contract_code LIMIT 1`,
      );

    it('予定と伝票で使われている契約の削除を、伝票の件数付きで reference として拒否し、契約を残す(2.2)', async () => {
      // Arrange: 使用中であることを先に確かめる(拒否の検証が空振りしないため)
      const code = usedContract();
      const tickets = scalar(
        db,
        'SELECT COUNT(*) AS c FROM shipment_tickets WHERE contract_code = ?',
        code,
      );
      const plans = scalar(
        db,
        'SELECT COUNT(*) AS c FROM shipment_plans WHERE contract_code = ?',
        code,
      );
      expect(tickets).toBeGreaterThan(0);
      expect(plans).toBeGreaterThan(0);

      // Act
      const result = await contracts.remove(form({ contractCode: code }));

      // Assert
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.contractDeleteBlocked(tickets, plans) },
      });
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM contracts WHERE contract_code = ?', code)).toBe(
        1,
      );
    });

    it('使われていない契約は、登録した後に削除できる', async () => {
      // Arrange
      const code = 'ZZ-UNUSED';
      const registered = await contracts.register(
        form({
          mode: 'new',
          contractCode: code,
          contractorName: '未使用の施工者',
          siteName: '未使用の現場',
          siteAddress: '',
          phone: '',
          remarks: '',
        }),
      );
      expect(registered.ok).toBe(true);
      expect(
        scalar(db, 'SELECT COUNT(*) AS c FROM shipment_plans WHERE contract_code = ?', code),
      ).toBe(0);

      // Act
      const result = await contracts.remove(form({ contractCode: code }));

      // Assert
      expect(result).toEqual({ ok: true, value: null });
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM contracts WHERE contract_code = ?', code)).toBe(
        0,
      );
    });
  });

  describe('ビン', () => {
    it('配合表単位量と動荷重で使われているビンの削除を、件数付きで reference として拒否し、ビンを残す(5.2)', async () => {
      // Arrange
      const binNo = Number(
        pickText(
          db,
          'SELECT MIN(bin_no) AS v FROM mix_bin_amounts WHERE bin_no IN (SELECT bin_no FROM batch_records)',
        ),
      );
      const mixRows = scalar(
        db,
        'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE bin_no = ?',
        binNo,
      );
      const batchRows = scalar(
        db,
        'SELECT COUNT(*) AS c FROM batch_records WHERE bin_no = ?',
        binNo,
      );
      expect(mixRows).toBeGreaterThan(0);
      expect(batchRows).toBeGreaterThan(0);

      // Act
      const result = await bins.remove(form({ binNo: String(binNo) }));

      // Assert
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.binDeleteBlocked(mixRows, batchRows) },
      });
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM bins WHERE bin_no = ?', binNo)).toBe(1);
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE bin_no = ?', binNo)).toBe(
        mixRows,
      );
    });

    it('どの配合表単位量・動荷重・指示量からも使われていないビンは削除できる', async () => {
      // Arrange: ビン番号は 1〜13 がシードで埋まっているため、未使用のシードのビンを使う
      const binNo = Number(
        pickText(
          db,
          `SELECT bin_no AS v FROM bins
            WHERE bin_no NOT IN (SELECT bin_no FROM mix_bin_amounts)
              AND bin_no NOT IN (SELECT bin_no FROM batch_records)
              AND bin_no NOT IN (SELECT bin_no FROM plan_instructed_amounts)
            ORDER BY bin_no LIMIT 1`,
        ),
      );

      // Act
      const result = await bins.remove(form({ binNo: String(binNo) }));

      // Assert
      expect(result).toEqual({ ok: true, value: null });
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM bins WHERE bin_no = ?', binNo)).toBe(0);
    });
  });

  describe('配合', () => {
    const usedMix = (): string =>
      pickText(
        db,
        `SELECT mix_no AS v FROM shipment_plans
          WHERE mix_no IN (SELECT mix_no FROM shipment_tickets)
          ORDER BY mix_no LIMIT 1`,
      );

    it('予定と伝票で使われている配合の削除を、件数付きで reference として拒否し、配合とビン行を残す(10.2)', async () => {
      // Arrange
      const mixNo = usedMix();
      const plans = scalar(db, 'SELECT COUNT(*) AS c FROM shipment_plans WHERE mix_no = ?', mixNo);
      const slips = scalar(
        db,
        'SELECT COUNT(*) AS c FROM shipment_tickets WHERE mix_no = ?',
        mixNo,
      );
      const binRows = scalar(
        db,
        'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE mix_no = ?',
        mixNo,
      );
      expect(plans).toBeGreaterThan(0);
      expect(slips).toBeGreaterThan(0);
      expect(binRows).toBeGreaterThan(0);

      // Act
      const result = await mixes.remove(form({ mixNo }));

      // Assert
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.mixDeleteBlocked(plans, slips) },
      });
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM mixes WHERE mix_no = ?', mixNo)).toBe(1);
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE mix_no = ?', mixNo)).toBe(
        binRows,
      );
    });

    it('使われていない配合は、登録した後にヘッダとビン行ごと削除できる', async () => {
      // Arrange: ビン 4(細骨材。シードで使用中)に 1 行を持つ未使用の配合を登録する
      const mixNo = 'ZZ0001';
      const registered = await mixes.register(
        form({
          mode: 'new',
          mixNo,
          nominalName: '未使用',
          nominalStrength: '24',
          slumpCm: '18',
          maxAggregateMm: '20',
          cementType: '',
          volumeFactor: '1.015',
          fineAggregateRatio: '',
          remarks: '',
          rows: JSON.stringify([{ binNo: 4, inputAmount: '800', ratio: '', unitAmount: '800' }]),
        }),
      );
      expect(registered.ok).toBe(true);
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE mix_no = ?', mixNo)).toBe(
        1,
      );
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM shipment_plans WHERE mix_no = ?', mixNo)).toBe(
        0,
      );

      // Act
      const result = await mixes.remove(form({ mixNo }));

      // Assert
      expect(result).toEqual({ ok: true, value: null });
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM mixes WHERE mix_no = ?', mixNo)).toBe(0);
      expect(scalar(db, 'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE mix_no = ?', mixNo)).toBe(
        0,
      );
    });
  });
});
