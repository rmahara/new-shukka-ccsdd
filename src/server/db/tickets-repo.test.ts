import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mapDbError } from '@/server/db/error-map';
import {
  countBatchesOfTicket,
  deleteTicket,
  findPlanSource,
  findTicket,
  insertTicketFromPlan,
  latestTicketDate,
  listTicketsOfDate,
  nextDailyTicketSeq,
  nextTicketNumbers,
  nextTicketSeqOfPlan,
  updateTicket,
} from '@/server/db/tickets-repo';
import {
  openTempDb,
  seedBatchRow,
  seedBin,
  seedContract,
  seedMix,
  seedPlan,
  seedTicket,
  type TempDb,
} from '../../../tests/shukka-fixtures';

const DATE = '2026-12-16';
const FIELDS = { vehicleNo: '9999', producedQuantity: '4.50', departureTime: '10:30' };

let temp: TempDb;
beforeEach(() => {
  temp = openTempDb();
  seedContract(temp.db, { contractCode: 'K001', siteName: '現場A' });
  seedContract(temp.db, { contractCode: 'K002', siteName: '現場B' });
  seedMix(temp.db, { mixNo: 'H001', nominalName: '配合A' });
  seedMix(temp.db, { mixNo: 'H002', nominalName: '配合B' });
});
afterEach(() => {
  temp.cleanup();
});

const catchError = (action: () => void): unknown => {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
};

/** 予定 1 件を作る。同日・同契約・同配合の一意制約を避けるため、契約は出荷No、配合は枝番で変える。 */
const seedPlanA = (shipNo = 1, branchNo = 1, shipDate = DATE) =>
  seedPlan(temp.db, {
    shipDate,
    shipNo,
    branchNo,
    contractCode: shipNo === 1 ? 'K001' : 'K002',
    mixNo: branchNo === 1 ? 'H001' : 'H002',
  });

describe('listTicketsOfDate', () => {
  it('発時刻 → 出荷No → 枝番 → 伝票No の順に、現場名・呼び方を付けて返す', () => {
    seedPlanA(1, 1);
    seedPlanA(2, 1);
    seedPlanA(1, 2);
    seedTicket(temp.db, {
      ...seedKey(2, 1),
      ticketSeq: 1,
      departureTime: '08:00',
      dailyTicketSeq: 1,
      contractCode: 'K001',
      mixNo: 'H001',
    });
    seedTicket(temp.db, {
      ...seedKey(1, 2),
      ticketSeq: 1,
      departureTime: '09:00',
      dailyTicketSeq: 2,
      contractCode: 'K002',
      mixNo: 'H002',
    });
    seedTicket(temp.db, {
      ...seedKey(1, 1),
      ticketSeq: 2,
      departureTime: '09:00',
      dailyTicketSeq: 3,
      contractCode: 'K001',
      mixNo: 'H001',
    });
    seedTicket(temp.db, {
      ...seedKey(1, 1),
      ticketSeq: 1,
      departureTime: '09:00',
      dailyTicketSeq: 4,
      contractCode: 'K001',
      mixNo: 'H001',
    });

    const rows = listTicketsOfDate(temp.db, DATE);

    expect(rows.map((r) => [r.shipNo, r.branchNo, r.ticketSeq])).toEqual([
      [2, 1, 1],
      [1, 1, 1],
      [1, 1, 2],
      [1, 2, 1],
    ]);
    expect(rows[3]).toEqual({
      shipDate: DATE,
      shipNo: 1,
      branchNo: 2,
      ticketSeq: 1,
      contractCode: 'K002',
      mixNo: 'H002',
      vehicleNo: '1234',
      producedQuantity: '3.00',
      departureTime: '09:00',
      dailyTicketSeq: 2,
      siteName: '現場B',
      callName: '配合B',
    });
  });

  it('マスタに無い・NULL の列があっても行を落とさず、空文字・null にする', () => {
    seedPlan(temp.db, { contractCode: null, mixNo: null });
    seedTicket(temp.db, {
      ...seedKey(1, 1),
      contractCode: null,
      mixNo: null,
      vehicleNo: null,
      producedQuantity: null,
      departureTime: null,
      dailyTicketSeq: null,
    });

    const rows = listTicketsOfDate(temp.db, DATE);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      contractCode: '',
      mixNo: '',
      vehicleNo: '',
      producedQuantity: '',
      departureTime: '',
      dailyTicketSeq: 0,
      siteName: null,
      callName: null,
    });
  });

  it('伝票が無い日は空配列を返す', () => {
    seedPlanA();
    expect(listTicketsOfDate(temp.db, DATE)).toEqual([]);
  });
});

