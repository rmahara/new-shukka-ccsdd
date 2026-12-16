import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TicketInput } from '@/domain/tanniryo/types';
import { seedSampleData } from '@/server/db/seed';
import { loadTanniryoInputs, readShipDateBounds } from '@/server/db/tanniryo-repo';
import {
  openTempDb,
  seedBatchRow,
  seedBin,
  seedContract,
  seedMix,
  seedMixBinAmount,
  seedPlan,
  seedPlanInstructedAmount,
  seedTicket,
  type TempDb,
} from '../../../tests/shukka-fixtures';
import { buildIndependentTicketInputs, seedTicketBatch } from '../../../tests/tanniryo-fixtures';

let temp: TempDb | undefined;
afterEach(() => {
  temp?.cleanup();
  temp = undefined;
});

function open(): TempDb {
  temp = openTempDb();
  return temp;
}

/** マスタ(契約 1 件、配合 H001、ビン 1〜3)だけ入れた一時 DB。 */
function openWithMasters(): TempDb {
  const opened = open();
  seedContract(opened.db, { contractCode: 'K001', contractorName: '施工者A', siteName: '現場A' });
  seedMix(opened.db, { mixNo: 'H001', nominalName: '配合A' });
  seedBin(opened.db, { binNo: 1, materialKind: 1, weighDecimals: 0, binSymbol: 'C' });
  seedBin(opened.db, { binNo: 2, materialKind: 3, weighDecimals: 1, binSymbol: null });
  seedBin(opened.db, { binNo: 3, materialKind: 4, weighDecimals: 1, isActive: false });
  return opened;
}

/** 予定(同じ日は契約・配合の組が重複できないので、予定ごとに契約を変える)と伝票を 1 組入れる。 */
function seedPlanAndTicket(
  db: TempDb['db'],
  shipDate: string,
  shipNo: number,
  options: { branchNo?: number; ticketSeq?: number; mixNo?: string | null } = {},
): void {
  const branchNo = options.branchNo ?? 1;
  const mixNo = options.mixNo === undefined ? 'H001' : options.mixNo;
  const isFirstPlan = shipNo === 1 && branchNo === 1;
  const contractCode = isFirstPlan ? 'K001' : `K${String(shipNo)}-${String(branchNo)}`;
  if (
    db.prepare('SELECT 1 FROM contracts WHERE contract_code = ?').get(contractCode) === undefined
  ) {
    seedContract(db, { contractCode });
  }
  const planExists =
    db
      .prepare('SELECT 1 FROM shipment_plans WHERE ship_date = ? AND ship_no = ? AND branch_no = ?')
      .get(shipDate, shipNo, branchNo) !== undefined;
  if (!planExists) seedPlan(db, { shipDate, shipNo, branchNo, contractCode, mixNo });
  seedTicket(db, {
    shipDate,
    shipNo,
    branchNo,
    ticketSeq: options.ticketSeq ?? 1,
    contractCode,
    mixNo,
  });
}

const keysOf = (inputs: readonly TicketInput[]): string[] =>
  inputs.map(
    (i) =>
      `${i.header.shipDate}/${String(i.header.shipNo)}/${String(i.header.branchNo)}/${String(i.header.ticketSeq)}`,
  );

describe('readShipDateBounds', () => {
  it('実績が無ければ null を返す', () => {
    const { db } = open();
    expect(readShipDateBounds(db)).toBeNull();
  });

  it('実績の最小・最大の出荷日を返す', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    seedPlanAndTicket(db, '2026-12-20', 1);
    seedPlanAndTicket(db, '2026-12-15', 1);
    expect(readShipDateBounds(db)).toEqual({ min: '2026-12-10', max: '2026-12-20' });
  });

  it('予定だけで伝票が無い日は含めない', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    seedPlan(db, { shipDate: '2026-12-30', shipNo: 1, branchNo: 1, contractCode: 'K001' });
    expect(readShipDateBounds(db)).toEqual({ min: '2026-12-10', max: '2026-12-10' });
  });
});

