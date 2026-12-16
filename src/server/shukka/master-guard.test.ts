import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { masterMessages } from '@/domain/master/messages';
import { planKeyToString, ticketKeyToString } from '@/domain/shukka/keys';
import type { Db } from '@/server/db/connection';
import { createBinActions } from '@/server/master/bin-actions';
import { createContractActions } from '@/server/master/contract-actions';
import { createMixActions } from '@/server/master/mix-actions';
import { createBatchActions } from '@/server/shukka/batch-actions';
import { createPlanActions } from '@/server/shukka/plan-actions';
import { createTicketActions } from '@/server/shukka/ticket-actions';
import {
  openTempDb,
  seedBin,
  seedContract,
  seedMix,
  seedMixBinAmount,
  type TempDb,
} from '../../../tests/shukka-fixtures';

/*
 * 出荷系のデータ(予定・伝票・バッチ)がある状態での、マスタの削除の拒否と保存値の不変(統合)。
 * 出荷系のアクションで登録した行を、master-data の削除ガードが数えられることを確かめる(10.3, 10.4, 10.5)。
 */

const DATE = '2026-12-16';
const CONTRACT = 'K001';
const MIX = 'H001';
const BIN_NOS = [1, 2] as const;
const PLANNED_QUANTITY = '3.50';
const PRODUCED_QUANTITY = '4.00';
const BATCH_VOLUME = '1.50';

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

const scalar = (db: Db, sql: string, ...params: (string | number)[]): number =>
  (db.prepare(sql).get(...params) as { c: number }).c;

/** 保存済みの出荷系の 3 表を、比較しやすい形で全件読む。 */
const snapshotShukka = (db: Db): Record<string, unknown[]> => ({
  plans: db.prepare('SELECT * FROM shipment_plans ORDER BY ship_no, branch_no').all(),
  tickets: db.prepare('SELECT * FROM shipment_tickets ORDER BY ticket_seq').all(),
  batches: db.prepare('SELECT * FROM batch_records ORDER BY batch_no, bin_no').all(),
});

