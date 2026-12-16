import { afterEach, describe, expect, it } from 'vitest';
import type { BatchDetailInput, TicketInput } from '@/domain/tanniryo/types';
import { seedSampleData } from '@/server/db/seed';
import {
  openTempDb,
  seedBin,
  seedContract,
  seedMix,
  seedMixBinAmount,
  seedPlan,
  seedPlanInstructedAmount,
  seedTicket,
  type TempDb,
} from './shukka-fixtures';
import {
  buildIndependentTicketInputs,
  seedJudgeSettings,
  seedTicketBatch,
} from './tanniryo-fixtures';

// 期待値は、サンプルの元データ(src/server/db/seed/data-*.ts)を見て手で確かめた値を直書きしている。
// 組み立て関数の出力から作らない。

let temp: TempDb | undefined;
afterEach(() => {
  temp?.cleanup();
  temp = undefined;
});

function open(): TempDb {
  temp = openTempDb();
  return temp;
}

function openSeeded(): TempDb {
  const opened = open();
  seedSampleData(opened.db);
  return opened;
}

const detail = (
  binNo: number,
  setValue: string,
  measuredValue: string,
  surfaceWaterRate: string | null,
): BatchDetailInput => ({
  binNo,
  setValue: setValue as BatchDetailInput['setValue'],
  measuredValue: measuredValue as BatchDetailInput['measuredValue'],
  surfaceWaterRate: surfaceWaterRate as BatchDetailInput['surfaceWaterRate'],
});

function ticketAt(inputs: readonly TicketInput[], index: number): TicketInput {
  const input = inputs[index];
  if (input === undefined) throw new Error(`伝票がありません: ${String(index)}`);
  return input;
}

// ---------------------------------------------------------------------------
// (a) 設定値の補助
// ---------------------------------------------------------------------------

describe('seedJudgeSettings: 判定基準・差の桁を settings に直接入れる', () => {
  it('空の DB に、指定した区分の基準と差の桁だけを入れる', () => {
    const { db } = open();

    seedJudgeSettings(db, { kijun: { 1: '1.5', 4: '3' }, gosaDigits: '2' });

    const rows = db.prepare('SELECT setting_key, setting_value FROM settings ORDER BY 1').all();
    expect(rows).toEqual([
      { setting_key: 'GOSA_INJI_KETA', setting_value: '2' },
      { setting_key: 'HANTEI_KIJUN_1', setting_value: '1.5' },
      { setting_key: 'HANTEI_KIJUN_4', setting_value: '3' },
    ]);
  });

  it('サンプル投入済みの値を上書きし、指定しない区分は変えない', () => {
    const { db } = openSeeded();

    seedJudgeSettings(db, { kijun: { 3: '0.5' }, gosaDigits: '1' });

    const read = (key: string): unknown =>
      (
        db.prepare('SELECT setting_value v FROM settings WHERE setting_key = ?').get(key) as {
          v: string;
        }
      ).v;
    expect(read('HANTEI_KIJUN_3')).toBe('0.5');
    expect(read('GOSA_INJI_KETA')).toBe('1');
    expect(read('HANTEI_KIJUN_1')).toBe('1');
    expect(read('HANTEI_KIJUN_4')).toBe('3');
    expect(db.prepare('SELECT COUNT(*) n FROM settings').get()).toEqual({ n: 9 });
  });
});

// ---------------------------------------------------------------------------
// (b) バッチの補助
// ---------------------------------------------------------------------------

