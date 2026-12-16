import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { planKeyToString, ticketKeyToString } from '@/domain/shukka/keys';
import { shukkaMessages } from '@/domain/shukka/messages';
import type { ActionDeps } from '@/server/actions/define-action';
import type { Db } from '@/server/db/connection';
import { createTicketActions, ticketActions } from '@/server/shukka/ticket-actions';
import {
  openTempDb,
  openTempDbPair,
  seedBatchRow,
  seedBin,
  seedContract,
  seedMix,
  seedPlan,
  seedTicket,
  type TempDb,
  type TempDbPair,
} from '../../../tests/shukka-fixtures';

const REVALIDATE_PATH = '/shukka/tickets';
const DATE = '2026-12-16';
const planKey = { shipDate: DATE, shipNo: 1, branchNo: 1 };
const planKeyText = planKeyToString(planKey);

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

const newEntries = (overrides: Record<string, string> = {}): Record<string, string> => ({
  mode: 'new',
  planKey: planKeyText,
  vehicleNo: '1234',
  producedQuantity: '3.00',
  departureTime: '09:00',
  ...overrides,
});

interface TicketDbRow {
  ticket_seq: number;
  daily_ticket_seq: number | null;
  contract_code: string | null;
  mix_no: string | null;
  vehicle_no: string | null;
  produced_quantity: string | null;
  departure_time: string | null;
}

const listTickets = (db: Db): TicketDbRow[] =>
  db
    .prepare(
      'SELECT ticket_seq, daily_ticket_seq, contract_code, mix_no, vehicle_no, produced_quantity, departure_time ' +
        'FROM shipment_tickets ORDER BY ship_no, branch_no, ticket_seq',
    )
    .all() as TicketDbRow[];

const seedMasters = (db: Db): void => {
  seedContract(db, { contractCode: 'K001' });
  seedContract(db, { contractCode: 'K002' });
  seedMix(db, { mixNo: 'H001' });
  seedMix(db, { mixNo: 'H002' });
  seedBin(db, { binNo: 1 });
};

const seedPlanOne = (db: Db): void => {
  seedPlan(db, { ...planKey, contractCode: 'K001', mixNo: 'H001' });
};