describe('出荷系のデータがある状態でのマスタの削除の拒否(統合)', () => {
  let temp: TempDb;
  let db: Db;
  let contracts: ReturnType<typeof createContractActions>;
  let mixes: ReturnType<typeof createMixActions>;
  let bins: ReturnType<typeof createBinActions>;
  const planKey = { shipDate: DATE, shipNo: 1, branchNo: 1 };
  const ticketKey = { ...planKey, ticketSeq: 1 };

  beforeEach(async () => {
    temp = openTempDb();
    db = temp.db;
    seedContract(db, { contractCode: CONTRACT, siteName: '現場A' });
    seedMix(db, { mixNo: MIX, nominalName: '配合A' });
    for (const binNo of BIN_NOS) {
      seedBin(db, { binNo });
      seedMixBinAmount(db, { mixNo: MIX, binNo, inputAmount: '100', unitAmount: '100' });
    }
    const deps = { getDb: () => db, logUnexpected: vi.fn(), revalidate: vi.fn() };
    contracts = createContractActions(deps);
    mixes = createMixActions(deps);
    bins = createBinActions(deps);

    // 出荷系のアクションで予定 → 伝票 → バッチを登録する(製造量・練量はあえて前段と違う値にする)
    const plan = await createPlanActions(deps).register(
      form({
        mode: 'new',
        shipDate: DATE,
        contractCode: CONTRACT,
        mixNo: MIX,
        plannedQuantity: PLANNED_QUANTITY,
        startTime: '08:30',
        remarks: '',
      }),
    );
    expect(plan).toEqual({ ok: true, value: planKey });
    const ticket = await createTicketActions(deps).register(
      form({
        mode: 'new',
        planKey: planKeyToString(planKey),
        vehicleNo: '1234',
        producedQuantity: PRODUCED_QUANTITY,
        departureTime: '09:00',
      }),
    );
    expect(ticket.ok).toBe(true);
    const rows = BIN_NOS.map((binNo) => ({
      binNo,
      setValue: '100',
      measuredValue: '101',
      surfaceWaterRate: '',
    }));
    const batch = await createBatchActions(deps).register(
      form({
        mode: 'new',
        ticketKey: ticketKeyToString(ticketKey),
        dailyBatchSeq: '1',
        batchNo: '1',
        weighTime: '09:30',
        batchVolume: BATCH_VOLUME,
        rows: JSON.stringify(rows),
      }),
    );
    expect(batch.ok).toBe(true);
  });
  afterEach(() => temp.cleanup());

  it('契約: 予定と伝票で使われている契約の削除を、伝票・予定の件数付きで reference として拒否し、契約を残す(10.3)', async () => {
    // Arrange: 出荷系のアクションが保存した契約コードを、使用件数として数えられること
    const tickets = scalar(
      db,
      'SELECT COUNT(*) AS c FROM shipment_tickets WHERE contract_code = ?',
      CONTRACT,
    );
    const plans = scalar(
      db,
      'SELECT COUNT(*) AS c FROM shipment_plans WHERE contract_code = ?',
      CONTRACT,
    );
    expect([tickets, plans]).toEqual([1, 1]);

    // Act
    const result = await contracts.remove(form({ contractCode: CONTRACT }));

    // Assert
    expect(result).toEqual({
      ok: false,
      error: { kind: 'reference', message: masterMessages.contractDeleteBlocked(1, 1) },
    });
    expect(
      scalar(db, 'SELECT COUNT(*) AS c FROM contracts WHERE contract_code = ?', CONTRACT),
    ).toBe(1);
  });

  it('配合: 予定と伝票で使われている配合の削除を、予定・伝票の件数付きで reference として拒否し、配合とビン行を残す(10.3)', async () => {
    // Arrange
    const plans = scalar(db, 'SELECT COUNT(*) AS c FROM shipment_plans WHERE mix_no = ?', MIX);
    const tickets = scalar(db, 'SELECT COUNT(*) AS c FROM shipment_tickets WHERE mix_no = ?', MIX);
    expect([plans, tickets]).toEqual([1, 1]);

    // Act
    const result = await mixes.remove(form({ mixNo: MIX }));

    // Assert
    expect(result).toEqual({
      ok: false,
      error: { kind: 'reference', message: masterMessages.mixDeleteBlocked(1, 1) },
    });
    expect(scalar(db, 'SELECT COUNT(*) AS c FROM mixes WHERE mix_no = ?', MIX)).toBe(1);
    expect(scalar(db, 'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE mix_no = ?', MIX)).toBe(
      BIN_NOS.length,
    );
  });

  it('ビン: 配合表単位量と動荷重で使われているビンの削除を、件数付きで reference として拒否し、ビンを残す(10.3)', async () => {
    // Arrange
    const [binNo] = BIN_NOS;
    const mixRows = scalar(db, 'SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE bin_no = ?', binNo);
    const batchRows = scalar(db, 'SELECT COUNT(*) AS c FROM batch_records WHERE bin_no = ?', binNo);
    expect([mixRows, batchRows]).toEqual([1, 1]);

    // Act
    const result = await bins.remove(form({ binNo: String(binNo) }));

    // Assert
    expect(result).toEqual({
      ok: false,
      error: { kind: 'reference', message: masterMessages.binDeleteBlocked(1, 1) },
    });
    expect(scalar(db, 'SELECT COUNT(*) AS c FROM bins WHERE bin_no = ?', binNo)).toBe(1);
  });

  it('マスタを後から変更しても、保存済みの予定・伝票・バッチの契約・配合・設定値・計量値は書き換わらない(10.4)', async () => {
    // Arrange
    const before = snapshotShukka(db);
    expect(before.batches).toHaveLength(BIN_NOS.length);

    // Act: 契約はアクション、配合・ビンは SQL でマスタを変える
    const updated = await contracts.register(
      form({
        mode: 'update',
        contractCode: CONTRACT,
        contractorName: '変更後の施工者',
        siteName: '変更後の現場',
        siteAddress: '',
        phone: '',
        remarks: '',
      }),
    );
    expect(updated.ok).toBe(true);
    db.prepare("UPDATE mixes SET nominal_name = '変更後の配合' WHERE mix_no = ?").run(MIX);
    db.prepare(
      "UPDATE mix_bin_amounts SET unit_amount = '999', input_amount = '999' WHERE mix_no = ?",
    ).run(MIX);
    db.prepare("UPDATE bins SET weigh_decimals = 2, material_name = '変更後の材料'").run();
    expect(scalar(db, "SELECT COUNT(*) AS c FROM contracts WHERE site_name = '変更後の現場'")).toBe(
      1,
    );

    // Assert
    expect(snapshotShukka(db)).toEqual(before);
  });

  it('製造量が予定数量と異なる伝票、練量が製造量と異なるバッチが、そのまま登録されている(10.5)', () => {
    // Assert: beforeEach で登録に成功した値が、そのまま保存されている
    const plan = db.prepare('SELECT planned_quantity AS v FROM shipment_plans').get() as {
      v: string;
    };
    const ticket = db.prepare('SELECT produced_quantity AS v FROM shipment_tickets').get() as {
      v: string;
    };
    const batch = db.prepare('SELECT DISTINCT batch_volume AS v FROM batch_records').all() as {
      v: string;
    }[];
    expect(plan.v).toBe(PLANNED_QUANTITY);
    expect(ticket.v).toBe(PRODUCED_QUANTITY);
    expect(batch).toEqual([{ v: BATCH_VOLUME }]);
    expect(PLANNED_QUANTITY).not.toBe(PRODUCED_QUANTITY);
    expect(PRODUCED_QUANTITY).not.toBe(BATCH_VOLUME);
  });
});
