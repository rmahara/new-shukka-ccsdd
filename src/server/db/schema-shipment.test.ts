import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');
const SHIPMENT_TABLES = [
  'shipment_plans',
  'plan_instructed_amounts',
  'shipment_tickets',
  'batch_records',
] as const;

/** 小数を保存する列(型は TEXT でなければならない)。 */
const DECIMAL_COLUMNS: readonly (readonly [string, string])[] = [
  ['shipment_plans', 'planned_quantity'],
  ['plan_instructed_amounts', 'instructed_amount'],
  ['shipment_tickets', 'produced_quantity'],
  ['batch_records', 'batch_volume'],
  ['batch_records', 'set_value'],
  ['batch_records', 'measured_value'],
  ['batch_records', 'surface_water_rate'],
];

const FOREIGN_KEY = /FOREIGN KEY/;
const DUPLICATE = /UNIQUE|PRIMARYKEY/;
const CHECK_FAILED = /CHECK constraint failed/;

interface ColumnInfo {
  name: string;
  type: string;
  notnull: number;
  pk: number;
}
interface ForeignKeyInfo {
  id: number;
  seq: number;
  table: string;
  from: string;
  to: string;
  on_delete: string;
}

describe('出荷系スキーマ(初回マイグレーション 2/2)', () => {
  let dir: string;
  let db: Db;

  const columns = (table: string): ColumnInfo[] =>
    db.prepare(`PRAGMA table_info(${table})`).all() as ColumnInfo[];
  const pkColumns = (table: string): string[] =>
    columns(table)
      .filter((c) => c.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((c) => c.name);
  /** 外部キーを「参照先テーブル: 列→参照列」の文字列の集合にする。 */
  const foreignKeys = (table: string): string[] => {
    const rows = db.prepare(`PRAGMA foreign_key_list(${table})`).all() as ForeignKeyInfo[];
    const groups = new Map<number, ForeignKeyInfo[]>();
    for (const row of rows) groups.set(row.id, [...(groups.get(row.id) ?? []), row]);
    return [...groups.values()]
      .map((g) => {
        const sorted = [...g].sort((a, b) => a.seq - b.seq);
        expect(sorted.every((r) => r.on_delete === 'NO ACTION')).toBe(true);
        return `${sorted[0]!.table}: ${sorted.map((r) => `${r.from}->${r.to}`).join(',')}`;
      })
      .sort();
  };

  const insertContract = (code = 'K-001'): void => {
    db.prepare('INSERT INTO contracts (contract_code) VALUES (?)').run(code);
  };
  const insertMix = (no = 'M1'): void => {
    db.prepare('INSERT INTO mixes (mix_no) VALUES (?)').run(no);
  };
  const insertBin = (no = 1): void => {
    db.prepare('INSERT INTO bins (bin_no, material_kind) VALUES (?, ?)').run(no, 4);
  };
  const insertPlan = (
    date = '2026-12-01',
    shipNo = 1,
    branchNo = 1,
    contract: string | null = 'K-001',
    mix: string | null = 'M1',
    startTime: string | null = '08:30',
  ): void => {
    db.prepare(
      `INSERT INTO shipment_plans
         (ship_date, ship_no, branch_no, contract_code, mix_no, planned_quantity, start_time)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(date, shipNo, branchNo, contract, mix, '3.30', startTime);
  };
  const insertInstructed = (bin = 1, shipNo = 1): void => {
    db.prepare(
      `INSERT INTO plan_instructed_amounts
         (ship_date, ship_no, branch_no, bin_no, instructed_amount) VALUES (?, ?, ?, ?, ?)`,
    ).run('2026-12-01', shipNo, 1, bin, '100');
  };
  const insertTicket = (
    seq = 1,
    contract: string | null = 'K-001',
    mix: string | null = 'M1',
    departure: string | null = '09:00',
    shipNo = 1,
  ): void => {
    db.prepare(
      `INSERT INTO shipment_tickets
         (ship_date, ship_no, branch_no, ticket_seq, contract_code, mix_no, vehicle_no,
          produced_quantity, departure_time, daily_ticket_seq)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run('2026-12-01', shipNo, 1, seq, contract, mix, '1234', '3.30', departure, seq);
  };
  const insertBatch = (
    batchNo = 1,
    bin = 1,
    weighTime: string | null = '09:10',
    ticketSeq = 1,
    shipNo = 1,
  ): void => {
    db.prepare(
      `INSERT INTO batch_records
         (ship_date, ship_no, branch_no, ticket_seq, batch_no, bin_no, daily_batch_seq,
          weigh_time, batch_volume, set_value, measured_value, surface_water_rate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      '2026-12-01',
      shipNo,
      1,
      ticketSeq,
      batchNo,
      bin,
      1,
      weighTime,
      '1.50',
      '500',
      '501',
      '3.0',
    );
  };
  /** 親(契約・配合・ビン・予定・伝票)を一式用意する。 */
  const seedParents = (): void => {
    insertContract();
    insertMix();
    insertBin(1);
    insertBin(2);
    insertPlan();
    insertTicket();
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-schema-shipment-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('出荷系 4 テーブルが STRICT で作成される', () => {
    const rows = db.prepare('PRAGMA table_list').all() as { name: string; strict: number }[];
    for (const table of SHIPMENT_TABLES) {
      const row = rows.find((r) => r.name === table);
      expect(row, `${table} が存在する`).toBeDefined();
      expect(row?.strict, `${table} は STRICT`).toBe(1);
    }
  });

  it('列名・主キー・NOT NULL が設計どおりである', () => {
    const names = (table: string): string[] => columns(table).map((c) => c.name);
    expect(names('shipment_plans')).toEqual([
      'ship_date',
      'ship_no',
      'branch_no',
      'contract_code',
      'mix_no',
      'planned_quantity',
      'start_time',
      'remarks',
    ]);
    expect(names('plan_instructed_amounts')).toEqual([
      'ship_date',
      'ship_no',
      'branch_no',
      'bin_no',
      'instructed_amount',
    ]);
    expect(names('shipment_tickets')).toEqual([
      'ship_date',
      'ship_no',
      'branch_no',
      'ticket_seq',
      'contract_code',
      'mix_no',
      'vehicle_no',
      'produced_quantity',
      'departure_time',
      'daily_ticket_seq',
    ]);
    expect(names('batch_records')).toEqual([
      'ship_date',
      'ship_no',
      'branch_no',
      'ticket_seq',
      'batch_no',
      'bin_no',
      'daily_batch_seq',
      'weigh_time',
      'batch_volume',
      'set_value',
      'measured_value',
      'surface_water_rate',
    ]);
    expect(pkColumns('shipment_plans')).toEqual(['ship_date', 'ship_no', 'branch_no']);
    expect(pkColumns('plan_instructed_amounts')).toEqual([
      'ship_date',
      'ship_no',
      'branch_no',
      'bin_no',
    ]);
    expect(pkColumns('shipment_tickets')).toEqual([
      'ship_date',
      'ship_no',
      'branch_no',
      'ticket_seq',
    ]);
    expect(pkColumns('batch_records')).toEqual([
      'ship_date',
      'ship_no',
      'branch_no',
      'ticket_seq',
      'batch_no',
      'bin_no',
    ]);
    for (const table of SHIPMENT_TABLES) {
      for (const column of columns(table)) {
        expect(column.notnull === 1, `${table}.${column.name} の NOT NULL`).toBe(column.pk > 0);
      }
    }
  });

  it('外部キーの参照先が設計どおりである', () => {
    expect(foreignKeys('shipment_plans')).toEqual([
      'contracts: contract_code->contract_code',
      'mixes: mix_no->mix_no',
    ]);
    expect(foreignKeys('plan_instructed_amounts')).toEqual([
      'bins: bin_no->bin_no',
      'shipment_plans: ship_date->ship_date,ship_no->ship_no,branch_no->branch_no',
    ]);
    expect(foreignKeys('shipment_tickets')).toEqual([
      'contracts: contract_code->contract_code',
      'mixes: mix_no->mix_no',
      'shipment_plans: ship_date->ship_date,ship_no->ship_no,branch_no->branch_no',
    ]);
    expect(foreignKeys('batch_records')).toEqual([
      'bins: bin_no->bin_no',
      'shipment_tickets: ship_date->ship_date,ship_no->ship_no,branch_no->branch_no,ticket_seq->ticket_seq',
    ]);
  });

  it('各テーブルの主キー重複を拒否する', () => {
    seedParents();
    insertInstructed(1);
    insertBatch(1, 1);
    expect(() => insertPlan('2026-12-01', 1, 1, 'K-001', 'M1')).toThrow(DUPLICATE);
    expect(() => insertInstructed(1)).toThrow(DUPLICATE);
    expect(() => insertTicket(1)).toThrow(DUPLICATE);
    expect(() => insertBatch(1, 1)).toThrow(DUPLICATE);
  });

  it('存在しない親を参照する挿入を拒否する', () => {
    seedParents();
    // 予定: 契約・配合
    expect(() => insertPlan('2026-12-01', 2, 1, 'NONE', 'M1')).toThrow(FOREIGN_KEY);
    expect(() => insertPlan('2026-12-01', 2, 1, 'K-001', 'NONE')).toThrow(FOREIGN_KEY);
    // 指示配合値: 予定・ビン
    expect(() => insertInstructed(99)).toThrow(FOREIGN_KEY);
    expect(() => insertInstructed(1, 9)).toThrow(FOREIGN_KEY);
    // 伝票: 予定・契約・配合
    expect(() => insertTicket(2, 'NONE', 'M1')).toThrow(FOREIGN_KEY);
    expect(() => insertTicket(2, 'K-001', 'NONE')).toThrow(FOREIGN_KEY);
    expect(() => insertTicket(2, 'K-001', 'M1', '09:00', 9)).toThrow(FOREIGN_KEY);
    // 動荷重: 伝票・ビン
    expect(() => insertBatch(1, 99)).toThrow(FOREIGN_KEY);
    expect(() => insertBatch(1, 1, '09:10', 9)).toThrow(FOREIGN_KEY);
    expect(() => insertBatch(1, 1, '09:10', 1, 9)).toThrow(FOREIGN_KEY);
    // 正しい親なら通る
    expect(() => insertInstructed(1)).not.toThrow();
    expect(() => insertBatch(1, 1)).not.toThrow();
  });

  it('子がある間は親の削除を拒否し、カスケードしない', () => {
    seedParents();
    insertInstructed(1);
    insertBatch(1, 1);
    const count = (table: string): unknown =>
      db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get();
    const del = (sql: string, ...params: unknown[]): unknown => db.prepare(sql).run(...params);

    expect(() => del('DELETE FROM contracts WHERE contract_code = ?', 'K-001')).toThrow(
      FOREIGN_KEY,
    );
    expect(() => del('DELETE FROM mixes WHERE mix_no = ?', 'M1')).toThrow(FOREIGN_KEY);
    expect(() => del('DELETE FROM bins WHERE bin_no = ?', 1)).toThrow(FOREIGN_KEY);
    expect(() => del('DELETE FROM shipment_plans')).toThrow(FOREIGN_KEY);
    expect(() => del('DELETE FROM shipment_tickets')).toThrow(FOREIGN_KEY);
    expect(count('shipment_plans')).toEqual({ c: 1 });
    expect(count('shipment_tickets')).toEqual({ c: 1 });
    expect(count('batch_records')).toEqual({ c: 1 });
    expect(count('plan_instructed_amounts')).toEqual({ c: 1 });

    // 子から順に消せば親も消せる
    del('DELETE FROM batch_records');
    del('DELETE FROM shipment_tickets');
    expect(() => del('DELETE FROM shipment_plans')).toThrow(FOREIGN_KEY); // 指示配合値が残っている
    del('DELETE FROM plan_instructed_amounts');
    expect(() => del('DELETE FROM shipment_plans')).not.toThrow();
    expect(() => del('DELETE FROM contracts')).not.toThrow();
    expect(() => del('DELETE FROM mixes')).not.toThrow();
    expect(() => del('DELETE FROM bins')).not.toThrow();
  });

  it('同日・同契約・同配合の出荷予定の重複を拒否する(出荷No・枝番が違っても)', () => {
    insertContract();
    insertContract('K-002');
    insertMix();
    insertMix('M2');
    insertPlan('2026-12-01', 1, 1, 'K-001', 'M1');
    expect(() => insertPlan('2026-12-01', 1, 2, 'K-001', 'M1')).toThrow(DUPLICATE);
    expect(() => insertPlan('2026-12-01', 2, 1, 'K-001', 'M1')).toThrow(DUPLICATE);
    // 日・契約・配合のどれかが違えば登録できる
    expect(() => insertPlan('2026-12-02', 1, 1, 'K-001', 'M1')).not.toThrow();
    expect(() => insertPlan('2026-12-01', 2, 1, 'K-002', 'M1')).not.toThrow();
    expect(() => insertPlan('2026-12-01', 3, 1, 'K-001', 'M2')).not.toThrow();
  });

  it('日付の形式違反を拒否する', () => {
    insertContract();
    insertMix();
    for (const bad of ['2026-1-1', '2026/12/01', '20261201', '2026-12-1', '']) {
      expect(() => insertPlan(bad, 1, 1), bad).toThrow(CHECK_FAILED);
    }
    expect(() => insertPlan('2026-12-01', 1, 1)).not.toThrow();
    // 子テーブルの出荷日も同じ形式で守る
    insertBin(1);
    expect(() =>
      db
        .prepare(
          `INSERT INTO plan_instructed_amounts (ship_date, ship_no, branch_no, bin_no) VALUES (?, 1, 1, 1)`,
        )
        .run('2026-1-1'),
    ).toThrow(CHECK_FAILED);
  });

  it('時刻の形式違反を拒否し、NULL 可の時刻列は NULL を許す', () => {
    insertContract();
    insertMix();
    insertBin(1);
    const badTimes = ['8:30', '99:99', '08:60', '08:30:00', '0830', '24:00', '25:00', '29:59'];
    const goodTimes = ['00:00', '23:59', null];
    for (const bad of badTimes) {
      expect(() => insertPlan('2026-12-01', 1, 1, 'K-001', 'M1', bad), bad).toThrow(CHECK_FAILED);
      expect(() => insertTicket(1, 'K-001', 'M1', bad), bad).toThrow(CHECK_FAILED);
      expect(() => insertBatch(1, 1, bad), bad).toThrow(CHECK_FAILED);
    }
    for (const good of goodTimes) {
      db.prepare('DELETE FROM shipment_plans').run();
      expect(() => insertPlan('2026-12-01', 1, 1, 'K-001', 'M1', good), String(good)).not.toThrow();
    }
    insertTicket();
    for (const good of goodTimes) {
      db.prepare('DELETE FROM batch_records').run();
      expect(() => insertBatch(1, 1, good), String(good)).not.toThrow();
    }
    for (const good of goodTimes) {
      db.prepare('DELETE FROM batch_records').run();
      db.prepare('DELETE FROM shipment_tickets').run();
      expect(() => insertTicket(1, 'K-001', 'M1', good), String(good)).not.toThrow();
    }
  });

  it('存在しない月日の日付を拒否し、実在する日付を受理する', () => {
    insertContract();
    insertMix();
    insertBin(1);
    for (const bad of [
      '2026-13-45',
      '2026-02-30',
      '2026-00-10',
      '2026-12-32',
      '2026-02-29',
      '2100-02-29',
    ]) {
      expect(() => insertPlan(bad, 1, 1), bad).toThrow(CHECK_FAILED);
      for (const table of ['plan_instructed_amounts', 'shipment_tickets', 'batch_records']) {
        const cols = table === 'plan_instructed_amounts' ? 'bin_no' : 'ticket_seq';
        const extra = table === 'batch_records' ? ', batch_no, bin_no' : '';
        const vals = table === 'batch_records' ? ', 1, 1, 1' : ', 1';
        expect(
          () =>
            db
              .prepare(
                `INSERT INTO ${table} (ship_date, ship_no, branch_no, ${cols}${extra}) VALUES (?, 1, 1${vals})`,
              )
              .run(bad),
          `${table} ${bad}`,
        ).toThrow(CHECK_FAILED);
      }
    }
    expect(() => insertPlan('2026-02-28', 1, 1)).not.toThrow();
    expect(() => insertPlan('2028-02-29', 1, 1)).not.toThrow();
    expect(() => insertPlan('0000-01-01', 1, 1)).not.toThrow();
  });

  it('小数列はすべて TEXT 型である', () => {
    for (const [table, column] of DECIMAL_COLUMNS) {
      const info = columns(table).find((c) => c.name === column);
      expect(info?.type, `${table}.${column}`).toBe('TEXT');
    }
  });

  it('3.30 を保存して取り出しても 3.30 のまま', () => {
    seedParents();
    insertInstructed(1);
    insertBatch(1, 1);
    expect(db.prepare('SELECT planned_quantity FROM shipment_plans').get()).toEqual({
      planned_quantity: '3.30',
    });
    expect(db.prepare('SELECT produced_quantity FROM shipment_tickets').get()).toEqual({
      produced_quantity: '3.30',
    });
    expect(
      db
        .prepare(
          'SELECT batch_volume, set_value, measured_value, surface_water_rate FROM batch_records',
        )
        .get(),
    ).toEqual({
      batch_volume: '1.50',
      set_value: '500',
      measured_value: '501',
      surface_water_rate: '3.0',
    });
    expect(db.prepare('SELECT instructed_amount FROM plan_instructed_amounts').get()).toEqual({
      instructed_amount: '100',
    });
  });

  it('マイグレーション全体(3 ファイル)を空の保存先に適用でき、再実行しても結果が変わらない', () => {
    const fresh = openDatabase(join(dir, 'fresh.db'));
    try {
      const first = applyMigrations(fresh, MIGRATIONS_DIR);
      expect(first.applied).toEqual([
        '202612090001_init_masters.sql',
        '202612090002_init_shipment.sql',
        '202612100001_bins_symbol_unique.sql',
      ]);
      expect(first.version).toBe('202612100001_bins_symbol_unique');
      const snapshot = (): unknown[] =>
        fresh.prepare('SELECT id, checksum FROM schema_migrations ORDER BY id').all();
      const schema = (): unknown[] =>
        fresh.prepare('SELECT type, name, sql FROM sqlite_master ORDER BY type, name').all();
      const before = snapshot();
      const schemaBefore = schema();
      expect(before).toHaveLength(3);

      const second = applyMigrations(fresh, MIGRATIONS_DIR);
      expect(second.applied).toEqual([]);
      expect(snapshot()).toEqual(before);
      expect(schema()).toEqual(schemaBefore);
    } finally {
      fresh.close();
    }
  });
});