const seedKey = (shipNo: number, branchNo: number, shipDate = DATE) => ({
  shipDate,
  shipNo,
  branchNo,
});

describe('latestTicketDate', () => {
  it('伝票のある最新の出荷日を返す', () => {
    seedPlanA(1, 1, '2026-12-01');
    seedPlanA(1, 1, '2026-12-10');
    seedPlanA(1, 1, '2026-12-20'); // 予定だけで伝票なし
    seedTicket(temp.db, seedKey(1, 1, '2026-12-01'));
    seedTicket(temp.db, seedKey(1, 1, '2026-12-10'));

    expect(latestTicketDate(temp.db)).toBe('2026-12-10');
  });

  it('伝票が 1 件も無ければ undefined を返す', () => {
    expect(latestTicketDate(temp.db)).toBeUndefined();
  });
});

describe('次の番号', () => {
  it('予定ごとの次の伝票No と、日の次の当日伝票累計台数を返す(伝票の無い予定は 1)', () => {
    seedPlanA(1, 1);
    seedPlanA(2, 1);
    seedTicket(temp.db, { ...seedKey(1, 1), ticketSeq: 1, dailyTicketSeq: 1 });
    seedTicket(temp.db, { ...seedKey(1, 1), ticketSeq: 2, dailyTicketSeq: 5 });

    const numbers = nextTicketNumbers(temp.db, DATE);

    expect(Object.fromEntries(numbers.byPlan)).toEqual({ [`${DATE}|1|1`]: 3, [`${DATE}|2|1`]: 1 });
    expect(numbers.dailySeq).toBe(6);
  });

  it('空の日は dailySeq が 1、byPlan は空', () => {
    const numbers = nextTicketNumbers(temp.db, DATE);

    expect(numbers.byPlan.size).toBe(0);
    expect(numbers.dailySeq).toBe(1);
  });

  it('最大の伝票No・累計台数の伝票を消すと、その番号を再利用する(欠番は埋めない)', () => {
    const plan = seedPlanA();
    seedTicket(temp.db, { ...plan, ticketSeq: 1, dailyTicketSeq: 1 });
    seedTicket(temp.db, { ...plan, ticketSeq: 3, dailyTicketSeq: 7 });
    expect(nextTicketSeqOfPlan(temp.db, plan)).toBe(4);

    deleteTicket(temp.db, { ...plan, ticketSeq: 3 });

    expect(nextTicketSeqOfPlan(temp.db, plan)).toBe(2);
    expect(nextDailyTicketSeq(temp.db, DATE)).toBe(2);
  });

  it('当日伝票累計台数が NULL のデータがあっても数え、すべて NULL なら 1', () => {
    const plan = seedPlanA();
    seedTicket(temp.db, { ...plan, ticketSeq: 1, dailyTicketSeq: null });
    expect(nextDailyTicketSeq(temp.db, DATE)).toBe(1);

    seedTicket(temp.db, { ...plan, ticketSeq: 2, dailyTicketSeq: 4 });
    expect(nextDailyTicketSeq(temp.db, DATE)).toBe(5);
    expect(nextTicketNumbers(temp.db, DATE).dailySeq).toBe(5);
  });

  it('他の日の伝票は数えない', () => {
    const other = seedPlanA(1, 1, '2026-12-15');
    seedTicket(temp.db, { ...other, ticketSeq: 9, dailyTicketSeq: 9 });
    seedPlanA();

    expect(nextTicketSeqOfPlan(temp.db, seedKey(1, 1))).toBe(1);
    expect(nextDailyTicketSeq(temp.db, DATE)).toBe(1);
  });
});

describe('findPlanSource', () => {
  it('予定があれば契約・配合を返す', () => {
    const plan = seedPlan(temp.db, { contractCode: 'K002', mixNo: 'H002' });

    expect(findPlanSource(temp.db, plan)).toEqual({ contractCode: 'K002', mixNo: 'H002' });
  });

  it('予定の契約・配合が NULL なら空文字にする', () => {
    const plan = seedPlan(temp.db, { contractCode: null, mixNo: null });

    expect(findPlanSource(temp.db, plan)).toEqual({ contractCode: '', mixNo: '' });
  });

  it('予定が無ければ none を返す', () => {
    expect(findPlanSource(temp.db, seedKey(1, 1))).toBe('none');
  });
});