describe('loadTanniryoInputs の範囲と並び', () => {
  it('範囲の両端の日付を含み、範囲外は含めない', () => {
    const { db } = openWithMasters();
    for (const date of ['2026-12-09', '2026-12-10', '2026-12-12', '2026-12-14', '2026-12-15']) {
      seedPlanAndTicket(db, date, 1);
    }
    const inputs = loadTanniryoInputs(db, '2026-12-10', '2026-12-14');
    expect(inputs.map((i) => i.header.shipDate)).toEqual([
      '2026-12-10',
      '2026-12-12',
      '2026-12-14',
    ]);
  });

  it('該当が無ければ空配列を返す', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    expect(loadTanniryoInputs(db, '2026-01-01', '2026-01-31')).toEqual([]);
  });

  it('出荷日・出荷No・枝番・伝票No(数値順)に並べる', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-11', 1);
    seedPlanAndTicket(db, '2026-12-10', 10);
    seedPlanAndTicket(db, '2026-12-10', 2, { branchNo: 10 });
    seedPlanAndTicket(db, '2026-12-10', 2, { branchNo: 2, ticketSeq: 10 });
    seedPlanAndTicket(db, '2026-12-10', 2, { branchNo: 2, ticketSeq: 2 });
    expect(keysOf(loadTanniryoInputs(db, '2026-12-10', '2026-12-11'))).toEqual([
      '2026-12-10/2/2/2',
      '2026-12-10/2/2/10',
      '2026-12-10/2/10/1',
      '2026-12-10/10/1/1',
      '2026-12-11/1/1/1',
    ]);
  });
});

describe('loadTanniryoInputs のヘッダ', () => {
  it('契約・配合を結合し、伝票No は ticket_seq(累計台数ではない)にする', () => {
    const { db } = openWithMasters();
    db.prepare('UPDATE mixes SET volume_factor = ? WHERE mix_no = ?').run('1.050', 'H001');
    seedPlanAndTicket(db, '2026-12-10', 1, { ticketSeq: 4 });
    db.prepare('UPDATE shipment_tickets SET daily_ticket_seq = 99').run();
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.header).toEqual({
      shipDate: '2026-12-10',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 4,
      contractorName: '施工者A',
      siteName: '現場A',
      mixNo: 'H001',
      callName: '配合A',
      vehicleNo: '1234',
      departureTime: '09:00',
      producedQuantity: '3.00',
      volumeFactor: '1.050',
    });
  });

  it('空(NULL・空文字・空白のみ)は、文字列項目は空文字、それ以外は null にする', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    db.prepare('UPDATE contracts SET contractor_name = NULL, site_name = ?').run('  ');
    db.prepare('UPDATE mixes SET nominal_name = ?, volume_factor = ?').run('', ' ');
    db.prepare(
      'UPDATE shipment_tickets SET vehicle_no = NULL, produced_quantity = ?, departure_time = NULL',
    ).run('');
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.header).toMatchObject({
      contractorName: '',
      siteName: '',
      callName: '',
      vehicleNo: '',
      departureTime: null,
      producedQuantity: null,
      volumeFactor: null,
    });
  });

  it("'0' は空ではなく値のまま残す", () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    db.prepare('UPDATE mixes SET volume_factor = ?').run('0');
    db.prepare('UPDATE shipment_tickets SET produced_quantity = ?').run('0');
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.header.volumeFactor).toBe('0');
    expect(input?.header.producedQuantity).toBe('0');
  });

  it('配合の無い伝票は落とさず、mixNo を null にして返す(ビンは全件読む)', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1, { mixNo: null });
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.header.mixNo).toBeNull();
    expect(input?.header.callName).toBe('');
    expect(input?.header.volumeFactor).toBeNull();
    expect(input?.plannedAmounts).toEqual({});
    expect(input?.bins.map((b) => b.binNo)).toEqual([1, 2, 3]);
  });

  it('数値として読めない保存値は例外にせず、そのまま渡す', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    db.prepare('UPDATE shipment_tickets SET produced_quantity = ?').run('abc');
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.header.producedQuantity).toBe('abc');
  });
});

