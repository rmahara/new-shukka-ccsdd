import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TicketKey } from '@/domain/shukka/keys';
import type { Db } from '@/server/db/connection';
import { loadNonyushoInput } from '@/server/db/nonyusho-repo';
import { seedSampleData } from '@/server/db/seed';
import { openTempDb, type TempDb } from '../../../tests/shukka-fixtures';

// サンプル: 2026-12-01 の予定 001-01(契約 K001・配合 A04163)に伝票が 2 枚ある。
const KEY: TicketKey = { shipDate: '2026-12-01', shipNo: 1, branchNo: 1, ticketSeq: 1 };
const MISSING_KEY: TicketKey = { ...KEY, ticketSeq: 99 };

let temp: TempDb;
beforeEach(() => {
  temp = openTempDb();
});
afterEach(() => {
  temp.cleanup();
});

const loadSample = (db: Db, key: TicketKey = KEY) => {
  const input = loadNonyushoInput(db, key);
  if (input === 'none') throw new Error('伝票が見つかりません');
  return input;
};

/** 全テーブルの行の内容をまとめた文字列(読み取りで変わっていないことの確認用)。 */
const snapshotAll = (db: Db): string => {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  return tables
    .map(({ name }) => {
      const rows = db.prepare(`SELECT * FROM "${name}"`).all();
      return `${name}:${JSON.stringify(rows)}`;
    })
    .sort()
    .join('\n');
};

describe('loadNonyushoInput(サンプルデータ)', () => {
  beforeEach(() => {
    seedSampleData(temp.db);
  });

  it('伝票の項目を読む(出荷日・出荷No-枝番・伝票No・車番・発時刻・製造量)', () => {
    const input = loadSample(temp.db);
    expect(input).toMatchObject({
      shipDate: '2026-12-01',
      shipNoText: '001-01',
      ticketSeq: 1,
      vehicleNo: '318',
      departureTime: '08:20',
      producedQuantity: '3.75',
    });
  });

  it('同じ予定の伝票を伝票No順にすべて返す(自分を含む)', () => {
    const input = loadSample(temp.db);
    expect(input.planTickets).toEqual([
      { ticketSeq: 1, departureTime: '08:20', producedQuantity: '3.75' },
      { ticketSeq: 2, departureTime: '08:42', producedQuantity: '3.50' },
    ]);
  });

  it('ほかの予定の伝票は同じ予定に含めない', () => {
    const input = loadSample(temp.db, { ...KEY, branchNo: 2, ticketSeq: 1 });
    expect(input.shipNoText).toBe('001-02');
    expect(input.planTickets.map((t) => t.ticketSeq)).toEqual([1, 2, 3]);
  });

  it('契約の施工者名・現場名を読む', () => {
    const input = loadSample(temp.db);
    expect(input.contractorName).toBe('架空開発株式会社');
    expect(input.siteName).toBe('架空中央倉庫新築工事');
  });

  it('配合の呼び方・呼び強度・スランプ・最大寸法・細骨材率・備考を読む', () => {
    const input = loadSample(temp.db);
    expect(input).toMatchObject({
      nominalName: '普通 21-15-20 N',
      nominalStrength: 21,
      slumpCm: 15,
      maxAggregateMm: 20,
      fineAggregateRatio: '47.0',
      mixRemarks: '',
    });
  });

  it('配合表単位量をビン番号順に読む(単位量が空のビンは含めない)', () => {
    const input = loadSample(temp.db);
    expect(input.mixUnitAmounts).toHaveLength(9);
    expect(input.mixUnitAmounts[0]).toEqual({ binNo: 1, unitAmount: '541' });
    expect(input.mixUnitAmounts.find((a) => a.binNo === 7)).toEqual({
      binNo: 7,
      unitAmount: '172.0',
    });
    const binNos = input.mixUnitAmounts.map((a) => a.binNo);
    expect(binNos).toEqual([...binNos].sort((a, b) => a - b));
  });

  it('ビンの桁・使用・記号・区分を読む', () => {
    const input = loadSample(temp.db);
    expect(input.bins).toHaveLength(13);
    expect(input.bins.find((b) => b.binNo === 7)).toEqual({
      binNo: 7,
      materialKind: 3,
      symbol: 'W1',
      decimals: 1,
      isActive: true,
    });
    expect(input.bins.find((b) => b.binNo === 11)).toMatchObject({
      materialKind: 6,
      decimals: 2,
      symbol: 'AE1',
    });
  });

  it('会社名・工場名を設定から読む', () => {
    const input = loadSample(temp.db);
    expect(input.companyName).toBe('架空生コンクリート株式会社');
    expect(input.factoryName).toBe('架空工場');
  });

  it('使用しないビンも、使用の値を false にして返す', () => {
    temp.db.prepare('UPDATE bins SET is_active = 0 WHERE bin_no = 7').run();
    const bin = loadSample(temp.db).bins.find((b) => b.binNo === 7);
    expect(bin?.isActive).toBe(false);
  });

  it('2 枚目の伝票を読むと、伝票No・車番・発時刻・製造量が 2 枚目のものになる', () => {
    const input = loadSample(temp.db, { ...KEY, ticketSeq: 2 });
    expect(input).toMatchObject({
      ticketSeq: 2,
      vehicleNo: '526',
      departureTime: '08:42',
      producedQuantity: '3.50',
    });
    expect(input.planTickets.map((t) => t.ticketSeq)).toEqual([1, 2]);
  });

  it('伝票No が欠けているとき、それより大きい伝票を代わりに返さず none を返す', () => {
    const where =
      "WHERE ship_date = '2026-12-01' AND ship_no = 1 AND branch_no = 1 AND ticket_seq = 1";
    temp.db.prepare(`DELETE FROM batch_records ${where}`).run();
    temp.db.prepare(`DELETE FROM shipment_tickets ${where}`).run();
    expect(loadNonyushoInput(temp.db, KEY)).toBe('none');
  });

  it('伝票が無いキーは none を返す', () => {
    expect(loadNonyushoInput(temp.db, MISSING_KEY)).toBe('none');
  });

  it('実行の前後で全テーブルの内容が変わらない', () => {
    const before = snapshotAll(temp.db);
    const versionBefore = temp.db.pragma('data_version', { simple: true });
    loadNonyushoInput(temp.db, KEY);
    loadNonyushoInput(temp.db, MISSING_KEY);
    expect(snapshotAll(temp.db)).toBe(before);
    expect(temp.db.pragma('data_version', { simple: true })).toBe(versionBefore);
  });

  it('SQL を含む文字列のキーでも、テーブルを壊さず none を返す', () => {
    const evil = { ...KEY, shipDate: "2026-12-01'; DROP TABLE shipment_tickets; --" };
    const before = snapshotAll(temp.db);
    expect(loadNonyushoInput(temp.db, evil)).toBe('none');
    expect(snapshotAll(temp.db)).toBe(before);
    const count = temp.db.prepare('SELECT COUNT(*) AS c FROM shipment_tickets').get() as {
      c: number;
    };
    expect(count.c).toBeGreaterThan(0);
  });
});