describe('findTicket', () => {
  it('伝票があればそのキーを返し、無ければ none を返す', () => {
    const plan = seedPlanA();
    const key = seedTicket(temp.db, { ...plan, ticketSeq: 2 });

    expect(findTicket(temp.db, key)).toEqual(key);
    expect(findTicket(temp.db, { ...key, ticketSeq: 3 })).toBe('none');
  });
});

describe('insertTicketFromPlan', () => {
  it('契約・配合を予定から写し、渡した番号と項目で追加してキーを返す', () => {
    const plan = seedPlan(temp.db, { contractCode: 'K002', mixNo: 'H001' });

    const key = insertTicketFromPlan(temp.db, plan, { ticketSeq: 1, dailyTicketSeq: 3 }, FIELDS);

    expect(key).toEqual({ ...plan, ticketSeq: 1 });
    expect(listTicketsOfDate(temp.db, DATE)).toEqual([
      {
        ...key,
        contractCode: 'K002',
        mixNo: 'H001',
        ...FIELDS,
        dailyTicketSeq: 3,
        siteName: '現場B',
        callName: '配合A',
      },
    ]);
  });

  it('予定が無ければ例外を投げ、何も追加しない', () => {
    expect(() =>
      insertTicketFromPlan(temp.db, seedKey(1, 1), { ticketSeq: 1, dailyTicketSeq: 1 }, FIELDS),
    ).toThrow();
    expect(listTicketsOfDate(temp.db, DATE)).toEqual([]);
  });

  it('同じ伝票No は一意制約で拒否する', () => {
    const plan = seedPlanA();
    insertTicketFromPlan(temp.db, plan, { ticketSeq: 1, dailyTicketSeq: 1 }, FIELDS);

    const error = catchError(() =>
      insertTicketFromPlan(temp.db, plan, { ticketSeq: 1, dailyTicketSeq: 2 }, FIELDS),
    );

    expect(mapDbError(error)).toMatchObject({ kind: 'conflict' });
  });
});

describe('updateTicket', () => {
  it('車番・製造量・発時刻だけを更新し、伝票No・当日伝票累計台数・契約・配合は変えない', () => {
    const plan = seedPlanA();
    const key = seedTicket(temp.db, {
      ...plan,
      ticketSeq: 2,
      dailyTicketSeq: 7,
      contractCode: 'K001',
      mixNo: 'H001',
    });

    const changes = updateTicket(temp.db, key, FIELDS);

    expect(changes).toBe(1);
    expect(listTicketsOfDate(temp.db, DATE)).toEqual([
      expect.objectContaining({
        ...key,
        ...FIELDS,
        dailyTicketSeq: 7,
        contractCode: 'K001',
        mixNo: 'H001',
      }),
    ]);
  });

  it('対象が無ければ 0 を返す', () => {
    expect(updateTicket(temp.db, { ...seedKey(1, 1), ticketSeq: 1 }, FIELDS)).toBe(0);
  });
});

describe('countBatchesOfTicket / deleteTicket', () => {
  const seedBatches = (key: ReturnType<typeof seedTicket>): void => {
    seedBin(temp.db, { binNo: 1 });
    seedBin(temp.db, { binNo: 2 });
    seedBatchRow(temp.db, { ...key, batchNo: 1, binNo: 1 });
    seedBatchRow(temp.db, { ...key, batchNo: 1, binNo: 2 });
    seedBatchRow(temp.db, { ...key, batchNo: 2, binNo: 1 });
  };

  it('バッチ数(batch_no)の種類を数える(ビンごとの行は 1 つ)', () => {
    const key = seedTicket(temp.db, seedPlanA());
    expect(countBatchesOfTicket(temp.db, key)).toBe(0);

    seedBatches(key);

    expect(countBatchesOfTicket(temp.db, key)).toBe(2);
  });

  it('バッチの無い伝票は削除でき、削除件数を返す', () => {
    const key = seedTicket(temp.db, seedPlanA());

    expect(deleteTicket(temp.db, key)).toBe(1);
    expect(listTicketsOfDate(temp.db, DATE)).toEqual([]);
    expect(deleteTicket(temp.db, key)).toBe(0);
  });

  it('バッチのある伝票の削除は外部キーで拒否し、伝票を残す', () => {
    const key = seedTicket(temp.db, seedPlanA());
    seedBatches(key);

    const error = catchError(() => deleteTicket(temp.db, key));

    expect(mapDbError(error)).toMatchObject({ kind: 'reference' });
    expect(listTicketsOfDate(temp.db, DATE)).toHaveLength(1);
  });
});
