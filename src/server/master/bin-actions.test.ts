import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { BinRow } from '@/domain/master/bin';
import { masterMessages } from '@/domain/master/messages';
import { classifyError } from '@/server/actions/classify-error';
import type { ActionDeps } from '@/server/actions/define-action';
import { findBin, insertBin, listBins } from '@/server/db/bins-repo';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { binActions, createBinActions } from '@/server/master/bin-actions';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');
const REVALIDATE_PATH = '/master/bins';

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

const validEntries = (overrides: Record<string, string> = {}): Record<string, string> => ({
  mode: 'new',
  binNo: '4',
  materialKind: '4',
  materialName: '砂A',
  binSymbol: 'S1',
  weighDecimals: '2',
  isActive: 'on',
  ...overrides,
});

const row = (overrides: Partial<BinRow> = {}): BinRow => ({
  binNo: 4,
  materialKind: 4,
  materialName: '砂A',
  weighDecimals: 2,
  isActive: true,
  binSymbol: 'S1',
  ...overrides,
});

describe('ビンの登録と削除の処理', () => {
  let dir: string;
  let db: Db;
  let revalidateSpy: Mock<NonNullable<ActionDeps['revalidate']>>;
  let actions: ReturnType<typeof createBinActions>;

  const insertMixAmount = (mixNo: string, binNo: number): void => {
    db.prepare('INSERT OR IGNORE INTO mixes (mix_no) VALUES (?)').run(mixNo);
    db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no, unit_amount) VALUES (?, ?, ?)').run(
      mixNo,
      binNo,
      '123.45',
    );
  };
  const insertBatchRecord = (batchNo: number, binNo: number): void => {
    db.prepare(
      "INSERT OR IGNORE INTO shipment_plans (ship_date, ship_no, branch_no) VALUES ('2026-12-10', 1, 1)",
    ).run();
    db.prepare(
      "INSERT OR IGNORE INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq) VALUES ('2026-12-10', 1, 1, 1)",
    ).run();
    db.prepare(
      "INSERT INTO batch_records (ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no) VALUES ('2026-12-10', 1, 1, 1, ?, ?)",
    ).run(batchNo, binNo);
  };
  const countRows = (table: string): number =>
    (db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number }).c;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-bin-actions-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
    revalidateSpy = vi.fn<NonNullable<ActionDeps['revalidate']>>();
    actions = createBinActions({
      getDb: () => db,
      logUnexpected: vi.fn(),
      revalidate: revalidateSpy,
    });
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  describe('register: 新規', () => {
    it('保存に成功し、行を返して一覧の再取得を要求する(3.8)', async () => {
      const result = await actions.register(form(validEntries()));
      expect(result).toEqual({ ok: true, value: { status: 'saved', row: row() } });
      expect(findBin(db, 4)).toEqual(row());
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('検証エラーは保存も再取得もしない', async () => {
      const result = await actions.register(form(validEntries({ binSymbol: '', binNo: '' })));
      expect(result.ok).toBe(false);
      if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
      expect(Object.keys(result.error.fieldErrors).sort()).toEqual(['binNo', 'binSymbol']);
      expect(listBins(db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('ビン番号の重複は conflict で拒否し、既存のビンは変わらない(3.8)', async () => {
      insertBin(db, row());
      const result = await actions.register(
        form(validEntries({ materialName: '別', binSymbol: 'ZZ', weighDecimals: '0' })),
      );
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: masterMessages.binNoDuplicate },
      });
      expect(findBin(db, 4)).toEqual(row());
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('ビン記号の重複は大文字小文字違いでも conflict で拒否する(3.4)', async () => {
      insertBin(db, row({ binSymbol: 'Ab' }));
      const result = await actions.register(form(validEntries({ binNo: '5', binSymbol: 'aB' })));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: masterMessages.binSymbolDuplicate },
      });
      expect(findBin(db, 5)).toBeUndefined();
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('上限に達した区分は、未使用ビンも数えて validation(materialKind)で拒否する(3.5, 3.6)', async () => {
      insertBin(db, row({ binNo: 1, materialKind: 1, binSymbol: 'C', isActive: false }));
      const result = await actions.register(
        form(validEntries({ binNo: '2', materialKind: '1', binSymbol: 'C2' })),
      );
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'validation',
          fieldErrors: { materialKind: masterMessages.binKindLimitReached(1, 1) },
        },
      });
      expect(findBin(db, 2)).toBeUndefined();
    });

    it('上限に満たない区分には登録できる', async () => {
      insertBin(db, row({ binNo: 1, materialKind: 4, binSymbol: 'A' }));
      insertBin(db, row({ binNo: 2, materialKind: 4, binSymbol: 'B' }));
      const result = await actions.register(form(validEntries({ binNo: '3', binSymbol: 'C' })));
      expect(result.ok).toBe(true);
      expect(listBins(db)).toHaveLength(3);
    });
  });

  describe('register: 更新', () => {
    it('更新対象がなければ not_found(11.3)', async () => {
      const result = await actions.register(form(validEntries({ mode: 'update' })));
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('not_found');
      expect(listBins(db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('自分自身のビン記号は重複とみなさない(3.4)', async () => {
      insertBin(db, row());
      const result = await actions.register(
        form(validEntries({ mode: 'update', materialName: '砂B' })),
      );
      expect(result.ok).toBe(true);
      expect(findBin(db, 4)?.materialName).toBe('砂B');
    });

    it('他のビンのビン記号への変更は conflict で拒否する(3.4)', async () => {
      insertBin(db, row());
      insertBin(db, row({ binNo: 5, binSymbol: 'S2' }));
      const result = await actions.register(
        form(validEntries({ mode: 'update', binSymbol: 's2' })),
      );
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: masterMessages.binSymbolDuplicate },
      });
      expect(findBin(db, 4)?.binSymbol).toBe('S1');
    });

    it('上限ちょうどの区分でも、自分自身は数えないので他の項目を変えられる(3.5)', async () => {
      insertBin(db, row({ binNo: 1, materialKind: 1, binSymbol: 'C', isActive: true }));
      const result = await actions.register(
        form(
          validEntries({
            mode: 'update',
            binNo: '1',
            materialKind: '1',
            binSymbol: 'C',
            materialName: '普通セメント',
            isActive: '',
          }),
        ),
      );
      expect(result.ok).toBe(true);
      expect(findBin(db, 1)).toMatchObject({ materialName: '普通セメント', isActive: false });
    });

    it('上限に達した別の区分へ移す更新は拒否する(3.5)', async () => {
      insertBin(db, row({ binNo: 1, materialKind: 1, binSymbol: 'C', isActive: false }));
      insertBin(db, row());
      const result = await actions.register(
        form(validEntries({ mode: 'update', materialKind: '1' })),
      );
      expect(result.ok).toBe(false);
      if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
      expect(result.error.fieldErrors.materialKind).toBe(masterMessages.binKindLimitReached(1, 1));
      expect(findBin(db, 4)?.materialKind).toBe(4);
    });
  });

  describe('register: 小数桁を減らす(4.1〜4.4)', () => {
    const seedUsedBin = (): void => {
      insertBin(db, row({ weighDecimals: 3 }));
      insertMixAmount('M1', 4);
      insertBatchRecord(1, 4);
    };
    const reduce = (extra: Record<string, string> = {}): Promise<unknown> =>
      actions.register(form(validEntries({ mode: 'update', weighDecimals: '1', ...extra })));

    it('使用中のビンの桁減らしは確認を求め、保存しない(4.1)', async () => {
      seedUsedBin();
      const result = await reduce();
      expect(result).toEqual({
        ok: true,
        value: { status: 'needs_confirmation', message: masterMessages.binDecimalsReduceWarning },
      });
      expect(findBin(db, 4)?.weighDecimals).toBe(3);
      // 確認要求は成功の Result なので defineAction が再取得を要求するが、DB は変わっていない
    });

    it('確認済みの印付き再送信で小数桁だけ更新し、配合表単位量と動荷重は変えない(4.2, 4.3)', async () => {
      seedUsedBin();
      const result = await reduce({ confirmedDecimalsReduction: 'on', materialName: '砂B' });
      expect(result).toEqual({
        ok: true,
        value: { status: 'saved', row: row({ weighDecimals: 1, materialName: '砂B' }) },
      });
      expect(findBin(db, 4)?.weighDecimals).toBe(1);
      expect(countRows('mix_bin_amounts')).toBe(1);
      expect(countRows('batch_records')).toBe(1);
      expect(
        (db.prepare('SELECT unit_amount AS u FROM mix_bin_amounts').get() as { u: string }).u,
      ).toBe('123.45');
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('動荷重だけで使われている場合も確認を求める(4.1)', async () => {
      insertBin(db, row({ weighDecimals: 3 }));
      insertBatchRecord(1, 4);
      const result = await reduce();
      expect(result).toMatchObject({ ok: true, value: { status: 'needs_confirmation' } });
    });

    it('印付きでも使用状況が 0 なら警告なしで保存する(4.3 の再確認)', async () => {
      insertBin(db, row({ weighDecimals: 3 }));
      const result = await reduce({ confirmedDecimalsReduction: 'on' });
      expect(result).toMatchObject({ ok: true, value: { status: 'saved' } });
      expect(findBin(db, 4)?.weighDecimals).toBe(1);
    });

    it('未使用ビンの桁減らしは警告なしで保存する(4.4)', async () => {
      insertBin(db, row({ weighDecimals: 3 }));
      const result = await reduce();
      expect(result).toMatchObject({ ok: true, value: { status: 'saved' } });
      expect(findBin(db, 4)?.weighDecimals).toBe(1);
    });

    it('使用中でも桁を増やす・同じなら警告なしで保存する(4.4)', async () => {
      seedUsedBin();
      const same = await reduce({ weighDecimals: '3' });
      const more = await reduce({ weighDecimals: '4' });
      expect(same).toMatchObject({ ok: true, value: { status: 'saved' } });
      expect(more).toMatchObject({ ok: true, value: { status: 'saved' } });
      expect(findBin(db, 4)?.weighDecimals).toBe(4);
    });

    it('先の検査(ビン記号の重複)が桁減らしの確認より先に働く', async () => {
      seedUsedBin();
      insertBin(db, row({ binNo: 5, binSymbol: 'S2' }));
      const result = await reduce({ binSymbol: 'S2' });
      expect(result).toMatchObject({ ok: false, error: { kind: 'conflict' } });
    });
  });

  describe('remove', () => {
    it('使われていないビンを削除し、再取得を要求する(5.3)', async () => {
      insertBin(db, row());
      const result = await actions.remove(form({ binNo: '4' }));
      expect(result).toEqual({ ok: true, value: null });
      expect(findBin(db, 4)).toBeUndefined();
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('配合表単位量で使われていれば件数を示して reference で拒否する(5.2)', async () => {
      insertBin(db, row());
      insertMixAmount('M1', 4);
      insertMixAmount('M2', 4);
      const result = await actions.remove(form({ binNo: '4' }));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.binDeleteBlocked(2, 0) },
      });
      expect(
        result.ok === false && result.error.kind === 'reference' && result.error.message,
      ).toContain('使用する');
      expect(findBin(db, 4)).toBeDefined();
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('動荷重で使われていれば件数を示して reference で拒否する(5.2)', async () => {
      insertBin(db, row());
      insertBatchRecord(1, 4);
      insertBatchRecord(2, 4);
      insertBatchRecord(3, 4);
      const result = await actions.remove(form({ binNo: '4' }));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.binDeleteBlocked(0, 3) },
      });
      expect(findBin(db, 4)).toBeDefined();
    });

    it('出荷指示配合値だけで使われていても件数を示して reference で拒否する', async () => {
      insertBin(db, row());
      db.prepare(
        "INSERT INTO shipment_plans (ship_date, ship_no, branch_no) VALUES ('2026-12-10', 1, 1)",
      ).run();
      db.prepare(
        "INSERT INTO plan_instructed_amounts (ship_date, ship_no, branch_no, bin_no, instructed_amount) VALUES ('2026-12-10', 1, 1, 4, '100')",
      ).run();
      const result = await actions.remove(form({ binNo: '4' }));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.binDeleteBlocked(0, 0, 1) },
      });
      expect(findBin(db, 4)).toBeDefined();
    });

    it('すでに削除済みなら not_found(5.3, 11.3)', async () => {
      const result = await actions.remove(form({ binNo: '4' }));
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('not_found');
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('ビン番号がなければ検証エラー', async () => {
      const result = await actions.remove(form({}));
      expect(result.ok).toBe(false);
      if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
      expect(Object.keys(result.error.fieldErrors)).toEqual(['binNo']);
    });
  });

  it('確認をすり抜けたビン記号の UNIQUE 違反も conflict に分類される(3.4 の最後の砦)', () => {
    insertBin(db, row());
    let caught: unknown;
    try {
      insertBin(db, row({ binNo: 5, binSymbol: 's1' }));
    } catch (error) {
      caught = error;
    }
    expect(classifyError(caught, undefined).error.kind).toBe('conflict');
  });

  it('既定の binActions は register と remove を公開する', () => {
    expect(typeof binActions.register).toBe('function');
    expect(typeof binActions.remove).toBe('function');
  });
});
