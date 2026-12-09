import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import {
  SEED_BINS,
  SEED_CONTRACTS,
  SEED_MIXES,
  SEED_MIX_BIN_AMOUNTS,
  SEED_SETTINGS,
} from '@/server/db/seed/data-masters';
import { SEED_BATCH_RECORDS } from '@/server/db/seed/data-shipment-batches';
import {
  SEED_PLAN_INSTRUCTED_AMOUNTS,
  SEED_SHIPMENT_PLANS,
  SEED_SHIPMENT_TICKETS,
} from '@/server/db/seed/data-shipment';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../../migrations');
const DECIMAL_TEXT = /^-?\d+(\.\d+)?$/;
const DATE_TEXT = /^\d{4}-\d{2}-\d{2}$/;
const TIME_TEXT = /^([01]\d|2[0-3]):[0-5]\d$/;
const FAKE_VEHICLE_NO = /^\d{3}$/;

const duplicates = (values: readonly string[]): string[] =>
  values.filter((v, i) => values.indexOf(v) !== i);

const planKey = (r: { ship_date: string; ship_no: number; branch_no: number }): string =>
  `${r.ship_date}/${r.ship_no}/${r.branch_no}`;
const ticketKey = (r: {
  ship_date: string;
  ship_no: number;
  branch_no: number;
  ticket_seq: number;
}): string => `${planKey(r)}/${r.ticket_seq}`;
const batchKey = (r: Parameters<typeof ticketKey>[0] & { batch_no: number }): string =>
  `${ticketKey(r)}/${r.batch_no}`;

const distinctBatches = (): string[] => [...new Set(SEED_BATCH_RECORDS.map(batchKey))];

describe('出荷系サンプルデータ(件数・主キー)', () => {
  it('件数が現行どおり(予定 15、指示配合値 2、実績 36、動荷重 66 バッチ)', () => {
    expect(SEED_SHIPMENT_PLANS).toHaveLength(15);
    expect(SEED_PLAN_INSTRUCTED_AMOUNTS).toHaveLength(2);
    expect(SEED_SHIPMENT_TICKETS).toHaveLength(36);
    expect(distinctBatches()).toHaveLength(66);
    expect(SEED_BATCH_RECORDS).toHaveLength(536);
  });

  it('各テーブルの主キーが重複しない', () => {
    expect(duplicates(SEED_SHIPMENT_PLANS.map(planKey))).toEqual([]);
    expect(
      duplicates(SEED_PLAN_INSTRUCTED_AMOUNTS.map((r) => `${planKey(r)}/${r.bin_no}`)),
    ).toEqual([]);
    expect(duplicates(SEED_SHIPMENT_TICKETS.map(ticketKey))).toEqual([]);
    expect(duplicates(SEED_BATCH_RECORDS.map((r) => `${batchKey(r)}/${r.bin_no}`))).toEqual([]);
  });

  it('同日・同契約・同配合の組が重複しない(UNIQUE)', () => {
    expect(
      duplicates(SEED_SHIPMENT_PLANS.map((p) => `${p.ship_date}/${p.contract_code}/${p.mix_no}`)),
    ).toEqual([]);
  });
});

