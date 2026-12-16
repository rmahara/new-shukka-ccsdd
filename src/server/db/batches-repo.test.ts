import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  batchExists,
  deleteBatch,
  findDailySeqOwner,
  listBatchesOfDate,
  listDetailBins,
  loadBatchDetailsOfDate,
  nextBatchNumbers,
  replaceBatch,
  type BatchHeaderValues,
} from '@/server/db/batches-repo';
import type { ValidBatchDetail } from '@/domain/shukka/batch-details';
import type { DecimalText } from '@/domain/numeric/decimal';
import {
  openTempDb,
  seedBatchRow,
  seedBin,
  seedContract,
  seedMix,
  seedPlan,
  seedTicket,
  type TempDb,
  type TicketKey,
} from '../../../tests/shukka-fixtures';

const DATE = '2026-12-16';
const OTHER_DATE = '2026-12-15';

let temp: TempDb;
beforeEach(() => {
  temp = openTempDb();
  seedContract(temp.db, { contractCode: 'K001', siteName: '現場A' });
  seedMix(temp.db, { mixNo: 'H001', nominalName: '配合A' });
  seedBin(temp.db, { binNo: 1, materialName: 'セメント' });
  seedBin(temp.db, { binNo: 2, materialName: '細骨材', materialKind: 4, weighDecimals: 1 });
  seedBin(temp.db, { binNo: 3, materialName: null, binSymbol: 'S3', isActive: false });
  seedBin(temp.db, { binNo: 4, materialName: '旧材料', isActive: false });
});
afterEach(() => {
  temp.cleanup();
});

/** 予定 → 伝票を作る(バッチは入れない)。 */
const seedTicketOf = (shipDate: string, shipNo: number, ticketSeq = 1): TicketKey => {
  // 同じ日の予定は契約・配合の組が重複できないので、出荷Noごとに契約を変える。
  const contractCode = `K${String(shipNo).padStart(3, '0')}`;
  if (
    shipNo > 1 &&
    temp.db.prepare('SELECT 1 FROM contracts WHERE contract_code = ?').get(contractCode) ===
      undefined
  ) {
    seedContract(temp.db, { contractCode });
  }
  const plan = seedPlan(temp.db, { shipDate, shipNo, branchNo: 1, contractCode, mixNo: 'H001' });
  return seedTicket(temp.db, { ...plan, ticketSeq, contractCode, mixNo: 'H001' });
};

const batchKeyOf = (ticket: TicketKey, batchNo: number) => ({ ...ticket, batchNo });

describe('listBatchesOfDate', () => {
  it('returns an empty list for a day without batches', () => {
    expect(listBatchesOfDate(temp.db, DATE)).toEqual([]);
  });

  it('collapses bin rows into one row per batch using the smallest bin_no row', () => {
    const ticket = seedTicketOf(DATE, 1);
    seedBatchRow(temp.db, {
      ...ticket,
      binNo: 2,
      dailyBatchSeq: 5,
      weighTime: '09:00',
      batchVolume: '1.50',
    });
    seedBatchRow(temp.db, {
      ...ticket,
      binNo: 1,
      dailyBatchSeq: 3,
      weighTime: '08:30',
      batchVolume: '2.00',
    });

    const rows = listBatchesOfDate(temp.db, DATE);

    expect(rows).toEqual([
      { ...batchKeyOf(ticket, 1), dailyBatchSeq: 3, weighTime: '08:30', batchVolume: '2.00' },
    ]);
  });

  it('orders by weigh_time (NULL first), daily seq, then ship/branch/ticket/batch numbers', () => {
    const t1 = seedTicketOf(DATE, 1);
    const t2 = seedTicketOf(DATE, 2);
    seedBatchRow(temp.db, { ...t1, batchNo: 1, binNo: 1, weighTime: '10:00', dailyBatchSeq: 1 });
    seedBatchRow(temp.db, { ...t1, batchNo: 2, binNo: 1, weighTime: null, dailyBatchSeq: 4 });
    seedBatchRow(temp.db, { ...t2, batchNo: 1, binNo: 1, weighTime: '09:00', dailyBatchSeq: 3 });
    seedBatchRow(temp.db, { ...t2, batchNo: 2, binNo: 1, weighTime: '09:00', dailyBatchSeq: 2 });
    seedBatchRow(temp.db, { ...t1, batchNo: 3, binNo: 1, weighTime: null, dailyBatchSeq: 4 });
    seedBatchRow(temp.db, { ...t2, batchNo: 3, binNo: 1, weighTime: null, dailyBatchSeq: 4 });

    const order = listBatchesOfDate(temp.db, DATE).map((r) => [r.shipNo, r.batchNo]);

    expect(order).toEqual([
      [1, 2],
      [1, 3],
      [2, 3],
      [2, 2],
      [2, 1],
      [1, 1],
    ]);
  });

  it('returns dailyBatchSeq as 0 (never null) when the stored value is NULL', () => {
    const ticket = seedTicketOf(DATE, 1);
    seedBatchRow(temp.db, {
      ...ticket,
      binNo: 1,
      dailyBatchSeq: null,
      weighTime: null,
      batchVolume: null,
    });

    const [row] = listBatchesOfDate(temp.db, DATE);

    expect(row).toMatchObject({ dailyBatchSeq: 0, weighTime: null, batchVolume: null });
  });

  it('does not include batches of other dates', () => {
    seedBatchRow(temp.db, { ...seedTicketOf(OTHER_DATE, 1), binNo: 1 });
    expect(listBatchesOfDate(temp.db, DATE)).toEqual([]);
  });
});