describe('loadNonyushoInput(境界)', () => {
  it('設定が未登録なら会社名・工場名は空文字', () => {
    const { db } = temp;
    db.prepare(
      "INSERT INTO contracts (contract_code, contractor_name, site_name) VALUES ('K1', 'A', 'B')",
    ).run();
    db.prepare("INSERT INTO mixes (mix_no, nominal_name) VALUES ('M1', '普通')").run();
    db.prepare(
      "INSERT INTO shipment_plans (ship_date, ship_no, branch_no, contract_code, mix_no) VALUES ('2026-12-01', 1, 1, 'K1', 'M1')",
    ).run();
    db.prepare(
      "INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, contract_code, mix_no) VALUES ('2026-12-01', 1, 1, 1, 'K1', 'M1')",
    ).run();
    const input = loadSample(db);
    expect(input.companyName).toBe('');
    expect(input.factoryName).toBe('');
  });

  it('車番・発時刻・製造量が NULL の伝票は空文字・null で返す', () => {
    const { db } = temp;
    db.prepare("INSERT INTO mixes (mix_no) VALUES ('M1')").run();
    db.prepare(
      "INSERT INTO shipment_plans (ship_date, ship_no, branch_no, mix_no) VALUES ('2026-12-01', 1, 1, 'M1')",
    ).run();
    db.prepare(
      "INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, mix_no) VALUES ('2026-12-01', 1, 1, 1, 'M1')",
    ).run();
    const input = loadSample(db);
    expect(input).toMatchObject({ vehicleNo: '', departureTime: '', producedQuantity: null });
    expect(input.planTickets).toEqual([
      { ticketSeq: 1, departureTime: '', producedQuantity: null },
    ]);
    expect(input.mixRemarks).toBe('');
    expect(input.nominalStrength).toBeNull();
  });

  it('契約・配合が無い伝票は、空の値・空の配合表で返す(伝票は落とさない)', () => {
    const { db } = temp;
    db.prepare(
      "INSERT INTO shipment_plans (ship_date, ship_no, branch_no) VALUES ('2026-12-01', 1, 1)",
    ).run();
    db.prepare(
      "INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, vehicle_no) VALUES ('2026-12-01', 1, 1, 1, '777')",
    ).run();
    const input = loadSample(db);
    expect(input).toMatchObject({
      vehicleNo: '777',
      contractorName: '',
      siteName: '',
      nominalName: '',
      nominalStrength: null,
      fineAggregateRatio: null,
      mixRemarks: '',
      bins: [],
      mixUnitAmounts: [],
    });
  });

  it('配合表単位量が NULL・空白の行は含めず、ビンが無い行は外部キーで入らないため含まれない', () => {
    const { db } = temp;
    db.prepare("INSERT INTO mixes (mix_no) VALUES ('M1')").run();
    db.prepare(
      'INSERT INTO bins (bin_no, material_kind, weigh_decimals, is_active) VALUES (1, 1, 0, 1), (2, 4, 0, 1), (3, 5, 0, 0)',
    ).run();
    db.prepare(
      "INSERT INTO mix_bin_amounts (mix_no, bin_no, unit_amount) VALUES ('M1', 1, '300'), ('M1', 2, NULL), ('M1', 3, '  ')",
    ).run();
    db.prepare(
      "INSERT INTO shipment_plans (ship_date, ship_no, branch_no, mix_no) VALUES ('2026-12-01', 1, 1, 'M1')",
    ).run();
    db.prepare(
      "INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, mix_no) VALUES ('2026-12-01', 1, 1, 1, 'M1')",
    ).run();
    const input = loadSample(db);
    expect(input.mixUnitAmounts).toEqual([{ binNo: 1, unitAmount: '300' }]);
    expect(input.bins.map((b) => [b.binNo, b.isActive, b.symbol])).toEqual([
      [1, true, null],
      [2, true, null],
      [3, false, null],
    ]);
  });

  it('配合の備考が空でないときは、その備考を返す', () => {
    const { db } = temp;
    seedSampleData(db);
    db.prepare("UPDATE mixes SET remarks = '夏期は遅延剤を使用' WHERE mix_no = 'A04163'").run();
    expect(loadSample(db).mixRemarks).toBe('夏期は遅延剤を使用');
  });

  it("単位量が '0' の行は値として残す", () => {
    const { db } = temp;
    db.prepare("INSERT INTO mixes (mix_no) VALUES ('M1')").run();
    db.prepare(
      'INSERT INTO bins (bin_no, material_kind, weigh_decimals, is_active) VALUES (1, 2, 0, 1)',
    ).run();
    db.prepare(
      "INSERT INTO mix_bin_amounts (mix_no, bin_no, unit_amount) VALUES ('M1', 1, '0')",
    ).run();
    db.prepare(
      "INSERT INTO shipment_plans (ship_date, ship_no, branch_no, mix_no) VALUES ('2026-12-01', 1, 1, 'M1')",
    ).run();
    db.prepare(
      "INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, mix_no) VALUES ('2026-12-01', 1, 1, 1, 'M1')",
    ).run();
    expect(loadSample(db).mixUnitAmounts).toEqual([{ binNo: 1, unitAmount: '0' }]);
  });

  it('空白だけの車番・製造量・細骨材率は、空文字または null で返す', () => {
    const { db } = temp;
    db.prepare("INSERT INTO mixes (mix_no, fine_aggregate_ratio) VALUES ('M1', '  ')").run();
    db.prepare(
      "INSERT INTO shipment_plans (ship_date, ship_no, branch_no, mix_no) VALUES ('2026-12-01', 1, 1, 'M1')",
    ).run();
    db.prepare(
      "INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, mix_no, vehicle_no, produced_quantity) VALUES ('2026-12-01', 1, 1, 1, 'M1', '  ', '  ')",
    ).run();
    const input = loadSample(db);
    expect(input).toMatchObject({
      vehicleNo: '',
      producedQuantity: null,
      fineAggregateRatio: null,
    });
    expect(input.planTickets[0]?.producedQuantity).toBeNull();
  });
});