describe('出荷系サンプルデータ(参照整合)', () => {
  const contractCodes = new Set(SEED_CONTRACTS.map((c) => c.contract_code));
  const mixNos = new Set(SEED_MIXES.map((m) => m.mix_no));
  const binNos = new Set(SEED_BINS.map((b) => b.bin_no));
  const plansByKey = new Map(SEED_SHIPMENT_PLANS.map((p) => [planKey(p), p]));
  const ticketsByKey = new Map(SEED_SHIPMENT_TICKETS.map((t) => [ticketKey(t), t]));

  it('予定は存在する契約・配合を参照する', () => {
    for (const p of SEED_SHIPMENT_PLANS) {
      expect(contractCodes.has(p.contract_code)).toBe(true);
      expect(mixNos.has(p.mix_no)).toBe(true);
    }
  });

  it('指示配合値は存在する予定・ビンを参照する', () => {
    for (const r of SEED_PLAN_INSTRUCTED_AMOUNTS) {
      expect(plansByKey.has(planKey(r))).toBe(true);
      expect(binNos.has(r.bin_no)).toBe(true);
    }
  });

  it('実績は存在する予定を参照し、契約・配合は予定と一致する', () => {
    for (const t of SEED_SHIPMENT_TICKETS) {
      const plan = plansByKey.get(planKey(t));
      expect(plan).toBeDefined();
      expect(contractCodes.has(t.contract_code)).toBe(true);
      expect(mixNos.has(t.mix_no)).toBe(true);
      expect(t.contract_code).toBe(plan?.contract_code);
      expect(t.mix_no).toBe(plan?.mix_no);
    }
  });

  it('動荷重は存在する実績・ビンを参照し、ビンはその配合で使うビンと一致する', () => {
    const binsOfMix = (mixNo: string): number[] =>
      SEED_MIX_BIN_AMOUNTS.filter((a) => a.mix_no === mixNo)
        .map((a) => a.bin_no)
        .sort((a, b) => a - b);
    const binsByBatch = new Map<string, number[]>();
    for (const r of SEED_BATCH_RECORDS) {
      expect(ticketsByKey.has(ticketKey(r))).toBe(true);
      expect(binNos.has(r.bin_no)).toBe(true);
      binsByBatch.set(batchKey(r), [...(binsByBatch.get(batchKey(r)) ?? []), r.bin_no]);
    }
    for (const [key, bins] of binsByBatch) {
      const ticket = ticketsByKey.get(key.split('/').slice(0, 4).join('/'));
      expect([...bins].sort((a, b) => a - b)).toEqual(binsOfMix(ticket?.mix_no ?? ''));
    }
  });

  it('当日伝票累計台数・当日累計バッチ数は日ごとに 1 からの通し番号で、計量は発時刻より前', () => {
    const dates = [...new Set(SEED_SHIPMENT_TICKETS.map((t) => t.ship_date))];
    expect(dates).toEqual(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07']);
    for (const d of dates) {
      const tickets = SEED_SHIPMENT_TICKETS.filter((t) => t.ship_date === d);
      expect(tickets.map((t) => t.daily_ticket_seq)).toEqual(tickets.map((_, i) => i + 1));
      const times = tickets.map((t) => t.departure_time);
      expect(times).toEqual([...times].sort());
      const batches = new Map(
        SEED_BATCH_RECORDS.filter((r) => r.ship_date === d).map((r) => [batchKey(r), r]),
      );
      const seqs = [...batches.values()].map((r) => r.daily_batch_seq).sort((a, b) => a - b);
      expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    }
    for (const r of SEED_BATCH_RECORDS) {
      const t = ticketsByKey.get(ticketKey(r));
      expect(r.weigh_time < (t?.departure_time ?? '')).toBe(true);
    }
  });
});

describe('出荷系サンプルデータ(検証用ケース 3.4)', () => {
  const cell = (key: string, bin: number) =>
    SEED_BATCH_RECORDS.find((r) => `${batchKey(r)}` === key && r.bin_no === bin);
  const diffPercent = (keys: string[], bin: number): string => {
    const rows = keys.map((k) => cell(k, bin));
    const set = rows.reduce((s, r) => s + Number(r?.set_value), 0);
    const measured = rows.reduce((s, r) => s + Number(r?.measured_value), 0);
    return (((measured - set) / set) * 100).toFixed(1);
  };

  it('同日・同契約で枝番が分かれ、配合が異なる予定がある(12/01 K001、12/03 K003)', () => {
    const splits = SEED_SHIPMENT_PLANS.filter((p) =>
      SEED_SHIPMENT_PLANS.some(
        (q) =>
          q.ship_date === p.ship_date &&
          q.contract_code === p.contract_code &&
          q.branch_no !== p.branch_no &&
          q.mix_no !== p.mix_no,
      ),
    ).map((p) => `${p.ship_date}/${p.ship_no}-${p.branch_no}/${p.contract_code}/${p.mix_no}`);
    expect(splits).toEqual([
      '2026-12-01/1-1/K001/A04163',
      '2026-12-01/1-2/K001/A02418',
      '2026-12-03/2-1/K003/B02418',
      '2026-12-03/2-2/K003/A01808',
    ]);
  });

  it('出荷指示配合値は 12/01 の予定 1-1 の水(ビン 7)と細骨材①(ビン 4)だけ', () => {
    expect(SEED_PLAN_INSTRUCTED_AMOUNTS).toEqual([
      {
        ship_date: '2026-12-01',
        ship_no: 1,
        branch_no: 1,
        bin_no: 7,
        instructed_amount: '173.0',
      },
      { ship_date: '2026-12-01', ship_no: 1, branch_no: 1, bin_no: 4, instructed_amount: '335' },
    ]);
  });

  it('不合格: 水を計り過ぎ(12/02 002-01-01、基準 ±1% に対し約 +3%)', () => {
    const keys = ['2026-12-02/2/1/1/1', '2026-12-02/2/1/1/2'];
    expect(cell(keys[0] ?? '', 7)).toMatchObject({ set_value: '207.2', measured_value: '213.3' });
    expect(cell(keys[1] ?? '', 7)).toMatchObject({ set_value: '207.2', measured_value: '213.4' });
    expect(diffPercent(keys, 7)).toBe('3.0');
  });

  it('不合格: セメントを計り過ぎ(12/03 001-01-02、基準 ±1% に対し約 +2%)', () => {
    const keys = ['2026-12-03/1/1/2/1', '2026-12-03/1/1/2/2'];
    expect(cell(keys[0] ?? '', 8)).toMatchObject({ set_value: '614', measured_value: '625' });
    expect(cell(keys[1] ?? '', 8)).toMatchObject({ set_value: '537', measured_value: '547' });
    expect(diffPercent(keys, 8)).toBe('1.8');
  });

  it('不合格: 混和材①を計り過ぎ(12/03 002-01-02、基準 ±2% に対し約 +3%)', () => {
    const keys = ['2026-12-03/2/1/2/1', '2026-12-03/2/1/2/2'];
    expect(cell(keys[0] ?? '', 9)).toMatchObject({ set_value: '45', measured_value: '46' });
    expect(cell(keys[1] ?? '', 9)).toMatchObject({ set_value: '45', measured_value: '47' });
    expect(diffPercent(keys, 9)).toBe('3.3');
  });

  it('不合格: 混和剤②が足りない(12/04 003-01-01、基準 ±3% に対し約 -4%)', () => {
    const keys = ['2026-12-04/3/1/1/1', '2026-12-04/3/1/1/2'];
    expect(cell(keys[0] ?? '', 12)).toMatchObject({ set_value: '4.38', measured_value: '4.21' });
    expect(cell(keys[1] ?? '', 12)).toMatchObject({ set_value: '3.29', measured_value: '3.16' });
    expect(diffPercent(keys, 12)).toBe('-3.9');
  });

  it('境界値: セメントの差がちょうど +1%(12/03 002-02-01、基準 ±1%)', () => {
    const keys = ['2026-12-03/2/2/1/1', '2026-12-03/2/2/1/2'];
    expect(cell(keys[0] ?? '', 8)).toMatchObject({ set_value: '548', measured_value: '553' });
    expect(cell(keys[1] ?? '', 8)).toMatchObject({ set_value: '548', measured_value: '554' });
    expect(diffPercent(keys, 8)).toBe('1.0');
  });
});

describe('出荷系サンプルデータ(形式)', () => {
  it('小数は文字列で、現行の桁を保つ', () => {
    expect(SEED_SHIPMENT_PLANS[1]?.planned_quantity).toBe('9.50');
    expect(SEED_SHIPMENT_TICKETS[1]?.produced_quantity).toBe('3.50');
    expect(SEED_BATCH_RECORDS[0]).toMatchObject({
      batch_volume: '2.00',
      set_value: '614',
      measured_value: '614',
      surface_water_rate: null,
    });
    const water = SEED_BATCH_RECORDS.find((r) => r.bin_no === 7);
    expect(water).toMatchObject({ set_value: '273.1', measured_value: '269.7' });
    const ae = SEED_BATCH_RECORDS.find((r) => r.bin_no === 11);
    expect(ae).toMatchObject({ set_value: '6.14', measured_value: '6.08' });
  });

  it('小数列の値はすべて小数の文字列(number ではない)', () => {
    const values: (string | null)[] = [
      ...SEED_SHIPMENT_PLANS.map((p) => p.planned_quantity),
      ...SEED_PLAN_INSTRUCTED_AMOUNTS.map((r) => r.instructed_amount),
      ...SEED_SHIPMENT_TICKETS.map((t) => t.produced_quantity),
      ...SEED_BATCH_RECORDS.flatMap((r) => [
        r.batch_volume,
        r.set_value,
        r.measured_value,
        r.surface_water_rate,
      ]),
    ];
    for (const v of values) {
      if (v !== null) {
        expect(typeof v).toBe('string');
        expect(v).toMatch(DECIMAL_TEXT);
      }
    }
  });

  it('日付は yyyy-MM-dd、時刻は HH:mm', () => {
    const dates = [
      ...SEED_SHIPMENT_PLANS,
      ...SEED_PLAN_INSTRUCTED_AMOUNTS,
      ...SEED_SHIPMENT_TICKETS,
      ...SEED_BATCH_RECORDS,
    ].map((r) => r.ship_date);
    for (const d of dates) expect(d).toMatch(DATE_TEXT);
    const times = [
      ...SEED_SHIPMENT_PLANS.map((p) => p.start_time),
      ...SEED_SHIPMENT_TICKETS.map((t) => t.departure_time),
      ...SEED_BATCH_RECORDS.map((r) => r.weigh_time),
    ];
    for (const t of times) expect(t).toMatch(TIME_TEXT);
  });

  it('車番は実在しそうなナンバープレート形式ではなく、個人名らしき備考もない', () => {
    for (const t of SEED_SHIPMENT_TICKETS) {
      expect(t.vehicle_no).toMatch(FAKE_VEHICLE_NO);
    }
    for (const p of SEED_SHIPMENT_PLANS) {
      expect(p.remarks).not.toMatch(/様|氏|さん|[0-9]{2,4}-[0-9]{2,4}/);
    }
  });
});

describe('出荷系サンプルデータ(出荷系スキーマへの挿入)', () => {
  let dir: string;
  let db: Db;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-seed-shipment-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const insertMasters = (): void => {
    const insertSetting = db.prepare(
      'INSERT INTO settings (setting_key, setting_value, remarks) VALUES (@setting_key, @setting_value, @remarks)',
    );
    const insertBin = db.prepare(
      'INSERT INTO bins (bin_no, material_kind, material_name, weigh_decimals, is_active, bin_symbol) ' +
        'VALUES (@bin_no, @material_kind, @material_name, @weigh_decimals, @is_active, @bin_symbol)',
    );
    const insertContract = db.prepare(
      'INSERT INTO contracts (contract_code, contractor_name, site_name, site_address, phone, remarks) ' +
        'VALUES (@contract_code, @contractor_name, @site_name, @site_address, @phone, @remarks)',
    );
    const insertMix = db.prepare(
      'INSERT INTO mixes (mix_no, nominal_name, nominal_strength, slump_cm, max_aggregate_mm, cement_type, ' +
        'volume_factor, remarks, fine_aggregate_ratio) VALUES (@mix_no, @nominal_name, @nominal_strength, ' +
        '@slump_cm, @max_aggregate_mm, @cement_type, @volume_factor, @remarks, @fine_aggregate_ratio)',
    );
    const insertAmount = db.prepare(
      'INSERT INTO mix_bin_amounts (mix_no, bin_no, input_amount, unit_amount, blend_ratio) ' +
        'VALUES (@mix_no, @bin_no, @input_amount, @unit_amount, @blend_ratio)',
    );
    SEED_SETTINGS.forEach((r) => insertSetting.run(r));
    SEED_BINS.forEach((r) => insertBin.run(r));
    SEED_CONTRACTS.forEach((r) => insertContract.run(r));
    SEED_MIXES.forEach((r) => insertMix.run(r));
    SEED_MIX_BIN_AMOUNTS.forEach((r) => insertAmount.run(r));
  };

  const insertShipment = (): void => {
    const insertPlan = db.prepare(
      'INSERT INTO shipment_plans (ship_date, ship_no, branch_no, contract_code, mix_no, planned_quantity, ' +
        'start_time, remarks) VALUES (@ship_date, @ship_no, @branch_no, @contract_code, @mix_no, ' +
        '@planned_quantity, @start_time, @remarks)',
    );
    const insertInstructed = db.prepare(
      'INSERT INTO plan_instructed_amounts (ship_date, ship_no, branch_no, bin_no, instructed_amount) ' +
        'VALUES (@ship_date, @ship_no, @branch_no, @bin_no, @instructed_amount)',
    );
    const insertTicket = db.prepare(
      'INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, contract_code, mix_no, ' +
        'vehicle_no, produced_quantity, departure_time, daily_ticket_seq) VALUES (@ship_date, @ship_no, ' +
        '@branch_no, @ticket_seq, @contract_code, @mix_no, @vehicle_no, @produced_quantity, ' +
        '@departure_time, @daily_ticket_seq)',
    );
    const insertBatch = db.prepare(
      'INSERT INTO batch_records (ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no, ' +
        'daily_batch_seq, weigh_time, batch_volume, set_value, measured_value, surface_water_rate) ' +
        'VALUES (@ship_date, @ship_no, @branch_no, @ticket_seq, @batch_no, @bin_no, @daily_batch_seq, ' +
        '@weigh_time, @batch_volume, @set_value, @measured_value, @surface_water_rate)',
    );
    SEED_SHIPMENT_PLANS.forEach((r) => insertPlan.run(r));
    SEED_PLAN_INSTRUCTED_AMOUNTS.forEach((r) => insertInstructed.run(r));
    SEED_SHIPMENT_TICKETS.forEach((r) => insertTicket.run(r));
    SEED_BATCH_RECORDS.forEach((r) => insertBatch.run(r));
  };

  it('外部キー有効の接続で、マスタ系 → 出荷系の順に全件挿入できる', () => {
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    db.transaction(() => {
      insertMasters();
      insertShipment();
    })();

    const count = (t: string): number =>
      (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n;
    expect(count('shipment_plans')).toBe(15);
    expect(count('plan_instructed_amounts')).toBe(2);
    expect(count('shipment_tickets')).toBe(36);
    expect(count('batch_records')).toBe(536);
    expect(
      (
        db
          .prepare(
            'SELECT COUNT(*) AS n FROM (SELECT DISTINCT ship_date, ship_no, branch_no, ticket_seq, batch_no FROM batch_records)',
          )
          .get() as { n: number }
      ).n,
    ).toBe(66);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    const stored = db
      .prepare(
        'SELECT planned_quantity FROM shipment_plans WHERE ship_date = ? AND ship_no = 1 AND branch_no = 2',
      )
      .get('2026-12-01') as { planned_quantity: string };
    expect(stored.planned_quantity).toBe('9.50');
  });

  it('マスタ系より先に出荷系を入れると外部キーで拒否される', () => {
    expect(() => insertShipment()).toThrow(/FOREIGN KEY/);
  });
});