describe('loadBatchDetailsOfDate', () => {
  it('groups stored detail rows per batch in bin order, with NULL as empty string', () => {
    const t1 = seedTicketOf(DATE, 1);
    seedBatchRow(temp.db, {
      ...t1,
      binNo: 2,
      setValue: '50.5',
      measuredValue: '50.4',
      surfaceWaterRate: '3.2',
    });
    seedBatchRow(temp.db, { ...t1, binNo: 1, setValue: '100', measuredValue: null });
    seedBatchRow(temp.db, { ...t1, batchNo: 2, binNo: 1, setValue: '90', measuredValue: '91' });
    seedBatchRow(temp.db, { ...seedTicketOf(OTHER_DATE, 1), binNo: 1 });

    const map = loadBatchDetailsOfDate(temp.db, DATE);

    expect([...map.keys()]).toEqual([`${DATE}|1|1|1|1`, `${DATE}|1|1|1|2`]);
    expect(map.get(`${DATE}|1|1|1|1`)).toEqual([
      { binNo: 1, setValue: '100', measuredValue: '', surfaceWaterRate: '' },
      { binNo: 2, setValue: '50.5', measuredValue: '50.4', surfaceWaterRate: '3.2' },
    ]);
    expect(map.get(`${DATE}|1|1|1|2`)).toEqual([
      { binNo: 1, setValue: '90', measuredValue: '91', surfaceWaterRate: '' },
    ]);
  });
});

describe('listDetailBins', () => {
  it('shows active bins only when nothing is stored', () => {
    const bins = listDetailBins(temp.db, []);

    expect(bins.map((b) => b.binNo)).toEqual([1, 2]);
    expect(bins[1]).toEqual({ binNo: 2, weighDecimals: 1, materialKind: 4, label: 'ビン2 細骨材' });
  });

  it('also shows an inactive bin that has a saved row for the batch', () => {
    const stored = [{ binNo: 3, setValue: '1', measuredValue: '1', surfaceWaterRate: '' }];

    const bins = listDetailBins(temp.db, stored);

    expect(bins.map((b) => b.binNo)).toEqual([1, 2, 3]);
    expect(bins[2]?.label).toBe('ビン3 S3');
  });

  it('does not show an inactive bin without a saved row', () => {
    const stored = [{ binNo: 3, setValue: '1', measuredValue: '1', surfaceWaterRate: '' }];

    expect(listDetailBins(temp.db, stored).map((b) => b.binNo)).not.toContain(4);
  });
});

describe('nextBatchNumbers', () => {
  it('suggests 1 for tickets without batches and 1 for the daily seq on an empty day', () => {
    const ticket = seedTicketOf(DATE, 1);

    const next = nextBatchNumbers(temp.db, DATE);

    expect(next.byTicket.get(`${ticket.shipDate}|1|1|1`)).toBe(1);
    expect(next.dailySeq).toBe(1);
  });

  it('suggests max + 1 per ticket and per day, ignoring NULL daily seqs', () => {
    const t1 = seedTicketOf(DATE, 1);
    const t2 = seedTicketOf(DATE, 2);
    seedBatchRow(temp.db, { ...t1, batchNo: 1, binNo: 1, dailyBatchSeq: 1 });
    seedBatchRow(temp.db, { ...t1, batchNo: 1, binNo: 2, dailyBatchSeq: 1 });
    seedBatchRow(temp.db, { ...t1, batchNo: 3, binNo: 1, dailyBatchSeq: 7 });
    seedBatchRow(temp.db, { ...t2, batchNo: 1, binNo: 1, dailyBatchSeq: null });

    const next = nextBatchNumbers(temp.db, DATE);

    expect(next.byTicket.get(`${DATE}|1|1|1`)).toBe(4);
    expect(next.byTicket.get(`${DATE}|2|1|1`)).toBe(2);
    expect(next.dailySeq).toBe(8);
  });

  it('reuses the number after the max batch is deleted', () => {
    const ticket = seedTicketOf(DATE, 1);
    seedBatchRow(temp.db, { ...ticket, batchNo: 1, binNo: 1, dailyBatchSeq: 1 });
    seedBatchRow(temp.db, { ...ticket, batchNo: 2, binNo: 1, dailyBatchSeq: 2 });
    expect(nextBatchNumbers(temp.db, DATE).byTicket.get(`${DATE}|1|1|1`)).toBe(3);

    temp.db.prepare('DELETE FROM batch_records WHERE batch_no = 2').run();

    const next = nextBatchNumbers(temp.db, DATE);
    expect(next.byTicket.get(`${DATE}|1|1|1`)).toBe(2);
    expect(next.dailySeq).toBe(2);
  });

  it('does not count other dates', () => {
    seedBatchRow(temp.db, { ...seedTicketOf(OTHER_DATE, 1), binNo: 1, dailyBatchSeq: 9 });
    expect(nextBatchNumbers(temp.db, DATE).dailySeq).toBe(1);
  });
});

