import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { planKeyToString } from '@/domain/shukka/keys';
import { shukkaMessages } from '@/domain/shukka/messages';
import type { ActionDeps } from '@/server/actions/define-action';
import type { Db } from '@/server/db/connection';
import { deletePlan, listPlansOfDate } from '@/server/db/plans-repo';
import { runInTransaction } from '@/server/db/transaction';
import { createPlanActions, planActions } from '@/server/shukka/plan-actions';
import {
  openTempDb,
  openTempDbPair,
  seedContract,
  seedBin,
  seedMix,
  seedPlan,
  seedPlanInstructedAmount,
  seedTicket,
  type TempDb,
  type TempDbPair,
} from '../../../tests/shukka-fixtures';

const REVALIDATE_PATH = '/shukka/plans';
const DATE = '2026-12-16';

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

const entries = (overrides: Record<string, string> = {}): Record<string, string> => ({
  mode: 'new',
  shipDate: DATE,
  contractCode: 'K001',
  mixNo: 'H001',
  plannedQuantity: '3.50',
  startTime: '08:30',
  remarks: '',
  ...overrides,
});

describe('予定の登録・更新の処理', () => {
  let revalidateSpy: Mock<NonNullable<ActionDeps['revalidate']>>;
  const actionsFor = (db: Db) =>
    createPlanActions({ getDb: () => db, logUnexpected: vi.fn(), revalidate: revalidateSpy });

  beforeEach(() => {
    revalidateSpy = vi.fn<NonNullable<ActionDeps['revalidate']>>();
  });

  describe('単一接続', () => {
    let temp: TempDb;
    let actions: ReturnType<typeof createPlanActions>;
    const seedMasters = (): void => {
      seedContract(temp.db, { contractCode: 'K001' });
      seedContract(temp.db, { contractCode: 'K002' });
      seedMix(temp.db, { mixNo: 'H001' });
      seedMix(temp.db, { mixNo: 'H002' });
    };

    beforeEach(() => {
      temp = openTempDb();
      seedMasters();
      actions = actionsFor(temp.db);
    });
    afterEach(() => temp.cleanup());

    it('新規登録は採番した出荷日・出荷No・枝番を返し、再取得を要求する(1.2, 1.9)', async () => {
      const result = await actions.register(form(entries()));
      expect(result).toEqual({ ok: true, value: { shipDate: DATE, shipNo: 1, branchNo: 1 } });
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(1);
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('同日・同契約・同配合は出荷No-枝番入りの conflict で拒否する(1.3)', async () => {
      await actions.register(form(entries()));
      revalidateSpy.mockClear();
      const result = await actions.register(form(entries({ plannedQuantity: '9' })));
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'conflict',
          message: shukkaMessages.planDuplicate(DATE, { shipNo: 1, branchNo: 1 }),
        },
      });
      expect(result.ok === false && 'message' in result.error && result.error.message).toContain(
        '001-01',
      );
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(1);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('同契約で配合が違えば同じ出荷No の次の枝番、別契約なら次の出荷No(1.4, 1.5)', async () => {
      await actions.register(form(entries()));
      const sameContract = await actions.register(form(entries({ mixNo: 'H002' })));
      const otherContract = await actions.register(form(entries({ contractCode: 'K002' })));
      expect(sameContract).toEqual({ ok: true, value: { shipDate: DATE, shipNo: 1, branchNo: 2 } });
      expect(otherContract).toEqual({
        ok: true,
        value: { shipDate: DATE, shipNo: 2, branchNo: 1 },
      });
    });

    it('最大番号の予定を削除すると、その番号を再利用する(1.5)', async () => {
      await actions.register(form(entries()));
      await actions.register(form(entries({ contractCode: 'K002' })));
      temp.db.prepare('DELETE FROM shipment_plans WHERE ship_no = 2').run();
      const result = await actions.register(form(entries({ contractCode: 'K002', mixNo: 'H002' })));
      expect(result).toEqual({ ok: true, value: { shipDate: DATE, shipNo: 2, branchNo: 1 } });
    });

    it('未登録の契約は contractCode の検証エラーで保存しない(10.2)', async () => {
      const result = await actions.register(form(entries({ contractCode: 'ZZZ' })));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'validation', fieldErrors: { contractCode: '未登録の契約です(ZZZ)。' } },
      });
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('未登録の配合は mixNo の検証エラーで保存しない(10.2)', async () => {
      const result = await actions.register(form(entries({ mixNo: 'ZZZ' })));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'validation', fieldErrors: { mixNo: '未登録の配合です(ZZZ)。' } },
      });
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(0);
    });

    it('両方が未登録なら項目別に両方返す(10.2)', async () => {
      const result = await actions.register(form(entries({ contractCode: 'Y', mixNo: 'Z' })));
      if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
      expect(Object.keys(result.error.fieldErrors).sort()).toEqual(['contractCode', 'mixNo']);
    });

    it('大文字小文字の違うコードはマスタ表記に直して保存する', async () => {
      const result = await actions.register(form(entries({ contractCode: 'k001' })));
      expect(result.ok).toBe(true);
      expect(listPlansOfDate(temp.db, DATE)[0]?.contractCode).toBe('K001');
    });

    it('入力の検証エラーは項目別で、保存も再取得もしない(1.2)', async () => {
      const result = await actions.register(form(entries({ plannedQuantity: '0', startTime: '' })));
      if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
      expect(Object.keys(result.error.fieldErrors).sort()).toEqual([
        'plannedQuantity',
        'startTime',
      ]);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('出荷No が上限の日に別契約を追加すると shipNoLimitReached で拒否する(1.7)', async () => {
      seedPlan(temp.db, { shipDate: DATE, shipNo: 999, contractCode: 'K002', mixNo: 'H001' });
      const result = await actions.register(form(entries()));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: shukkaMessages.shipNoLimitReached(DATE) },
      });
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(1);
    });

    it('枝番が上限の契約に追加すると branchNoLimitReached で拒否する(1.7)', async () => {
      seedPlan(temp.db, {
        shipDate: DATE,
        shipNo: 7,
        branchNo: 99,
        contractCode: 'K001',
        mixNo: 'H002',
      });
      const result = await actions.register(form(entries()));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: shukkaMessages.branchNoLimitReached(DATE, 7) },
      });
    });

    describe('更新', () => {
      const updateEntries = (overrides: Record<string, string> = {}): Record<string, string> =>
        entries({
          mode: 'update',
          shipNo: '1',
          branchNo: '1',
          plannedQuantity: '5',
          startTime: '10:00',
          remarks: '変更後',
          ...overrides,
        });

      it('数量・開始時刻・備考だけを更新し、契約・配合は変えない(2.1, 2.2, 2.8)', async () => {
        await actions.register(form(entries()));
        revalidateSpy.mockClear();
        const result = await actions.register(
          form(updateEntries({ contractCode: 'K002', mixNo: 'H002', shipDate: DATE })),
        );
        expect(result).toEqual({ ok: true, value: { shipDate: DATE, shipNo: 1, branchNo: 1 } });
        const [row] = listPlansOfDate(temp.db, DATE);
        expect(row).toMatchObject({
          shipNo: 1,
          branchNo: 1,
          contractCode: 'K001',
          mixNo: 'H001',
          plannedQuantity: '5',
          startTime: '10:00',
          remarks: '変更後',
        });
        expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
      });

      it('対象がなければ not_found で再取得しない(2.9)', async () => {
        const result = await actions.register(form(updateEntries({ shipNo: '5' })));
        expect(result.ok).toBe(false);
        if (result.ok) throw new Error('失敗期待');
        expect(result.error.kind).toBe('not_found');
        expect(result.error).toMatchObject({ message: expect.stringContaining('ほかの利用者') });
        expect(revalidateSpy).not.toHaveBeenCalled();
      });

      it('更新で shipNo がなければ検証エラー(2.3)', async () => {
        const fd = form(updateEntries());
        fd.delete('shipNo');
        const result = await actions.register(fd);
        if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
        expect(Object.keys(result.error.fieldErrors)).toEqual(['shipNo']);
      });
    });

    it('既定の planActions は register を公開する', () => {
      expect(typeof planActions.register).toBe('function');
    });
  });

  describe('2 つの接続', () => {
    let pair: TempDbPair;
    beforeEach(() => {
      pair = openTempDbPair({ busyTimeoutMs: 20 });
      seedContract(pair.a, { contractCode: 'K001' });
      seedContract(pair.a, { contractCode: 'K002' });
      seedMix(pair.a, { mixNo: 'H001' });
    });
    afterEach(() => pair.cleanup());

    it('続けて登録すると後の接続が先の保存結果を読んで次の番号になる(1.4, 1.5)', async () => {
      const first = await actionsFor(pair.a).register(form(entries()));
      const second = await actionsFor(pair.b).register(form(entries({ contractCode: 'K002' })));
      expect(first).toEqual({ ok: true, value: { shipDate: DATE, shipNo: 1, branchNo: 1 } });
      expect(second).toEqual({ ok: true, value: { shipDate: DATE, shipNo: 2, branchNo: 1 } });
    });

    it('同じ予定を 2 つの接続から登録すると 1 件だけ成功し、後は重複エラー(1.3)', async () => {
      const first = await actionsFor(pair.a).register(form(entries()));
      const second = await actionsFor(pair.b).register(form(entries()));
      expect(first.ok).toBe(true);
      expect(second).toEqual({
        ok: false,
        error: {
          kind: 'conflict',
          message: shukkaMessages.planDuplicate(DATE, { shipNo: 1, branchNo: 1 }),
        },
      });
      expect(listPlansOfDate(pair.a, DATE)).toHaveLength(1);
    });

    it('他の接続が書き込み中なら busy になり、何も保存されない(1.10)', async () => {
      pair.a.exec('BEGIN IMMEDIATE');
      try {
        const result = await actionsFor(pair.b).register(form(entries()));
        expect(result.ok).toBe(false);
        if (result.ok) throw new Error('失敗期待');
        expect(result.error.kind).toBe('busy');
        expect(result.error).toMatchObject({ message: expect.stringContaining('ほかの操作') });
      } finally {
        pair.a.exec('ROLLBACK');
      }
      expect(listPlansOfDate(pair.a, DATE)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });
  });
});

