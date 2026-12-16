import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mapDbError } from '@/server/db/error-map';
import {
  countTicketsOfPlan,
  deletePlan,
  findPlanByTriple,
  insertPlan,
  listDayPlanNumbers,
  listPlanDates,
  listPlansOfDate,
  updatePlan,
} from '@/server/db/plans-repo';
import {
  openTempDb,
  seedBin,
  seedContract,
  seedMix,
  seedPlan,
  seedPlanInstructedAmount,
  seedTicket,
  type TempDb,
} from '../../../tests/shukka-fixtures';

const DATE = '2026-12-16';

let temp: TempDb;
beforeEach(() => {
  temp = openTempDb();
});
afterEach(() => {
  temp.cleanup();
});

/** 契約・配合のマスタを用意する。 */
const seedMasters = (): void => {
  seedContract(temp.db, { contractCode: 'K001', siteName: '現場A' });
  seedContract(temp.db, { contractCode: 'K002', siteName: '現場B' });
  seedMix(temp.db, { mixNo: 'H001', nominalName: '配合A' });
  seedMix(temp.db, { mixNo: 'H002', nominalName: '配合B' });
};

const catchError = (action: () => void): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('listPlanDates', () => {
  it('予定のある出荷日を重複なく新しい順に返す', () => {
    seedMasters();
    seedPlan(temp.db, { shipDate: '2026-12-01', contractCode: 'K001', mixNo: 'H001' });
    seedPlan(temp.db, { shipDate: '2026-12-16', contractCode: 'K001', mixNo: 'H001' });
    seedPlan(temp.db, {
      shipDate: '2026-12-16',
      shipNo: 2,
      contractCode: 'K002',
      mixNo: 'H001',
    });
    seedPlan(temp.db, { shipDate: '2026-12-10', contractCode: 'K001', mixNo: 'H001' });

    expect(listPlanDates(temp.db)).toEqual(['2026-12-16', '2026-12-10', '2026-12-01']);
  });

  it('予定が無ければ空配列を返す', () => {
    expect(listPlanDates(temp.db)).toEqual([]);
  });
});

describe('listPlansOfDate', () => {
  it('出荷No・枝番の順に、現場名・呼び方を付けて返す', () => {
    seedMasters();
    seedPlan(temp.db, { shipNo: 2, branchNo: 1, contractCode: 'K002', mixNo: 'H001' });
    seedPlan(temp.db, { shipNo: 1, branchNo: 2, contractCode: 'K001', mixNo: 'H002' });
    seedPlan(temp.db, {
      shipNo: 1,
      branchNo: 1,
      contractCode: 'K001',
      mixNo: 'H001',
      plannedQuantity: '3.30',
      startTime: '08:30',
      remarks: '備考1',
    });
    seedPlan(temp.db, { shipDate: '2026-12-17', contractCode: 'K001', mixNo: 'H001' });

    const rows = listPlansOfDate(temp.db, DATE);

    expect(rows.map((r) => [r.shipNo, r.branchNo])).toEqual([
      [1, 1],
      [1, 2],
      [2, 1],
    ]);
    expect(rows[0]).toEqual({
      shipDate: DATE,
      shipNo: 1,
      branchNo: 1,
      contractCode: 'K001',
      mixNo: 'H001',
      plannedQuantity: '3.30',
      startTime: '08:30',
      remarks: '備考1',
      siteName: '現場A',
      callName: '配合A',
    });
    expect(rows[1]?.callName).toBe('配合B');
    expect(rows[2]?.siteName).toBe('現場B');
  });

  it('契約・配合がマスタに見つからなくても行を落とさず、現場名・呼び方を null にする', () => {
    seedMasters();
    seedPlan(temp.db, { shipNo: 1, contractCode: null, mixNo: null });
    seedPlan(temp.db, {
      shipNo: 2,
      contractCode: 'K001',
      mixNo: null,
      plannedQuantity: null,
      startTime: null,
    });

    const rows = listPlansOfDate(temp.db, DATE);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ contractCode: '', mixNo: '', siteName: null, callName: null });
    expect(rows[1]).toMatchObject({
      contractCode: 'K001',
      siteName: '現場A',
      callName: null,
      plannedQuantity: '',
      startTime: '',
    });
  });

  it('マスタの名称が NULL の予定は null のまま返す', () => {
    seedContract(temp.db, { contractCode: 'K009', siteName: null });
    seedMix(temp.db, { mixNo: 'H009', nominalName: null });
    seedPlan(temp.db, { contractCode: 'K009', mixNo: 'H009' });

    expect(listPlansOfDate(temp.db, DATE)[0]).toMatchObject({ siteName: null, callName: null });
  });

  it('予定が無い日は空配列を返す', () => {
    expect(listPlansOfDate(temp.db, DATE)).toEqual([]);
  });
});

