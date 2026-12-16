import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { batchKeyToString, ticketKeyToString } from '@/domain/shukka/keys';
import { shukkaMessages } from '@/domain/shukka/messages';
import type { ActionDeps } from '@/server/actions/define-action';
import type { Db } from '@/server/db/connection';
import { nextBatchNumbers } from '@/server/db/batches-repo';
import { batchActions, createBatchActions } from '@/server/shukka/batch-actions';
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

const REVALIDATE_PATH = '/shukka/batches';
const DATE = '2026-12-16';
const plan = { shipDate: DATE, shipNo: 1, branchNo: 1 };
const ticket = { ...plan, ticketSeq: 1 };
const ticketText = ticketKeyToString(ticket);

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

interface RowInput {
  binNo: number;
  setValue: string;
  measuredValue: string;
  surfaceWaterRate: string;
}

const row = (binNo: number, setValue = '100', measuredValue = '101'): RowInput => ({
  binNo,
  setValue,
  measuredValue,
  surfaceWaterRate: '',
});
const blank = (binNo: number): RowInput => row(binNo, '', '');

const newEntries = (
  rows: unknown = [row(1), row(2)],
  overrides: Record<string, string> = {},
): Record<string, string> => ({
  mode: 'new',
  ticketKey: ticketText,
  dailyBatchSeq: '1',
  batchNo: '1',
  weighTime: '09:30',
  batchVolume: '1.50',
  rows: typeof rows === 'string' ? rows : JSON.stringify(rows),
  ...overrides,
});

const updateEntries = (
  batchNo: number,
  rows: unknown,
  overrides: Record<string, string> = {},
): Record<string, string> => ({
  mode: 'update',
  batchKey: batchKeyToString({ ...ticket, batchNo }),
  dailyBatchSeq: '1',
  batchNo: String(batchNo),
  weighTime: '09:30',
  batchVolume: '1.50',
  rows: JSON.stringify(rows),
  ...overrides,
});

interface BatchDbRow {
  batch_no: number;
  bin_no: number;
  daily_batch_seq: number | null;
  weigh_time: string | null;
  batch_volume: string | null;
  set_value: string | null;
  measured_value: string | null;
}

const listRows = (db: Db): BatchDbRow[] =>
  db
    .prepare(
      'SELECT batch_no, bin_no, daily_batch_seq, weigh_time, batch_volume, set_value, measured_value ' +
        'FROM batch_records ORDER BY batch_no, bin_no',
    )
    .all() as BatchDbRow[];

const seedMasters = (db: Db): void => {
  seedContract(db, { contractCode: 'K001' });
  seedMix(db, { mixNo: 'H001' });
  seedBin(db, { binNo: 1 });
  seedBin(db, { binNo: 2 });
  seedPlan(db, { ...plan, contractCode: 'K001', mixNo: 'H001' });
  seedTicket(db, { ...ticket, contractCode: 'K001', mixNo: 'H001' });
};