describe('seedTicketBatch: 1 伝票ぶんのバッチを batch_records に直接入れる', () => {
  it('練量・計量時刻・全ビンの設定値/計量値/表面水率を、SQL で読み戻して意図どおり', () => {
    const { db } = open();
    seedContract(db, { contractCode: 'K001' });
    seedMix(db, { mixNo: 'H001' });
    seedBin(db, { binNo: 1 });
    seedBin(db, { binNo: 2 });
    const plan = seedPlan(db, { contractCode: 'K001', mixNo: 'H001' });
    const ticket = seedTicket(db, { ...plan, ticketSeq: 3, contractCode: 'K001', mixNo: 'H001' });

    seedTicketBatch(db, ticket, {
      batchNo: 2,
      weighTime: '08:16',
      volume: '1.75',
      details: [
        { binNo: 1, setValue: '967', measuredValue: '963', surfaceWaterRate: '0.6' },
        { binNo: 2, setValue: '5.37', measuredValue: null, surfaceWaterRate: null },
      ],
    });

    const rows = db
      .prepare(
        `SELECT ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no, weigh_time,
                batch_volume, set_value, measured_value, surface_water_rate
           FROM batch_records ORDER BY bin_no`,
      )
      .all();
    const common = {
      ship_date: '2026-12-16',
      ship_no: 1,
      branch_no: 1,
      ticket_seq: 3,
      batch_no: 2,
      weigh_time: '08:16',
      batch_volume: '1.75',
    };
    expect(rows).toEqual([
      {
        ...common,
        bin_no: 1,
        set_value: '967',
        measured_value: '963',
        surface_water_rate: '0.6',
      },
      {
        ...common,
        bin_no: 2,
        set_value: '5.37',
        measured_value: null,
        surface_water_rate: null,
      },
    ]);
  });

  it('練量・計量時刻が null のバッチも入れられる', () => {
    const { db } = open();
    seedContract(db);
    seedMix(db);
    seedBin(db, { binNo: 1 });
    const plan = seedPlan(db, { contractCode: 'K001', mixNo: 'H001' });
    const ticket = seedTicket(db, { ...plan, contractCode: 'K001', mixNo: 'H001' });

    seedTicketBatch(db, ticket, {
      batchNo: 1,
      weighTime: null,
      volume: null,
      details: [{ binNo: 1, setValue: '0', measuredValue: '0', surfaceWaterRate: null }],
    });

    const stored = db
      .prepare('SELECT weigh_time w, batch_volume v, set_value s FROM batch_records')
      .get();
    expect(stored).toEqual({ w: null, v: null, s: '0' });
  });
});

// ---------------------------------------------------------------------------
// (c) サンプルの件数
// ---------------------------------------------------------------------------

describe('サンプル投入後の件数', () => {
  it('伝票が 36 件、動荷重の行が 536 行', () => {
    const { db } = openSeeded();

    expect(db.prepare('SELECT COUNT(*) n FROM shipment_tickets').get()).toEqual({ n: 36 });
    expect(db.prepare('SELECT COUNT(*) n FROM batch_records').get()).toEqual({ n: 536 });
  });
});

// ---------------------------------------------------------------------------
// (d) 独立した入力の組み立て(サンプル)
// ---------------------------------------------------------------------------

const EXPECTED_KEY_ORDER: readonly string[] = [
  '2026-12-01 1-1-1',
  '2026-12-01 1-1-2',
  '2026-12-01 1-2-1',
  '2026-12-01 1-2-2',
  '2026-12-01 1-2-3',
  '2026-12-01 2-1-1',
  '2026-12-01 2-1-2',
  '2026-12-02 1-1-1',
  '2026-12-02 1-1-2',
  '2026-12-02 1-1-3',
  '2026-12-02 2-1-1',
  '2026-12-02 2-1-2',
  '2026-12-02 3-1-1',
  '2026-12-02 3-1-2',
  '2026-12-03 1-1-1',
  '2026-12-03 1-1-2',
  '2026-12-03 1-1-3',
  '2026-12-03 2-1-1',
  '2026-12-03 2-1-2',
  '2026-12-03 2-2-1',
  '2026-12-03 2-2-2',
  '2026-12-04 1-1-1',
  '2026-12-04 1-1-2',
  '2026-12-04 1-1-3',
  '2026-12-04 2-1-1',
  '2026-12-04 2-1-2',
  '2026-12-04 2-1-3',
  '2026-12-04 3-1-1',
  '2026-12-04 3-1-2',
  '2026-12-07 1-1-1',
  '2026-12-07 1-1-2',
  '2026-12-07 2-1-1',
  '2026-12-07 2-1-2',
  '2026-12-07 2-1-3',
  '2026-12-07 3-1-1',
  '2026-12-07 3-1-2',
];