describe('listDayPlanNumbers', () => {
  it('その日の予定の契約・出荷No・枝番を返す', () => {
    seedMasters();
    seedPlan(temp.db, { shipNo: 1, branchNo: 1, contractCode: 'K001', mixNo: 'H001' });
    seedPlan(temp.db, { shipNo: 1, branchNo: 2, contractCode: 'K001', mixNo: 'H002' });
    seedPlan(temp.db, { shipNo: 2, branchNo: 1, contractCode: null, mixNo: null });
    seedPlan(temp.db, { shipDate: '2026-12-17', contractCode: 'K002', mixNo: 'H001' });

    expect(listDayPlanNumbers(temp.db, DATE)).toEqual([
      { contractCode: 'K001', shipNo: 1, branchNo: 1 },
      { contractCode: 'K001', shipNo: 1, branchNo: 2 },
      { contractCode: '', shipNo: 2, branchNo: 1 },
    ]);
  });

  it('予定が無い日は空配列を返す', () => {
    expect(listDayPlanNumbers(temp.db, DATE)).toEqual([]);
  });
});

describe('findPlanByTriple', () => {
  it('同日・同契約・同配合の予定のキーを返す', () => {
    seedMasters();
    seedPlan(temp.db, { shipNo: 3, branchNo: 2, contractCode: 'K001', mixNo: 'H001' });

    expect(findPlanByTriple(temp.db, DATE, 'K001', 'H001')).toEqual({
      shipDate: DATE,
      shipNo: 3,
      branchNo: 2,
    });
  });

  it('日・契約・配合のどれかが違えば undefined を返す', () => {
    seedMasters();
    seedPlan(temp.db, { contractCode: 'K001', mixNo: 'H001' });

    expect(findPlanByTriple(temp.db, '2026-12-17', 'K001', 'H001')).toBeUndefined();
    expect(findPlanByTriple(temp.db, DATE, 'K002', 'H001')).toBeUndefined();
    expect(findPlanByTriple(temp.db, DATE, 'K001', 'H002')).toBeUndefined();
  });
});

describe('insertPlan', () => {
  it('予定を追加し、一覧から読める', () => {
    seedMasters();

    insertPlan(
      temp.db,
      { shipDate: DATE, shipNo: 1, branchNo: 1 },
      {
        contractCode: 'K001',
        mixNo: 'H001',
        plannedQuantity: '3.30',
        startTime: '08:00',
        remarks: null,
      },
    );

    expect(listPlansOfDate(temp.db, DATE)).toEqual([
      {
        shipDate: DATE,
        shipNo: 1,
        branchNo: 1,
        contractCode: 'K001',
        mixNo: 'H001',
        plannedQuantity: '3.30',
        startTime: '08:00',
        remarks: null,
        siteName: '現場A',
        callName: '配合A',
      },
    ]);
  });

  it('同日・同契約・同配合は一意制約で拒否する', () => {
    seedMasters();
    const fields = {
      contractCode: 'K001',
      mixNo: 'H001',
      plannedQuantity: '1.00',
      startTime: '08:00',
      remarks: null,
    };
    insertPlan(temp.db, { shipDate: DATE, shipNo: 1, branchNo: 1 }, fields);

    const error = catchError(() =>
      insertPlan(temp.db, { shipDate: DATE, shipNo: 2, branchNo: 1 }, fields),
    );

    expect(mapDbError(error)).toMatchObject({ kind: 'conflict' });
  });
});