describe('伝票の登録・更新・削除の処理', () => {
  let revalidateSpy: Mock<NonNullable<ActionDeps['revalidate']>>;
  const actionsFor = (db: Db) =>
    createTicketActions({ getDb: () => db, logUnexpected: vi.fn(), revalidate: revalidateSpy });

  beforeEach(() => {
    revalidateSpy = vi.fn<NonNullable<ActionDeps['revalidate']>>();
  });

  describe('単一接続', () => {
    let temp: TempDb;
    let actions: ReturnType<typeof createTicketActions>;

    beforeEach(() => {
      temp = openTempDb();
      seedMasters(temp.db);
      seedPlanOne(temp.db);
      actions = actionsFor(temp.db);
    });
    afterEach(() => temp.cleanup());

    it('新規登録は予定から契約・配合を写し、採番した番号を返して再取得を要求する(4.8, 4.9, 4.11)', async () => {
      const result = await actions.register(form(newEntries()));
      expect(result).toEqual({ ok: true, value: { planKey, ticketSeq: 1, dailyTicketSeq: 1 } });
      expect(listTickets(temp.db)).toEqual([
        {
          ticket_seq: 1,
          daily_ticket_seq: 1,
          contract_code: 'K001',
          mix_no: 'H001',
          vehicle_no: '1234',
          produced_quantity: '3.00',
          departure_time: '09:00',
        },
      ]);
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('画面の目安より後に別の伝票が入っていても、保存の時点の番号で登録する(4.5, 4.8)', async () => {
      // 画面は伝票No 1・累計台数 1 を目安に表示した後、別の伝票が 2 件入った状態
      seedTicket(temp.db, {
        ...planKey,
        ticketSeq: 1,
        dailyTicketSeq: 1,
        contractCode: 'K001',
        mixNo: 'H001',
      });
      seedTicket(temp.db, {
        ...planKey,
        ticketSeq: 2,
        dailyTicketSeq: 5,
        contractCode: 'K001',
        mixNo: 'H001',
      });
      const result = await actions.register(
        form(newEntries({ ticketSeq: '1', dailyTicketSeq: '1' })),
      );
      expect(result).toEqual({ ok: true, value: { planKey, ticketSeq: 3, dailyTicketSeq: 6 } });
    });

    it('当日伝票累計台数は出荷日全体の最大 + 1(別の予定の伝票も数える)(4.8)', async () => {
      seedPlan(temp.db, { ...planKey, shipNo: 2, contractCode: 'K002', mixNo: 'H002' });
      seedTicket(temp.db, { ...planKey, shipNo: 2, ticketSeq: 1, dailyTicketSeq: 4 });
      const result = await actions.register(form(newEntries()));
      expect(result).toEqual({ ok: true, value: { planKey, ticketSeq: 1, dailyTicketSeq: 5 } });
    });

    it('予定が消えていれば ticketPlanMissing の not_found で拒否し、何も保存しない(4.10)', async () => {
      temp.db.prepare('DELETE FROM shipment_plans').run();
      const result = await actions.register(form(newEntries()));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'not_found', message: shukkaMessages.ticketPlanMissing },
      });
      expect(listTickets(temp.db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('入力が不正なら項目別の検証エラーで保存しない(4.6, 4.7)', async () => {
      const result = await actions.register(form(newEntries({ vehicleNo: '', planKey: '' })));
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('validation');
      expect(listTickets(temp.db)).toHaveLength(0);
    });

    it('更新は車番・製造量・発時刻だけを変え、番号・契約・配合は変えない(5.1, 5.2)', async () => {
      await actions.register(form(newEntries()));
      revalidateSpy.mockClear();
      const key = { ...planKey, ticketSeq: 1 };
      const result = await actions.register(
        form({
          mode: 'update',
          ticketKey: ticketKeyToString(key),
          vehicleNo: '9999',
          producedQuantity: '4.50',
          departureTime: '10:15',
          planKey: planKeyToString({ ...planKey, shipNo: 2 }),
        }),
      );
      expect(result).toEqual({
        ok: true,
        value: { planKey, ticketSeq: 1, dailyTicketSeq: 1 },
      });
      expect(listTickets(temp.db)).toEqual([
        {
          ticket_seq: 1,
          daily_ticket_seq: 1,
          contract_code: 'K001',
          mix_no: 'H001',
          vehicle_no: '9999',
          produced_quantity: '4.50',
          departure_time: '10:15',
        },
      ]);
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('更新対象がなければ not_found(ほかの利用者が削除した可能性)で再取得しない(5.2)', async () => {
      const result = await actions.register(
        form({
          mode: 'update',
          ticketKey: ticketKeyToString({ ...planKey, ticketSeq: 7 }),
          vehicleNo: '9999',
          producedQuantity: '4.50',
          departureTime: '10:15',
        }),
      );
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('not_found');
      expect(result.error).toMatchObject({ message: expect.stringContaining('ほかの利用者') });
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    const keyForm = (ticketSeq: number): FormData =>
      form({ ticketKey: ticketKeyToString({ ...planKey, ticketSeq }) });

    it('バッチがなければ削除し、再取得を要求する(5.6)', async () => {
      seedTicket(temp.db, { ...planKey, ticketSeq: 1, contractCode: 'K001', mixNo: 'H001' });
      const result = await actions.remove(keyForm(1));
      expect(result).toEqual({ ok: true, value: null });
      expect(listTickets(temp.db)).toHaveLength(0);
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('バッチがあれば件数(バッチ数の種類)付きの reference で拒否し、伝票を残す(5.4, 5.5)', async () => {
      const ticket = seedTicket(temp.db, {
        ...planKey,
        ticketSeq: 1,
        contractCode: 'K001',
        mixNo: 'H001',
      });
      seedBatchRow(temp.db, { ...ticket, batchNo: 1, binNo: 1, dailyBatchSeq: 1 });
      seedBatchRow(temp.db, { ...ticket, batchNo: 2, binNo: 1, dailyBatchSeq: 2 });
      const result = await actions.remove(keyForm(1));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: shukkaMessages.ticketDeleteBlocked(2) },
      });
      expect(listTickets(temp.db)).toHaveLength(1);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('削除しても残りの伝票No は振り直さず、最大番号を消すとその番号を再利用する(5.7, 5.8)', async () => {
      await actions.register(form(newEntries()));
      await actions.register(form(newEntries()));
      await actions.register(form(newEntries()));
      await actions.remove(keyForm(2));
      expect(listTickets(temp.db).map((t) => t.ticket_seq)).toEqual([1, 3]);
      await actions.remove(keyForm(3));
      const result = await actions.register(form(newEntries()));
      expect(result).toEqual({ ok: true, value: { planKey, ticketSeq: 2, dailyTicketSeq: 2 } });
    });

    it('存在しない伝票の削除は not_found で再取得しない', async () => {
      const result = await actions.remove(keyForm(9));
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('not_found');
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('ticketKey の形式が不正なら検証エラーで何もしない', async () => {
      const result = await actions.remove(form({ ticketKey: 'abc' }));
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('validation');
    });

    it('既定の ticketActions は register と remove を公開する', () => {
      expect(typeof ticketActions.register).toBe('function');
      expect(typeof ticketActions.remove).toBe('function');
    });
  });

  describe('2 つの接続', () => {
    let pair: TempDbPair;
    beforeEach(() => {
      pair = openTempDbPair({ busyTimeoutMs: 20 });
      seedMasters(pair.a);
      seedPlanOne(pair.a);
    });
    afterEach(() => pair.cleanup());

    it('続けて登録すると伝票No・当日伝票累計台数が重複しない(4.12)', async () => {
      const first = await actionsFor(pair.a).register(form(newEntries()));
      const second = await actionsFor(pair.b).register(form(newEntries()));
      expect(first).toEqual({ ok: true, value: { planKey, ticketSeq: 1, dailyTicketSeq: 1 } });
      expect(second).toEqual({ ok: true, value: { planKey, ticketSeq: 2, dailyTicketSeq: 2 } });
      expect(listTickets(pair.a)).toHaveLength(2);
    });

    it('確認の後に別の接続がバッチを登録していても、保存の中の再確認で拒否する(5.5)', async () => {
      const ticket = seedTicket(pair.a, {
        ...planKey,
        ticketSeq: 1,
        contractCode: 'K001',
        mixNo: 'H001',
      });
      // 利用者が削除を確認した後に、別の接続がバッチを登録した状態
      seedBatchRow(pair.a, { ...ticket, batchNo: 1, binNo: 1 });
      const result = await actionsFor(pair.b).remove(
        form({ ticketKey: ticketKeyToString(ticket) }),
      );
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: shukkaMessages.ticketDeleteBlocked(1) },
      });
      expect(listTickets(pair.a)).toHaveLength(1);
    });

    it('他の接続が書き込み中なら busy になり、何も保存されない', async () => {
      pair.a.exec('BEGIN IMMEDIATE');
      try {
        const result = await actionsFor(pair.b).register(form(newEntries()));
        if (result.ok) throw new Error('失敗期待');
        expect(result.error.kind).toBe('busy');
      } finally {
        pair.a.exec('ROLLBACK');
      }
      expect(listTickets(pair.a)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });
  });
});