describe('loadTanniryoInputs のビン・配合計画値・指示値', () => {
  it('ビンを全件(使用外・記号なしも)ビン番号順に読む', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.bins).toEqual([
      { binNo: 1, materialKind: 1, symbol: 'C', decimals: 0, isActive: true },
      { binNo: 2, materialKind: 3, symbol: null, decimals: 1, isActive: true },
      { binNo: 3, materialKind: 4, symbol: 'B3', decimals: 1, isActive: false },
    ]);
  });

  it('配合計画値は空の行を含めず、伝票の配合のぶんだけ取り込む', () => {
    const { db } = openWithMasters();
    seedMix(db, { mixNo: 'H002' });
    seedMixBinAmount(db, { mixNo: 'H001', binNo: 1, unitAmount: '300.5' });
    seedMixBinAmount(db, { mixNo: 'H001', binNo: 2, unitAmount: null });
    seedMixBinAmount(db, { mixNo: 'H001', binNo: 3, unitAmount: '  ' });
    seedMixBinAmount(db, { mixNo: 'H002', binNo: 1, unitAmount: '999' });
    seedPlanAndTicket(db, '2026-12-10', 1);
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.plannedAmounts).toEqual({ 1: '300.5' });
  });

  it('指示値は値のある行だけを、伝票の予定(出荷日・出荷No・枝番)で結ぶ', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    seedPlanAndTicket(db, '2026-12-10', 2);
    const plan1 = { shipDate: '2026-12-10', shipNo: 1, branchNo: 1 };
    seedPlanInstructedAmount(db, { ...plan1, binNo: 1, instructedAmount: '310' });
    seedPlanInstructedAmount(db, { ...plan1, binNo: 2, instructedAmount: null });
    seedPlanInstructedAmount(db, { ...plan1, binNo: 3, instructedAmount: '' });
    seedPlanInstructedAmount(db, {
      shipDate: '2026-12-10',
      shipNo: 2,
      branchNo: 1,
      binNo: 2,
      instructedAmount: '0',
    });
    const inputs = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(inputs[0]?.instructedAmounts).toEqual({ 1: '310' });
    expect(inputs[1]?.instructedAmounts).toEqual({ 2: '0' });
  });
});

