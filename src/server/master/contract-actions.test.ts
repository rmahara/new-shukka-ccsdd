import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { masterMessages } from '@/domain/master/messages';
import { classifyError } from '@/server/actions/classify-error';
import type { ActionDeps } from '@/server/actions/define-action';
import { openDatabase, type Db } from '@/server/db/connection';
import { findContract, insertContract, listContracts } from '@/server/db/contracts-repo';
import { applyMigrations } from '@/server/db/migrate';
import { createContractActions, contractActions } from '@/server/master/contract-actions';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');
const SHORT_BUSY_TIMEOUT_MS = 150;
const REVALIDATE_PATH = '/master/contracts';

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

const validEntries = (overrides: Record<string, string> = {}): Record<string, string> => ({
  mode: 'new',
  contractCode: 'C001',
  contractorName: '施工者A',
  siteName: '現場A',
  siteAddress: '',
  phone: '03-1234-5678',
  remarks: '',
  ...overrides,
});

describe('契約の登録と削除の処理', () => {
  let dir: string;
  let dbPath: string;
  const opened: Db[] = [];
  let revalidateSpy: Mock<NonNullable<ActionDeps['revalidate']>>;

  const open = (): Db => {
    const db = openDatabase(dbPath, { busyTimeoutMs: SHORT_BUSY_TIMEOUT_MS });
    opened.push(db);
    return db;
  };
  const actionsFor = (db: Db) =>
    createContractActions({
      getDb: () => db,
      logUnexpected: vi.fn(),
      revalidate: revalidateSpy,
    });

  let db: Db;
  let actions: ReturnType<typeof createContractActions>;

  const insertPlan = (contract: string, shipNo: number): void => {
    db.prepare(
      'INSERT INTO shipment_plans (ship_date, ship_no, branch_no, contract_code) VALUES (?, ?, 1, ?)',
    ).run('2026-12-01', shipNo, contract);
  };
  const insertTicket = (contract: string, shipNo: number): void => {
    insertPlan(contract, shipNo);
    db.prepare(
      'INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, contract_code) VALUES (?, ?, 1, 1, ?)',
    ).run('2026-12-01', shipNo, contract);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-contract-actions-'));
    dbPath = join(dir, 'app.db');
    db = open();
    applyMigrations(db, MIGRATIONS_DIR);
    revalidateSpy = vi.fn<NonNullable<ActionDeps['revalidate']>>();
    actions = actionsFor(db);
  });
  afterEach(() => {
    for (const d of opened.splice(0)) {
      if (d.open) d.close();
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  describe('register', () => {
    it('新規登録に成功し、行を返して一覧の再取得を要求する(1.1, 1.6)', async () => {
      const result = await actions.register(form(validEntries()));
      expect(result).toEqual({
        ok: true,
        value: {
          contractCode: 'C001',
          contractorName: '施工者A',
          siteName: '現場A',
          siteAddress: null,
          phone: '03-1234-5678',
          remarks: null,
        },
      });
      expect(findContract(db, 'C001')?.siteName).toBe('現場A');
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('検証エラーが項目別に返り、保存も再取得もしない(1.1, 1.2)', async () => {
      const result = await actions.register(
        form(validEntries({ contractCode: '', siteName: '', phone: 'abc' })),
      );
      expect(result.ok).toBe(false);
      if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
      expect(Object.keys(result.error.fieldErrors).sort()).toEqual([
        'contractCode',
        'phone',
        'siteName',
      ]);
      expect(listContracts(db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('mode がなければ検証エラーになる', async () => {
      const entries = validEntries();
      const fd = new FormData();
      for (const [k, v] of Object.entries(entries)) if (k !== 'mode') fd.append(k, v);
      const result = await actions.register(fd);
      expect(result.ok).toBe(false);
      if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
      expect(Object.keys(result.error.fieldErrors)).toEqual(['mode']);
    });

    it('重複する新規登録は conflict で拒否し、既存の契約は変わらない(1.3)', async () => {
      await actions.register(form(validEntries()));
      revalidateSpy.mockClear();
      const result = await actions.register(form(validEntries({ siteName: '別の現場' })));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: masterMessages.contractDuplicate },
      });
      expect(findContract(db, 'C001')?.siteName).toBe('現場A');
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('大文字小文字だけが違う契約コードの新規登録も重複として拒否する', async () => {
      await actions.register(form(validEntries()));
      revalidateSpy.mockClear();
      const result = await actions.register(form(validEntries({ contractCode: 'c001' })));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: masterMessages.contractDuplicate },
      });
      expect(listContracts(db)).toHaveLength(1);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('更新は既存の契約を書き換える(1.6)', async () => {
      await actions.register(form(validEntries()));
      const result = await actions.register(
        form(validEntries({ mode: 'update', siteName: '新現場' })),
      );
      expect(result.ok).toBe(true);
      expect(findContract(db, 'C001')?.siteName).toBe('新現場');
    });

    it('更新対象が削除済みなら not_found(11.3)', async () => {
      const result = await actions.register(form(validEntries({ mode: 'update' })));
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('not_found');
      expect(listContracts(db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('同じ契約コードの新規登録を 2 つの接続から行うと 1 件だけ成功し、もう一方は conflict(1.4)', async () => {
      const other = actionsFor(open());
      const first = await actions.register(form(validEntries()));
      const second = await other.register(form(validEntries({ contractorName: '施工者B' })));
      expect(first.ok).toBe(true);
      expect(second).toEqual({
        ok: false,
        error: { kind: 'conflict', message: masterMessages.contractDuplicate },
      });
      expect(listContracts(db)).toHaveLength(1);
      expect(findContract(db, 'C001')?.contractorName).toBe('施工者A');
    });

    it('他の接続が書き込み中なら busy になり、書き込まれない(1.4)', async () => {
      const holder = open();
      holder.exec('BEGIN IMMEDIATE');
      try {
        const result = await actions.register(form(validEntries()));
        expect(result.ok).toBe(false);
        if (result.ok) throw new Error('失敗期待');
        expect(result.error.kind).toBe('busy');
      } finally {
        holder.exec('ROLLBACK');
      }
      expect(listContracts(db)).toHaveLength(0);
    });

    it('確認をすり抜けた主キー違反も conflict に分類される(1.4 の最後の砦)', () => {
      const row = {
        contractCode: 'C001',
        contractorName: 'A',
        siteName: 'A',
        siteAddress: null,
        phone: null,
        remarks: null,
      };
      insertContract(db, row);
      let caught: unknown;
      try {
        insertContract(open(), row);
      } catch (error) {
        caught = error;
      }
      expect(classifyError(caught, undefined).error.kind).toBe('conflict');
    });
  });

  describe('remove', () => {
    const seed = (): void =>
      insertContract(db, {
        contractCode: 'C001',
        contractorName: 'A',
        siteName: 'A',
        siteAddress: null,
        phone: null,
        remarks: null,
      });

    it('使われていない契約を削除し、再取得を要求する(2.4)', async () => {
      seed();
      const result = await actions.remove(form({ contractCode: 'C001' }));
      expect(result).toEqual({ ok: true, value: null });
      expect(findContract(db, 'C001')).toBeUndefined();
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('実績があれば実績の件数を示して reference で拒否する(2.2)', async () => {
      seed();
      insertTicket('C001', 1);
      insertTicket('C001', 2);
      insertPlan('C001', 3);
      const result = await actions.remove(form({ contractCode: 'C001' }));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.contractDeleteBlocked(2, 3) },
      });
      expect(
        result.ok === false && result.error.kind === 'reference' && result.error.message,
      ).toContain('出荷実績が 2 件');
      expect(findContract(db, 'C001')).toBeDefined();
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('予定だけなら予定の件数を示して reference で拒否する(2.2)', async () => {
      seed();
      insertPlan('C001', 1);
      const result = await actions.remove(form({ contractCode: 'C001' }));
      expect(result.ok).toBe(false);
      if (result.ok || result.error.kind !== 'reference') throw new Error('reference 期待');
      expect(result.error.message).toContain('出荷予定が 1 件');
    });

    it('確認後に使われ始めた契約は、削除実行時点の件数で拒否される(2.3)', async () => {
      seed();
      // 画面で確認した時点では未使用だったが、削除前に別の利用者が予定を登録した
      insertPlan('C001', 1);
      const result = await actions.remove(form({ contractCode: 'C001' }));
      expect(result.ok).toBe(false);
      expect(findContract(db, 'C001')).toBeDefined();
    });

    it('すでに削除済みなら not_found(11.3)', async () => {
      const result = await actions.remove(form({ contractCode: 'C001' }));
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('not_found');
    });

    it('契約コードがなければ検証エラー', async () => {
      const result = await actions.remove(form({}));
      expect(result.ok).toBe(false);
      if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
      expect(Object.keys(result.error.fieldErrors)).toEqual(['contractCode']);
    });
  });

  it('既定の contractActions は register と remove を公開する', () => {
    expect(typeof contractActions.register).toBe('function');
    expect(typeof contractActions.remove).toBe('function');
  });
});