describe('findDailySeqOwner', () => {
  it('finds the batch using the seq, excluding the given batch itself', () => {
    const t1 = seedTicketOf(DATE, 1);
    const t2 = seedTicketOf(DATE, 2);
    seedBatchRow(temp.db, { ...t1, batchNo: 1, binNo: 1, dailyBatchSeq: 5 });
    seedBatchRow(temp.db, { ...t1, batchNo: 1, binNo: 2, dailyBatchSeq: 5 });
    seedBatchRow(temp.db, { ...t2, batchNo: 1, binNo: 1, dailyBatchSeq: 6 });

    expect(findDailySeqOwner(temp.db, DATE, 5, null)).toEqual(batchKeyOf(t1, 1));
    expect(findDailySeqOwner(temp.db, DATE, 5, batchKeyOf(t1, 1))).toBeUndefined();
    expect(findDailySeqOwner(temp.db, DATE, 5, batchKeyOf(t2, 1))).toEqual(batchKeyOf(t1, 1));
  });

  it('returns undefined for an unused seq and ignores other dates', () => {
    seedBatchRow(temp.db, { ...seedTicketOf(OTHER_DATE, 1), binNo: 1, dailyBatchSeq: 5 });

    expect(findDailySeqOwner(temp.db, DATE, 5, null)).toBeUndefined();
    expect(findDailySeqOwner(temp.db, DATE, 99, null)).toBeUndefined();
  });
});

describe('batchExists', () => {
  it('is true only for a batch that has rows', () => {
    const ticket = seedTicketOf(DATE, 1);
    seedBatchRow(temp.db, { ...ticket, batchNo: 2, binNo: 1 });

    expect(batchExists(temp.db, batchKeyOf(ticket, 2))).toBe(true);
    expect(batchExists(temp.db, batchKeyOf(ticket, 1))).toBe(false);
    expect(batchExists(temp.db, { ...batchKeyOf(ticket, 2), shipNo: 9 })).toBe(false);
  });
});

const dec = (value: string): DecimalText => value as DecimalText;
const detail = (
  binNo: number,
  setValue: string,
  measuredValue: string,
  surfaceWaterRate: string | null = null,
): ValidBatchDetail => ({
  binNo,
  setValue: dec(setValue),
  measuredValue: dec(measuredValue),
  surfaceWaterRate: surfaceWaterRate === null ? null : dec(surfaceWaterRate),
});

const HEADER: BatchHeaderValues = {
  dailyBatchSeq: 7,
  weighTime: '10:15',
  batchVolume: dec('1.50'),
};

const rawRows = (key: ReturnType<typeof batchKeyOf>) =>
  temp.db
    .prepare(
      `SELECT bin_no, daily_batch_seq, weigh_time, batch_volume, set_value, measured_value, surface_water_rate
       FROM batch_records
       WHERE ship_date = ? AND ship_no = ? AND branch_no = ? AND ticket_seq = ? AND batch_no = ?
       ORDER BY bin_no`,
    )
    .all(key.shipDate, key.shipNo, key.branchNo, key.ticketSeq, key.batchNo);