describe('buildIndependentTicketInputs: サンプルの生の SQL から伝票ごとの入力を組み立てる', () => {
  it('伝票が 36 件で、出荷日・出荷No・枝番・伝票No の順に並ぶ', () => {
    const { db } = openSeeded();

    const inputs = buildIndependentTicketInputs(db);

    const keys = inputs.map(
      ({ header: h }) =>
        `${h.shipDate} ${String(h.shipNo)}-${String(h.branchNo)}-${String(h.ticketSeq)}`,
    );
    expect(keys).toEqual(EXPECTED_KEY_ORDER);
  });

  it('全伝票にビン 13 件が付き、動荷重の明細は合計 536 行', () => {
    const { db } = openSeeded();

    const inputs = buildIndependentTicketInputs(db);

    expect(inputs.every((input) => input.bins.length === 13)).toBe(true);
    const detailCount = inputs
      .flatMap((input) => input.batches)
      .reduce((sum, batch) => sum + batch.details.length, 0);
    expect(detailCount).toBe(536);
  });

  it('ビンは全件(区分・記号・計量桁・使用中)をビン番号順に持つ', () => {
    const { db } = openSeeded();

    const { bins } = ticketAt(buildIndependentTicketInputs(db), 0);

    expect(bins.map((b) => b.binNo)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(bins[0]).toEqual({
      binNo: 1,
      materialKind: 5,
      symbol: 'G1',
      decimals: 0,
      isActive: true,
    });
    expect(bins[6]).toEqual({
      binNo: 7,
      materialKind: 3,
      symbol: 'W1',
      decimals: 1,
      isActive: true,
    });
    expect(bins[10]).toEqual({
      binNo: 11,
      materialKind: 6,
      symbol: 'AE1',
      decimals: 2,
      isActive: true,
    });
  });

  it('12/01 の 1-1-1: ヘッダ・配合計画値・指示値・2 バッチの動荷重(元データと一致)', () => {
    const { db } = openSeeded();

    const input = ticketAt(buildIndependentTicketInputs(db), 0);

    expect(input.header).toEqual({
      shipDate: '2026-12-01',
      shipNo: 1,
      branchNo: 1,
      ticketSeq: 1,
      contractorName: '架空開発株式会社',
      siteName: '架空中央倉庫新築工事',
      mixNo: 'A04163',
      callName: '普通 21-15-20 N',
      vehicleNo: '318',
      departureTime: '08:20',
      producedQuantity: '3.75',
      volumeFactor: '1.015',
    });
    expect(input.plannedAmounts).toEqual({
      8: '302',
      7: '172.0',
      4: '337',
      5: '295',
      6: '211',
      1: '541',
      2: '443',
      11: '3.02',
      12: '1.51',
    });
    expect(input.instructedAmounts).toEqual({ 7: '173.0', 4: '335' });
    expect(input.batches).toEqual([
      {
        batchNo: 1,
        weighTime: '08:12',
        volume: '2.00',
        details: [
          detail(1, '1105', '1102', '0.6'),
          detail(2, '912', '918', '1.3'),
          detail(4, '698', '693', '2.6'),
          detail(5, '618', '616', '3.4'),
          detail(6, '450', '442', '5.1'),
          detail(7, '273.1', '269.7', null),
          detail(8, '614', '614', null),
          detail(11, '6.14', '6.08', null),
          detail(12, '3.06', '3.04', null),
        ],
      },
      {
        batchNo: 2,
        weighTime: '08:16',
        volume: '1.75',
        details: [
          detail(1, '967', '963', '0.6'),
          detail(2, '795', '804', '1.0'),
          detail(4, '608', '607', '2.2'),
          detail(5, '539', '542', '3.0'),
          detail(6, '392', '384', '4.7'),
          detail(7, '247.3', '245.8', null),
          detail(8, '537', '535', null),
          detail(11, '5.37', '5.38', null),
          detail(12, '2.68', '2.65', null),
        ],
      },
    ]);
  });

  it('12/01 の 1-1-2: 同じ予定の伝票には同じ指示値が付き、ヘッダと計量時刻は伝票ごと', () => {
    const { db } = openSeeded();

    const input = ticketAt(buildIndependentTicketInputs(db), 1);

    expect(input.header.ticketSeq).toBe(2);
    expect(input.header.vehicleNo).toBe('526');
    expect(input.header.producedQuantity).toBe('3.50');
    expect(input.header.departureTime).toBe('08:42');
    expect(input.instructedAmounts).toEqual({ 7: '173.0', 4: '335' });
    expect(input.batches[0]?.weighTime).toBe('08:33');
  });

  it('12/01 の 1-2-3: 指示値なし・1 バッチ・計画値は配合 A02418', () => {
    const { db } = openSeeded();

    const input = ticketAt(buildIndependentTicketInputs(db), 4);

    expect(input.header).toMatchObject({
      shipDate: '2026-12-01',
      shipNo: 1,
      branchNo: 2,
      ticketSeq: 3,
      mixNo: 'A02418',
      callName: '普通 24-18-20 N',
      vehicleNo: '318',
      producedQuantity: '2.00',
      departureTime: '10:00',
    });
    expect(input.plannedAmounts).toEqual({
      8: '330',
      7: '180.5',
      4: '330',
      5: '290',
      6: '200',
      1: '600',
      3: '320',
      11: '3.30',
      12: '1.65',
    });
    expect(input.instructedAmounts).toEqual({});
    expect(input.batches).toEqual([
      {
        batchNo: 1,
        weighTime: '09:54',
        volume: '2.00',
        details: [
          detail(1, '1227', '1227', '0.7'),
          detail(3, '657', '664', '1.1'),
          detail(4, '688', '682', '2.7'),
          detail(5, '609', '611', '3.6'),
          detail(6, '424', '420', '4.4'),
          detail(7, '293.6', '294.0', null),
          detail(8, '670', '669', null),
          detail(11, '6.70', '6.69', null),
          detail(12, '3.34', '3.37', null),
        ],
      },
    ]);
  });

  it('12/02 の 3-1-1: 別の契約・配合(B02418、混和材あり)の 1 バッチ', () => {
    const { db } = openSeeded();

    const input = ticketAt(buildIndependentTicketInputs(db), 12);

    expect(input.header).toMatchObject({
      contractorName: '試験土木株式会社',
      siteName: '試験川護岸工事',
      mixNo: 'B02418',
      callName: '早強 24-12-20 H',
      vehicleNo: '208',
      producedQuantity: '2.00',
      departureTime: '10:05',
    });
    expect(input.plannedAmounts).toEqual({
      8: '380',
      9: '30',
      7: '175.0',
      4: '429',
      5: '351',
      2: '960',
      11: '3.80',
    });
    expect(input.instructedAmounts).toEqual({});
    expect(input.batches).toEqual([
      {
        batchNo: 1,
        weighTime: '09:58',
        volume: '2.00',
        details: [
          detail(2, '1967', '1973', '1.0'),
          detail(4, '900', '899', '3.5'),
          detail(5, '733', '736', '3.0'),
          detail(7, '283.9', '284.7', null),
          detail(8, '772', '772', null),
          detail(9, '60', '61', null),
          detail(11, '7.72', '7.72', null),
        ],
      },
    ]);
  });
});

// ---------------------------------------------------------------------------
// (d) 空欄の揺れ(NULL・空文字・'0')と並びの確認(小さな DB)
// ---------------------------------------------------------------------------

describe('buildIndependentTicketInputs: 空欄の揺れは null にそろえる', () => {
  it('NULL と空文字は null(配合計画値・指示値は含めない)、"0" は値として残す', () => {
    const { db } = open();
    seedContract(db, { contractCode: 'K001', contractorName: '', siteName: null });
    seedMix(db, { mixNo: 'H001', nominalName: null });
    for (const binNo of [1, 2, 3, 4]) seedBin(db, { binNo });
    db.prepare('UPDATE mixes SET volume_factor = ? WHERE mix_no = ?').run('', 'H001');
    seedMixBinAmount(db, { mixNo: 'H001', binNo: 1, unitAmount: '100' });
    seedMixBinAmount(db, { mixNo: 'H001', binNo: 2, unitAmount: '' });
    seedMixBinAmount(db, { mixNo: 'H001', binNo: 3, unitAmount: null });
    seedMixBinAmount(db, { mixNo: 'H001', binNo: 4, unitAmount: '0' });
    const plan = seedPlan(db, { contractCode: 'K001', mixNo: 'H001' });
    seedPlanInstructedAmount(db, { ...plan, binNo: 1, instructedAmount: '90' });
    seedPlanInstructedAmount(db, { ...plan, binNo: 2, instructedAmount: '' });
    seedPlanInstructedAmount(db, { ...plan, binNo: 3, instructedAmount: null });
    seedPlanInstructedAmount(db, { ...plan, binNo: 4, instructedAmount: '0' });
    const ticket = seedTicket(db, {
      ...plan,
      contractCode: 'K001',
      mixNo: 'H001',
      vehicleNo: null,
      producedQuantity: '',
      departureTime: null,
    });
    // 先頭行(最小ビン番号)の計量時刻・練量が null。2 行目に値があっても先頭行を使う。
    // 挿入はビン番号の逆順にして、並べ替えを確かめる。
    seedTicketBatch(db, ticket, {
      batchNo: 1,
      weighTime: null,
      volume: null,
      details: [
        { binNo: 2, setValue: '5', measuredValue: '5', surfaceWaterRate: '' },
        { binNo: 1, setValue: '', measuredValue: null, surfaceWaterRate: '0' },
      ],
    });
    db.prepare("UPDATE batch_records SET weigh_time = '09:30' WHERE bin_no = 2").run();

    const [input] = buildIndependentTicketInputs(db);

    expect(input?.header).toMatchObject({
      contractorName: '',
      siteName: '',
      callName: '',
      mixNo: 'H001',
      vehicleNo: '',
      departureTime: null,
      producedQuantity: null,
      volumeFactor: null,
    });
    expect(input?.plannedAmounts).toEqual({ 1: '100', 4: '0' });
    expect(input?.instructedAmounts).toEqual({ 1: '90', 4: '0' });
    expect(input?.batches).toEqual([
      {
        batchNo: 1,
        weighTime: null,
        volume: null,
        details: [
          { binNo: 1, setValue: null, measuredValue: null, surfaceWaterRate: '0' },
          { binNo: 2, setValue: '5', measuredValue: '5', surfaceWaterRate: null },
        ],
      },
    ]);
  });

  it('契約・配合が無い伝票は施工者名・現場名・呼び方が空文字、配合番号は null', () => {
    const { db } = open();
    const plan = seedPlan(db, { contractCode: null, mixNo: null });
    seedTicket(db, { ...plan, contractCode: null, mixNo: null });

    const [input] = buildIndependentTicketInputs(db);

    expect(input?.header).toMatchObject({
      contractorName: '',
      siteName: '',
      mixNo: null,
      callName: '',
      volumeFactor: null,
    });
    expect(input?.plannedAmounts).toEqual({});
    expect(input?.batches).toEqual([]);
  });

  it('使用外ビン(is_active=0)は isActive=false で全件に含める', () => {
    const { db } = open();
    seedBin(db, { binNo: 1, isActive: false, binSymbol: null });
    const plan = seedPlan(db);
    seedTicket(db, plan);

    const [input] = buildIndependentTicketInputs(db);

    expect(input?.bins).toEqual([
      { binNo: 1, materialKind: 1, symbol: null, decimals: 0, isActive: false },
    ]);
  });

  it('バッチは伝票ごとにバッチ番号順で、別の伝票のバッチは混ざらない', () => {
    const { db } = open();
    seedBin(db, { binNo: 1 });
    const plan = seedPlan(db);
    const t1 = seedTicket(db, { ...plan, ticketSeq: 1 });
    const t2 = seedTicket(db, { ...plan, ticketSeq: 2 });
    const one = [{ binNo: 1, setValue: '1', measuredValue: '1', surfaceWaterRate: null }];
    seedTicketBatch(db, t1, { batchNo: 2, weighTime: '09:02', volume: '1.00', details: one });
    seedTicketBatch(db, t1, { batchNo: 1, weighTime: '09:01', volume: '2.00', details: one });
    seedTicketBatch(db, t2, { batchNo: 1, weighTime: '09:10', volume: '3.00', details: one });

    const inputs = buildIndependentTicketInputs(db);

    expect(inputs.map((i) => i.batches.map((b) => b.batchNo))).toEqual([[1, 2], [1]]);
    expect(inputs[0]?.batches.map((b) => b.volume)).toEqual(['2.00', '1.00']);
    expect(inputs[1]?.batches[0]?.weighTime).toBe('09:10');
  });
});