describe('loadTanniryoInputs のバッチ', () => {
  it('行ごとに練量・計量時刻が違っても、最小ビン番号の行の値を採用する(挿入順に依存しない)', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    const ticket = { shipDate: '2026-12-10', shipNo: 1, branchNo: 1, ticketSeq: 1 };
    // 大きいビン番号の行から先に入れる
    for (const [binNo, time, volume] of [
      [3, '11:03', '3.00'],
      [2, '11:02', '2.00'],
      [1, '11:01', '1.00'],
    ] as const) {
      seedBatchRow(db, { ...ticket, batchNo: 1, binNo, weighTime: time, batchVolume: volume });
    }
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.batches).toHaveLength(1);
    expect(input?.batches[0]).toMatchObject({ weighTime: '11:01', volume: '1.00' });
    expect(input?.batches[0]?.details.map((d) => d.binNo)).toEqual([1, 2, 3]);
  });

  it('契約コードが NULL の伝票も落とさず、施工者名・現場名は空文字にする', () => {
    const { db } = openWithMasters();
    seedPlan(db, {
      shipDate: '2026-12-10',
      shipNo: 1,
      branchNo: 1,
      contractCode: null,
      mixNo: 'H001',
    });
    seedTicket(db, {
      shipDate: '2026-12-10',
      shipNo: 1,
      branchNo: 1,
      contractCode: null,
      mixNo: 'H001',
    });
    const inputs = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(inputs).toHaveLength(1);
    expect(inputs[0]?.header).toMatchObject({ contractorName: '', siteName: '', mixNo: 'H001' });
  });

  it('練量・計量時刻はバッチの先頭行から、各ビンの値は全行から読み、バッチ番号・ビン番号順に並べる', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    const ticket = { shipDate: '2026-12-10', shipNo: 1, branchNo: 1, ticketSeq: 1 };
    seedTicketBatch(db, ticket, {
      batchNo: 2,
      weighTime: '10:00',
      volume: '1.50',
      details: [
        { binNo: 2, setValue: '20', measuredValue: '21', surfaceWaterRate: '3.5' },
        { binNo: 1, setValue: '10', measuredValue: null },
      ],
    });
    seedTicketBatch(db, ticket, {
      batchNo: 1,
      weighTime: null,
      volume: ' ',
      details: [{ binNo: 3, setValue: '0', measuredValue: '0' }],
    });
    const [input] = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(input?.batches).toEqual([
      {
        batchNo: 1,
        weighTime: null,
        volume: null,
        details: [{ binNo: 3, setValue: '0', measuredValue: '0', surfaceWaterRate: null }],
      },
      {
        batchNo: 2,
        weighTime: '10:00',
        volume: '1.50',
        details: [
          { binNo: 1, setValue: '10', measuredValue: null, surfaceWaterRate: null },
          { binNo: 2, setValue: '20', measuredValue: '21', surfaceWaterRate: '3.5' },
        ],
      },
    ]);
  });

  it('バッチの無い伝票は batches が空、他の伝票のバッチは混ざらない', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    seedPlanAndTicket(db, '2026-12-10', 2);
    seedTicketBatch(
      db,
      { shipDate: '2026-12-10', shipNo: 2, branchNo: 1, ticketSeq: 1 },
      {
        batchNo: 1,
        weighTime: '09:00',
        volume: '1.00',
        details: [{ binNo: 1, setValue: '5', measuredValue: '5' }],
      },
    );
    const inputs = loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(inputs[0]?.batches).toEqual([]);
    expect(inputs[1]?.batches).toHaveLength(1);
  });
});

describe('loadTanniryoInputs は読み取りだけで、問い合わせは伝票数に比例しない', () => {
  it('DB の内容を変えない', () => {
    const { db } = openWithMasters();
    seedPlanAndTicket(db, '2026-12-10', 1);
    const before = db.prepare('PRAGMA data_version').pluck().get();
    const changesBefore = db.prepare('SELECT total_changes()').pluck().get();
    loadTanniryoInputs(db, '2026-12-10', '2026-12-10');
    expect(db.prepare('SELECT total_changes()').pluck().get()).toBe(changesBefore);
    expect(db.prepare('PRAGMA data_version').pluck().get()).toBe(before);
    expect(db.inTransaction).toBe(false);
  });

  it('prepare の回数は伝票が 1 件でも 30 件でも同じ', () => {
    const countPrepares = (ticketCount: number): number => {
      const { db, cleanup } = openTempDb();
      try {
        seedContract(db, { contractCode: 'K001' });
        seedMix(db, { mixNo: 'H001' });
        seedBin(db, { binNo: 1 });
        for (let no = 1; no <= ticketCount; no += 1) seedPlanAndTicket(db, '2026-12-10', no);
        const spy = vi.spyOn(db, 'prepare');
        expect(loadTanniryoInputs(db, '2026-12-10', '2026-12-10')).toHaveLength(ticketCount);
        return spy.mock.calls.length;
      } finally {
        cleanup();
      }
    };
    expect(countPrepares(30)).toBe(countPrepares(1));
  });
});

describe('サンプルデータ(伝票 36 件)', () => {
  it('本番の読み込みの出力が、SQL から独立に組み立てた入力と一致する', () => {
    const { db } = open();
    seedSampleData(db);
    const bounds = readShipDateBounds(db);
    expect(bounds).not.toBeNull();
    const loaded = loadTanniryoInputs(db, bounds?.min ?? '', bounds?.max ?? '');
    expect(loaded).toHaveLength(36);
    expect(loaded).toEqual(buildIndependentTicketInputs(db));
  });
});