describe('replaceBatch', () => {
  it('inserts one row per detail with the same header values and the given strings', () => {
    const key = batchKeyOf(seedTicketOf(DATE, 1), 1);

    replaceBatch(temp.db, key, HEADER, [detail(1, '100.0', '99.5'), detail(2, '50', '49', '3.2')]);

    expect(rawRows(key)).toEqual([
      {
        bin_no: 1,
        daily_batch_seq: 7,
        weigh_time: '10:15',
        batch_volume: '1.50',
        set_value: '100.0',
        measured_value: '99.5',
        surface_water_rate: null,
      },
      {
        bin_no: 2,
        daily_batch_seq: 7,
        weigh_time: '10:15',
        batch_volume: '1.50',
        set_value: '50',
        measured_value: '49',
        surface_water_rate: '3.2',
      },
    ]);
  });

  it('stores NULL header values as NULL', () => {
    const key = batchKeyOf(seedTicketOf(DATE, 1), 1);

    replaceBatch(temp.db, key, { dailyBatchSeq: 1, weighTime: null, batchVolume: null }, [
      detail(1, '1', '1'),
    ]);

    expect(rawRows(key)).toMatchObject([{ weigh_time: null, batch_volume: null }]);
  });

  it('keeps the header identical on all rows when bin rows are added and removed', () => {
    const key = batchKeyOf(seedTicketOf(DATE, 1), 1);
    seedBatchRow(temp.db, { ...key, binNo: 1, dailyBatchSeq: 3, weighTime: '08:00' });
    seedBatchRow(temp.db, { ...key, binNo: 2, dailyBatchSeq: 3, weighTime: '08:00' });

    const next: BatchHeaderValues = {
      dailyBatchSeq: 9,
      weighTime: '11:00',
      batchVolume: dec('2.00'),
    };
    replaceBatch(temp.db, key, next, [detail(2, '5', '5'), detail(3, '6', '6')]);

    const rows = rawRows(key) as { bin_no: number; daily_batch_seq: number; weigh_time: string }[];
    expect(rows.map((r) => r.bin_no)).toEqual([2, 3]);
    expect(new Set(rows.map((r) => `${r.daily_batch_seq}|${r.weigh_time}`))).toEqual(
      new Set(['9|11:00']),
    );
  });

  it('removes the row of a bin whose input became empty', () => {
    const key = batchKeyOf(seedTicketOf(DATE, 1), 1);
    replaceBatch(temp.db, key, HEADER, [detail(1, '1', '1'), detail(2, '2', '2')]);

    replaceBatch(temp.db, key, HEADER, [detail(1, '1', '1')]);

    expect((rawRows(key) as { bin_no: number }[]).map((r) => r.bin_no)).toEqual([1]);
  });

  it('does not touch other batches', () => {
    const ticket = seedTicketOf(DATE, 1);
    seedBatchRow(temp.db, { ...ticket, batchNo: 2, binNo: 1, setValue: '77' });

    replaceBatch(temp.db, batchKeyOf(ticket, 1), HEADER, [detail(1, '1', '1')]);

    expect(rawRows(batchKeyOf(ticket, 2))).toMatchObject([{ set_value: '77' }]);
  });

  it('leaves the previous rows untouched when a later row fails (unknown bin)', () => {
    const key = batchKeyOf(seedTicketOf(DATE, 1), 1);
    replaceBatch(temp.db, key, HEADER, [detail(1, '1', '1'), detail(2, '2', '2')]);
    const before = rawRows(key);

    expect(() =>
      replaceBatch(temp.db, key, { ...HEADER, dailyBatchSeq: 8 }, [
        detail(1, '9', '9'),
        detail(99, '9', '9'),
      ]),
    ).toThrow();

    expect(rawRows(key)).toEqual(before);
  });

  it('rolls back only its own work when called inside a caller transaction', () => {
    const ticket = seedTicketOf(DATE, 1);
    const key = batchKeyOf(ticket, 1);
    const outer = temp.db.transaction(() => {
      replaceBatch(temp.db, batchKeyOf(ticket, 2), HEADER, [detail(1, '5', '5')]);
      expect(() => replaceBatch(temp.db, key, HEADER, [detail(99, '1', '1')])).toThrow();
    });

    outer();

    expect(rawRows(batchKeyOf(ticket, 2))).toHaveLength(1);
    expect(rawRows(key)).toEqual([]);
  });
});

describe('deleteBatch', () => {
  it('deletes every bin row of the batch and returns the count', () => {
    const ticket = seedTicketOf(DATE, 1);
    seedBatchRow(temp.db, { ...ticket, batchNo: 1, binNo: 1 });
    seedBatchRow(temp.db, { ...ticket, batchNo: 1, binNo: 2 });
    seedBatchRow(temp.db, { ...ticket, batchNo: 2, binNo: 1 });

    expect(deleteBatch(temp.db, batchKeyOf(ticket, 1))).toBe(2);

    expect(rawRows(batchKeyOf(ticket, 1))).toEqual([]);
    expect(rawRows(batchKeyOf(ticket, 2))).toHaveLength(1);
  });

  it('returns 0 when the batch has no rows', () => {
    expect(deleteBatch(temp.db, batchKeyOf(seedTicketOf(DATE, 1), 5))).toBe(0);
  });
});