describe('バッチの登録・更新の処理', () => {
  let revalidateSpy: Mock<NonNullable<ActionDeps['revalidate']>>;
  const actionsFor = (db: Db) =>
    createBatchActions({ getDb: () => db, logUnexpected: vi.fn(), revalidate: revalidateSpy });

  beforeEach(() => {
    revalidateSpy = vi.fn<NonNullable<ActionDeps['revalidate']>>();
  });

  describe('単一接続', () => {
    let temp: TempDb;
    let actions: ReturnType<typeof createBatchActions>;

    beforeEach(() => {
      temp = openTempDb();
      seedMasters(temp.db);
      actions = actionsFor(temp.db);
    });
    afterEach(() => temp.cleanup());

    it('新規登録は全ビンの行に同じヘッダを入れ、伝票とバッチ数を返して再取得を要求する(7.3, 7.10)', async () => {
      const result = await actions.register(form(newEntries()));
      expect(result).toEqual({ ok: true, value: { ticketKey: ticket, batchNo: 1 } });
      expect(listRows(temp.db)).toEqual([
        {
          batch_no: 1,
          bin_no: 1,
          daily_batch_seq: 1,
          weigh_time: '09:30',
          batch_volume: '1.50',
          set_value: '100',
          measured_value: '101',
        },
        {
          batch_no: 1,
          bin_no: 2,
          daily_batch_seq: 1,
          weigh_time: '09:30',
          batch_volume: '1.50',
          set_value: '100',
          measured_value: '101',
        },
      ]);
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('同じ伝票のバッチ数の重複は、次の番号入りの conflict で拒否する(7.4)', async () => {
      await actions.register(form(newEntries()));
      revalidateSpy.mockClear();
      const result = await actions.register(
        form(newEntries([row(1)], { dailyBatchSeq: '2', batchNo: '1' })),
      );
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: shukkaMessages.batchNoDuplicate(1, 2) },
      });
      expect(listRows(temp.db)).toHaveLength(2);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('当日累計バッチ数の重複は、使っているバッチ入りの conflict で拒否する(7.5)', async () => {
      await actions.register(form(newEntries()));
      const result = await actions.register(form(newEntries([row(1)], { batchNo: '2' })));
      expect(result).toEqual({
        ok: false,
        error: {
          kind: 'conflict',
          message: shukkaMessages.dailyBatchSeqDuplicate(1, { ...ticket, batchNo: 1 }),
        },
      });
      expect(listRows(temp.db).filter((r) => r.batch_no === 2)).toHaveLength(0);
    });

    it('更新で当日累計バッチ数を変えていなければ重複確認をしない(7.6)', async () => {
      await actions.register(form(newEntries()));
      // 同じ値を別のバッチも持っている不整合なデータでも、変えなければ更新できる
      seedBatchRow(temp.db, { ...ticket, batchNo: 2, binNo: 1, dailyBatchSeq: 1 });
      const result = await actions.register(form(updateEntries(1, [row(1, '200', '201')])));
      expect(result.ok).toBe(true);
      expect(listRows(temp.db).find((r) => r.batch_no === 1 && r.bin_no === 1)).toMatchObject({
        set_value: '200',
      });
    });

    it('更新で当日累計バッチ数を変えると、自分以外との重複を確認する(7.6)', async () => {
      await actions.register(form(newEntries()));
      await actions.register(form(newEntries([row(1)], { batchNo: '2', dailyBatchSeq: '2' })));
      const clash = await actions.register(
        form(updateEntries(2, [row(1)], { dailyBatchSeq: '1' })),
      );
      expect(clash).toEqual({
        ok: false,
        error: {
          kind: 'conflict',
          message: shukkaMessages.dailyBatchSeqDuplicate(1, { ...ticket, batchNo: 1 }),
        },
      });
      const free = await actions.register(form(updateEntries(2, [row(1)], { dailyBatchSeq: '3' })));
      expect(free.ok).toBe(true);
    });

    it('伝票が消えていれば batchTicketMissing の not_found で拒否する(7.8)', async () => {
      temp.db.prepare('DELETE FROM shipment_tickets').run();
      const result = await actions.register(form(newEntries()));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'not_found', message: shukkaMessages.batchTicketMissing },
      });
      expect(listRows(temp.db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('更新対象のバッチが削除済みなら not_found で、何も保存しない(7.9)', async () => {
      const result = await actions.register(form(updateEntries(5, [row(1)])));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'not_found', message: shukkaMessages.batchNotFound },
      });
      expect(listRows(temp.db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('更新ではバッチ数を batchKey からだけ取り、入力の batchNo は無視する', async () => {
      await actions.register(form(newEntries()));
      await actions.register(form(newEntries([row(1)], { batchNo: '2', dailyBatchSeq: '2' })));
      const result = await actions.register(
        form(updateEntries(2, [row(1, '300', '301')], { batchNo: '1', dailyBatchSeq: '2' })),
      );
      expect(result).toEqual({ ok: true, value: { ticketKey: ticket, batchNo: 2 } });
      const rows = listRows(temp.db);
      expect(rows.find((r) => r.batch_no === 2)).toMatchObject({ set_value: '300' });
      expect(rows.find((r) => r.batch_no === 1 && r.bin_no === 1)).toMatchObject({
        set_value: '100',
      });
    });

    it('明細の誤りは項目別(<ビン番号>.<項目>)の validation で返し、保存しない(8.9, 8.10)', async () => {
      const result = await actions.register(form(newEntries([row(1, '100', ''), row(2)])));
      if (result.ok) throw new Error('失敗期待');
      expect(result.error).toEqual({
        kind: 'validation',
        fieldErrors: { '1.measuredValue': shukkaMessages.weighRequired },
      });
      expect(listRows(temp.db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('全ビン空欄は rows の allBinsBlank で拒否する(8.8)', async () => {
      const result = await actions.register(form(newEntries([blank(1), blank(2)])));
      expect(result).toEqual({
        ok: false,
        error: { kind: 'validation', fieldErrors: { rows: shukkaMessages.allBinsBlank } },
      });
    });

    it('rows が JSON でない・形が違うときは rows の項目エラーにする', async () => {
      for (const rows of ['not json', '{"a":1}', '[{"binNo":"x"}]']) {
        const result = await actions.register(form(newEntries(rows)));
        if (result.ok) throw new Error('失敗期待');
        expect(result.error.kind).toBe('validation');
        expect(result.error).toMatchObject({ fieldErrors: { rows: expect.any(String) } });
      }
      expect(listRows(temp.db)).toHaveLength(0);
    });

    it('ヘッダの入力が不正なら項目別の validation で保存しない(7.3)', async () => {
      const result = await actions.register(
        form(newEntries(undefined, { dailyBatchSeq: '', ticketKey: '' })),
      );
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).toBe('validation');
      expect(listRows(temp.db)).toHaveLength(0);
    });

    it('置き換えで入力が空になったビンの行は消え、ヘッダは全行で同じになる(8.12)', async () => {
      await actions.register(form(newEntries()));
      const result = await actions.register(
        form(updateEntries(1, [row(1, '110', '111'), blank(2)], { weighTime: '10:00' })),
      );
      expect(result.ok).toBe(true);
      expect(listRows(temp.db)).toEqual([
        {
          batch_no: 1,
          bin_no: 1,
          daily_batch_seq: 1,
          weigh_time: '10:00',
          batch_volume: '1.50',
          set_value: '110',
          measured_value: '111',
        },
      ]);
    });

    it('保存済みの値を変えない行は、ビンの桁を超えていても通る(8.13)', async () => {
      seedBatchRow(temp.db, {
        ...ticket,
        batchNo: 1,
        binNo: 1,
        dailyBatchSeq: 1,
        setValue: '100.5',
        measuredValue: '100.5',
      });
      const result = await actions.register(form(updateEntries(1, [row(1, '100.5', '100.5')])));
      expect(result.ok).toBe(true);
    });

    it('途中で失敗したら保存前のままで、再取得もしない', async () => {
      await actions.register(form(newEntries()));
      revalidateSpy.mockClear();
      temp.db.exec(
        'CREATE TRIGGER fail_bin2 BEFORE INSERT ON batch_records WHEN NEW.bin_no = 2 ' +
          "BEGIN SELECT RAISE(ABORT, 'boom'); END",
      );
      const before = listRows(temp.db);
      const result = await actions.register(
        form(updateEntries(1, [row(1, '999', '999'), row(2, '999', '999')])),
      );
      if (result.ok) throw new Error('失敗期待');
      expect(result.error.kind).not.toBe('validation');
      expect(listRows(temp.db)).toEqual(before);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('既定の batchActions は register と remove を公開する', () => {
      expect(typeof batchActions.register).toBe('function');
      expect(typeof batchActions.remove).toBe('function');
    });

    describe('削除', () => {
      const removeForm = (batchNo: number): FormData =>
        form({ batchKey: batchKeyToString({ ...ticket, batchNo }) });

      it('伝票とバッチ数が一致する全ビンの行を消し、ほかのバッチは触らず再取得を要求する(9.2)', async () => {
        await actions.register(form(newEntries()));
        await actions.register(form(newEntries([row(1)], { batchNo: '2', dailyBatchSeq: '2' })));
        revalidateSpy.mockClear();
        const result = await actions.remove(removeForm(1));
        expect(result).toEqual({ ok: true, value: null });
        const rows = listRows(temp.db);
        expect(rows.filter((r) => r.batch_no === 1)).toHaveLength(0);
        expect(rows.filter((r) => r.batch_no === 2)).toHaveLength(1);
        expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
      });

      it('削除済みを再度削除すると not_found で、再取得しない(9.3)', async () => {
        await actions.register(form(newEntries()));
        await actions.remove(removeForm(1));
        revalidateSpy.mockClear();
        const result = await actions.remove(removeForm(1));
        if (result.ok) throw new Error('失敗期待');
        expect(result.error.kind).toBe('not_found');
        expect(revalidateSpy).not.toHaveBeenCalled();
      });

      it('最大番号を削除すると、次のバッチ数は同じ番号になり登録できる(9.4, 9.5)', async () => {
        await actions.register(form(newEntries()));
        await actions.register(form(newEntries([row(1)], { batchNo: '2', dailyBatchSeq: '2' })));
        await actions.remove(removeForm(2));
        expect(nextBatchNumbers(temp.db, DATE).byTicket.get(ticketText)).toBe(2);
        const again = await actions.register(
          form(newEntries([row(1)], { batchNo: '2', dailyBatchSeq: '2' })),
        );
        expect(again.ok).toBe(true);
      });

      it('途中のバッチを削除しても残りの番号は振り直さない(9.5)', async () => {
        await actions.register(form(newEntries()));
        await actions.register(form(newEntries([row(1)], { batchNo: '2', dailyBatchSeq: '2' })));
        await actions.remove(removeForm(1));
        expect([...new Set(listRows(temp.db).map((r) => r.batch_no))]).toEqual([2]);
      });

      it('キー文字列が不正なら validation で、何も消さない', async () => {
        await actions.register(form(newEntries()));
        revalidateSpy.mockClear();
        for (const batchKey of ['', 'abc', '2026-12-16|1|1|1']) {
          const result = await actions.remove(form({ batchKey }));
          if (result.ok) throw new Error('失敗期待');
          expect(result.error.kind).toBe('validation');
        }
        expect(listRows(temp.db)).toHaveLength(2);
        expect(revalidateSpy).not.toHaveBeenCalled();
      });
    });
  });

  describe('2 つの接続', () => {
    let pair: TempDbPair;
    beforeEach(() => {
      pair = openTempDbPair({ busyTimeoutMs: 20 });
      seedMasters(pair.a);
    });
    afterEach(() => pair.cleanup());

    it('続けて同じバッチ数を登録すると、後の側が conflict になり 1 つのバッチだけ保存される(7.4)', async () => {
      // 後の側の画面は、先の登録の前に目安 1 を表示した状態
      const first = await actionsFor(pair.a).register(form(newEntries()));
      const second = await actionsFor(pair.b).register(
        form(newEntries([row(1, '777', '777')], { dailyBatchSeq: '2' })),
      );
      expect(first.ok).toBe(true);
      expect(second).toEqual({
        ok: false,
        error: { kind: 'conflict', message: shukkaMessages.batchNoDuplicate(1, 2) },
      });
      const rows = listRows(pair.a);
      expect(rows).toHaveLength(2);
      expect(rows.every((r) => r.set_value === '100')).toBe(true);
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
      expect(listRows(pair.a)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });
  });
});