describe('予定の削除の処理', () => {
  const planKey = { shipDate: DATE, shipNo: 1, branchNo: 1 };
  const keyText = planKeyToString(planKey);
  let revalidateSpy: Mock<NonNullable<ActionDeps['revalidate']>>;
  const actionsFor = (db: Db) =>
    createPlanActions({ getDb: () => db, logUnexpected: vi.fn(), revalidate: revalidateSpy });
  const countAmounts = (db: Db): number =>
    (db.prepare('SELECT COUNT(*) AS c FROM plan_instructed_amounts').get() as { c: number }).c;
  const seedPlanWithAmounts = (db: Db): void => {
    seedContract(db, { contractCode: 'K001' });
    seedMix(db, { mixNo: 'H001' });
    seedBin(db, { binNo: 1 });
    seedBin(db, { binNo: 2 });
    seedPlan(db, { ...planKey, contractCode: 'K001', mixNo: 'H001' });
    seedPlanInstructedAmount(db, { ...planKey, binNo: 1 });
    seedPlanInstructedAmount(db, { ...planKey, binNo: 2 });
  };
  const keyForm = (text: string): FormData => form({ planKey: text });

  beforeEach(() => {
    revalidateSpy = vi.fn<NonNullable<ActionDeps['revalidate']>>();
  });

  it('planKey の文字列を PlanKey として受け取り、予定と指示配合値を削除して再取得を要求する(2.7)', async () => {
    const temp = openTempDb();
    try {
      seedPlanWithAmounts(temp.db);
      const result = await actionsFor(temp.db).remove(keyForm(keyText));
      expect(result).toEqual({ ok: true, value: null });
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(0);
      expect(countAmounts(temp.db)).toBe(0);
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    } finally {
      temp.cleanup();
    }
  });

  it('伝票があれば件数付きの reference で拒否し、予定も指示配合値も残す(2.5)', async () => {
    const temp = openTempDb();
    try {
      seedPlanWithAmounts(temp.db);
      seedTicket(temp.db, { ...planKey, ticketSeq: 1, contractCode: 'K001', mixNo: 'H001' });
      seedTicket(temp.db, { ...planKey, ticketSeq: 2, contractCode: 'K001', mixNo: 'H001' });
      const result = await actionsFor(temp.db).remove(keyForm(keyText));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: shukkaMessages.planDeleteBlocked(2) },
      });
      expect(result.ok === false && 'message' in result.error && result.error.message).toContain(
        '2 件',
      );
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(1);
      expect(countAmounts(temp.db)).toBe(2);
      expect(revalidateSpy).not.toHaveBeenCalled();
    } finally {
      temp.cleanup();
    }
  });

  it('確認の後に別の接続が伝票を登録していても、保存の中の再確認で拒否する(2.6)', async () => {
    const pair = openTempDbPair({ busyTimeoutMs: 20 });
    try {
      seedPlanWithAmounts(pair.a);
      // 利用者が削除を確認した後に、別の接続が伝票を登録した状態
      seedTicket(pair.a, { ...planKey, ticketSeq: 1, contractCode: 'K001', mixNo: 'H001' });
      const result = await actionsFor(pair.b).remove(keyForm(keyText));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: shukkaMessages.planDeleteBlocked(1) },
      });
      expect(listPlansOfDate(pair.a, DATE)).toHaveLength(1);
      expect(countAmounts(pair.a)).toBe(2);
    } finally {
      pair.cleanup();
    }
  });

  it('伝票ありの予定を deletePlan が外部キーで拒否されると、指示配合値の削除も戻る(2.7)', () => {
    const temp = openTempDb();
    try {
      seedPlanWithAmounts(temp.db);
      seedTicket(temp.db, { ...planKey, ticketSeq: 1, contractCode: 'K001', mixNo: 'H001' });
      expect(() => runInTransaction(temp.db, (tx) => deletePlan(tx, planKey))).toThrow(
        /FOREIGN KEY/,
      );
      expect(countAmounts(temp.db)).toBe(2);
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(1);
    } finally {
      temp.cleanup();
    }
  });

  it('対象がなければ not_found(ほかの利用者が削除した可能性)で再取得しない(2.9)', async () => {
    const temp = openTempDb();
    try {
      const result = await actionsFor(temp.db).remove(keyForm(keyText));
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('not_found');
      expect(result.error).toMatchObject({ message: expect.stringContaining('ほかの利用者') });
      expect(revalidateSpy).not.toHaveBeenCalled();
    } finally {
      temp.cleanup();
    }
  });

  it('planKey が無い・形式違反なら検証エラーで何も削除しない', async () => {
    const temp = openTempDb();
    try {
      seedPlanWithAmounts(temp.db);
      const actions = actionsFor(temp.db);
      for (const bad of ['', 'abc', '2026-12-16|01|1']) {
        const result = await actions.remove(keyForm(bad));
        if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
        expect(Object.keys(result.error.fieldErrors)).toEqual(['planKey']);
      }
      expect(listPlansOfDate(temp.db, DATE)).toHaveLength(1);
    } finally {
      temp.cleanup();
    }
  });

  it('削除しても残りの予定の番号は振り直さず、削除した最大番号は次の登録で再利用する(2.7, 1.5)', async () => {
    const temp = openTempDb();
    try {
      seedContract(temp.db, { contractCode: 'K001' });
      seedContract(temp.db, { contractCode: 'K002' });
      seedContract(temp.db, { contractCode: 'K003' });
      seedMix(temp.db, { mixNo: 'H001' });
      for (const [i, c] of ['K001', 'K002', 'K003'].entries()) {
        seedPlan(temp.db, { shipDate: DATE, shipNo: i + 1, contractCode: c, mixNo: 'H001' });
      }
      const actions = actionsFor(temp.db);
      expect((await actions.remove(keyForm(keyText))).ok).toBe(true);
      expect(listPlansOfDate(temp.db, DATE).map((p) => p.shipNo)).toEqual([2, 3]);

      expect(
        (await actions.remove(keyForm(planKeyToString({ shipDate: DATE, shipNo: 3, branchNo: 1 }))))
          .ok,
      ).toBe(true);
      const registered = await actions.register(form({ ...entries(), contractCode: 'K003' }));
      expect(registered).toEqual({ ok: true, value: { shipDate: DATE, shipNo: 3, branchNo: 1 } });
    } finally {
      temp.cleanup();
    }
  });

  it('既定の planActions は remove を公開する', () => {
    expect(typeof planActions.remove).toBe('function');
  });
});
