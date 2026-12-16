import { afterEach, describe, expect, it } from 'vitest';
import {
  openTempDb,
  openTempDbPair,
  seedBatchRow,
  seedBin,
  seedContract,
  seedMix,
  seedMixBinAmount,
  seedPlan,
  seedPlanInstructedAmount,
  seedShipmentChain,
  seedTicket,
  type TempDb,
  type TempDbPair,
} from './shukka-fixtures';

const count = (temp: { readonly db: TempDb['db'] }, table: string): number =>
  (temp.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('出荷系の共通の下ごしらえ: 外部キー付きのデータ', () => {
  let temp: TempDb | undefined;
  afterEach(() => {
    temp?.cleanup();
    temp = undefined;
  });

  it('マイグレーション適用済みで、外部キーが有効な一時 DB が開く', () => {
    temp = openTempDb();
    expect(temp.db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(count(temp, 'shipment_plans')).toBe(0);
  });

  it('存在しない予定の伝票は外部キーで拒否される', () => {
    temp = openTempDb();
    expect(() => seedTicket(temp!.db, { shipDate: '2026-12-16', shipNo: 9, branchNo: 1 })).toThrow(
      /FOREIGN KEY/,
    );
  });

  it('存在しない契約・ビン・伝票を参照する行も拒否される', () => {
    temp = openTempDb();
    const { db } = temp;
    expect(() => seedPlan(db, { contractCode: 'NONE' })).toThrow(/FOREIGN KEY/);
    const chain = seedShipmentChain(db);
    expect(() => seedBatchRow(db, { ...chain.ticket, batchNo: 2, binNo: 99 })).toThrow(
      /FOREIGN KEY/,
    );
    expect(() => seedBatchRow(db, { ...chain.ticket, ticketSeq: 7, batchNo: 2, binNo: 1 })).toThrow(
      /FOREIGN KEY/,
    );
  });

  it('予定 → 伝票 → バッチの連鎖が、外部キーを満たして入る', () => {
    temp = openTempDb();
    const { db } = temp;
    const chain = seedShipmentChain(db, { shipNo: 2, binNos: [1, 2, 3] });

    expect(chain.ticket).toEqual({ shipDate: '2026-12-16', shipNo: 2, branchNo: 1, ticketSeq: 1 });
    expect(count(temp, 'contracts')).toBe(1);
    expect(count(temp, 'mixes')).toBe(1);
    expect(count(temp, 'bins')).toBe(3);
    expect(count(temp, 'shipment_plans')).toBe(1);
    expect(count(temp, 'shipment_tickets')).toBe(1);
    expect(count(temp, 'batch_records')).toBe(3);
    expect(db.pragma('foreign_key_check')).toEqual([]);
  });

  it('既にあるマスタは作り直さず、連鎖を重ねて入れられる', () => {
    temp = openTempDb();
    seedShipmentChain(temp.db, { shipNo: 1 });
    seedShipmentChain(temp.db, { shipNo: 2, contractCode: 'K002' });
    expect(count(temp, 'contracts')).toBe(2);
    expect(count(temp, 'bins')).toBe(2);
    expect(count(temp, 'batch_records')).toBe(4);
  });

  it('個別の seed 関数は既定値を上書きでき、バッチのある伝票は削除できない', () => {
    temp = openTempDb();
    const { db } = temp;
    seedContract(db, { contractCode: 'K9', siteName: null });
    seedMix(db, { mixNo: 'H9', nominalName: null });
    seedBin(db, { binNo: 5, materialKind: 3, isActive: false, binSymbol: null });
    seedMixBinAmount(db, { mixNo: 'H9', binNo: 5 });
    const plan = seedPlan(db, { contractCode: 'K9', mixNo: 'H9', startTime: null });
    seedPlanInstructedAmount(db, { ...plan, binNo: 5 });
    const ticket = seedTicket(db, { ...plan, ticketSeq: 3, dailyTicketSeq: null });
    seedBatchRow(db, { ...ticket, binNo: 5, weighTime: null, dailyBatchSeq: null });

    expect(db.prepare('SELECT site_name FROM contracts').get()).toEqual({ site_name: null });
    expect(db.prepare('SELECT is_active, material_kind FROM bins').get()).toEqual({
      is_active: 0,
      material_kind: 3,
    });
    expect(db.prepare('SELECT daily_ticket_seq FROM shipment_tickets').get()).toEqual({
      daily_ticket_seq: null,
    });
    expect(() => db.prepare('DELETE FROM shipment_tickets').run()).toThrow(/FOREIGN KEY/);
  });

  it('cleanup は何度呼んでも安全で、接続を閉じる', () => {
    const t = openTempDb();
    t.cleanup();
    expect(t.db.open).toBe(false);
    expect(() => {
      t.cleanup();
    }).not.toThrow();
  });
});

describe('出荷系の共通の下ごしらえ: 2 つの接続', () => {
  let pair: TempDbPair | undefined;
  afterEach(() => {
    pair?.cleanup();
    pair = undefined;
  });

  it('A が BEGIN IMMEDIATE を保持中、B の BEGIN IMMEDIATE は待ち時間の後に SQLITE_BUSY になる', () => {
    pair = openTempDbPair({ busyTimeoutMs: 30 });
    const { a, b } = pair;

    a.exec('BEGIN IMMEDIATE');
    const started = Date.now();
    let code: string | undefined;
    try {
      b.exec('BEGIN IMMEDIATE');
    } catch (error) {
      code = (error as { code?: string }).code;
    }
    const waited = Date.now() - started;
    expect(code).toBe('SQLITE_BUSY');
    expect(waited).toBeGreaterThanOrEqual(20);

    a.exec('COMMIT');
    expect(() => {
      b.exec('BEGIN IMMEDIATE');
    }).not.toThrow();
    b.exec('ROLLBACK');
  });

  it('待ち時間 0 を選ぶと待たずに失敗し、同じ DB ファイルを見ている', () => {
    pair = openTempDbPair({ busyTimeoutMs: 0 });
    const { a, b } = pair;
    seedShipmentChain(a);
    expect(b.prepare('SELECT COUNT(*) AS n FROM shipment_tickets').get()).toEqual({ n: 1 });

    a.exec('BEGIN IMMEDIATE');
    expect(() => {
      b.exec('BEGIN IMMEDIATE');
    }).toThrow(/database is locked/);
    a.exec('ROLLBACK');
  });
});