describe('updatePlan', () => {
  it('数量・開始時刻・備考だけを更新し、他の列は変えない', () => {
    seedMasters();
    const key = seedPlan(temp.db, {
      shipNo: 4,
      branchNo: 2,
      contractCode: 'K001',
      mixNo: 'H001',
      plannedQuantity: '3.00',
      startTime: '08:00',
      remarks: '旧',
    });
    seedPlan(temp.db, { shipNo: 5, contractCode: 'K002', mixNo: 'H001', remarks: '別' });

    const changes = updatePlan(temp.db, key, {
      plannedQuantity: '4.50',
      startTime: '09:15',
      remarks: null,
    });

    expect(changes).toBe(1);
    const rows = listPlansOfDate(temp.db, DATE);
    expect(rows[0]).toEqual({
      shipDate: DATE,
      shipNo: 4,
      branchNo: 2,
      contractCode: 'K001',
      mixNo: 'H001',
      plannedQuantity: '4.50',
      startTime: '09:15',
      remarks: null,
      siteName: '現場A',
      callName: '配合A',
    });
    expect(rows[1]).toMatchObject({ shipNo: 5, plannedQuantity: '3.00', remarks: '別' });
  });

  it('対象が無ければ 0 を返す', () => {
    const changes = updatePlan(
      temp.db,
      { shipDate: DATE, shipNo: 9, branchNo: 9 },
      { plannedQuantity: '1.00', startTime: '08:00', remarks: null },
    );

    expect(changes).toBe(0);
  });
});

describe('countTicketsOfPlan', () => {
  it('予定ごとの伝票の件数を数える', () => {
    seedMasters();
    const planA = seedPlan(temp.db, { shipNo: 1, contractCode: 'K001', mixNo: 'H001' });
    const planB = seedPlan(temp.db, { shipNo: 2, contractCode: 'K002', mixNo: 'H001' });
    const planC = seedPlan(temp.db, { shipNo: 3, contractCode: 'K001', mixNo: 'H002' });
    seedTicket(temp.db, { ...planA, ticketSeq: 1, dailyTicketSeq: 1 });
    seedTicket(temp.db, { ...planA, ticketSeq: 2, dailyTicketSeq: 2 });
    seedTicket(temp.db, { ...planB, ticketSeq: 1, dailyTicketSeq: 3 });

    expect(countTicketsOfPlan(temp.db, planA)).toBe(2);
    expect(countTicketsOfPlan(temp.db, planB)).toBe(1);
    expect(countTicketsOfPlan(temp.db, planC)).toBe(0);
  });
});

describe('deletePlan', () => {
  it('指示配合値を先に削除してから予定を削除し、他の予定は残す', () => {
    seedMasters();
    seedBin(temp.db, { binNo: 1 });
    const target = seedPlan(temp.db, { shipNo: 1, contractCode: 'K001', mixNo: 'H001' });
    const other = seedPlan(temp.db, { shipNo: 2, contractCode: 'K002', mixNo: 'H001' });
    seedPlanInstructedAmount(temp.db, { ...target, binNo: 1 });
    seedPlanInstructedAmount(temp.db, { ...other, binNo: 1 });

    const deleted = deletePlan(temp.db, target);

    expect(deleted).toBe(1);
    expect(listPlansOfDate(temp.db, DATE).map((r) => r.shipNo)).toEqual([2]);
    const amounts = temp.db
      .prepare('SELECT ship_no FROM plan_instructed_amounts ORDER BY ship_no')
      .all() as { ship_no: number }[];
    expect(amounts.map((r) => r.ship_no)).toEqual([2]);
  });

  it('対象が無ければ 0 を返す', () => {
    expect(deletePlan(temp.db, { shipDate: DATE, shipNo: 9, branchNo: 9 })).toBe(0);
  });

  it('伝票がある予定の削除は外部キーで拒否され、予定は残る', () => {
    seedMasters();
    const plan = seedPlan(temp.db, { contractCode: 'K001', mixNo: 'H001' });
    seedTicket(temp.db, { ...plan });

    const error = catchError(() => deletePlan(temp.db, plan));

    expect(mapDbError(error)).toMatchObject({ kind: 'reference' });
    expect(listPlansOfDate(temp.db, DATE)).toHaveLength(1);
  });
});
