import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MixHeaderRow } from '@/domain/master/mix-header';
import type { ValidMixRow } from '@/domain/master/mix-rows';
import type { DecimalText } from '@/domain/numeric/decimal';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import {
  countMixUsage,
  deleteMix,
  hasMixUsageByTickets,
  listMixDetails,
  listMixOptions,
  listMixes,
  loadMixDetail,
  saveMix,
} from '@/server/db/mixes-repo';
import { runInTransaction } from '@/server/db/transaction';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');

const dec = (value: string): DecimalText => value as DecimalText;

const header = (mixNo: string, overrides: Partial<MixHeaderRow> = {}): MixHeaderRow => ({
  mixNo,
  nominalName: '24-18-20',
  nominalStrength: 24,
  slumpCm: 18,
  maxAggregateMm: 20,
  cementType: '普通',
  volumeFactor: dec('1.015'),
  fineAggregateRatio: dec('45.0'),
  remarks: '備考',
  ...overrides,
});

const row = (
  binNo: number,
  input: string | null,
  ratio: string | null,
  unit: string | null,
): ValidMixRow => ({
  binNo,
  inputAmount: input === null ? null : dec(input),
  ratio: ratio === null ? null : dec(ratio),
  unitAmount: unit === null ? null : dec(unit),
});

describe('配合のリポジトリ', () => {
  let dir: string;
  let db: Db;

  const insertBin = (binNo: number): void => {
    db.prepare('INSERT INTO bins (bin_no, material_kind) VALUES (?, 1)').run(binNo);
  };
  const insertPlan = (mixNo: string, shipNo: number): void => {
    db.prepare(
      'INSERT INTO shipment_plans (ship_date, ship_no, branch_no, mix_no) VALUES (?, ?, 1, ?)',
    ).run('2026-12-10', shipNo, mixNo);
  };
  const insertTicket = (mixNo: string, shipNo: number): void => {
    db.prepare(
      'INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, mix_no) VALUES (?, ?, 1, 1, ?)',
    ).run('2026-12-10', shipNo, mixNo);
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mixes-repo-'));
    db = openDatabase(join(dir, 'test.db'));
    applyMigrations(db, MIGRATIONS_DIR);
    [1, 2, 3].forEach(insertBin);
  });
  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('保存と取り出しで小数列の桁が変わらない', () => {
    saveMix(
      db,
      header('M1'),
      [row(1, '50.10', '30.0', '150.100'), row(2, null, null, '0.5000')],
      'new',
    );

    const detail = loadMixDetail(db, 'M1');

    expect(detail?.header).toEqual(header('M1'));
    expect(detail?.rows).toEqual([
      row(1, '50.10', '30.0', '150.100'),
      row(2, null, null, '0.5000'),
    ]);
  });

  it('任意項目が空のヘッダも往復できる', () => {
    const sparse = header('M2', {
      nominalName: null,
      nominalStrength: null,
      slumpCm: null,
      maxAggregateMm: null,
      cementType: null,
      volumeFactor: null,
      fineAggregateRatio: null,
      remarks: null,
    });
    saveMix(db, sparse, [], 'new');

    expect(loadMixDetail(db, 'M2')).toEqual({ header: sparse, rows: [] });
  });

  it('存在しない配合は undefined を返す', () => {
    expect(loadMixDetail(db, 'NONE')).toBeUndefined();
  });

  it('更新でヘッダが変わりビン行が入れ替わる', () => {
    saveMix(db, header('M1'), [row(1, '1.0', null, null), row(2, '2.0', null, null)], 'new');

    const changed = saveMix(
      db,
      header('M1', { remarks: '変更' }),
      [row(3, '3.0', null, null)],
      'update',
    );

    expect(changed).toBe(1);
    const detail = loadMixDetail(db, 'M1');
    expect(detail?.header.remarks).toBe('変更');
    expect(detail?.rows).toEqual([row(3, '3.0', null, null)]);
  });

  it('更新対象がなければ 0 を返し、ビン行を触らない', () => {
    saveMix(db, header('M1'), [row(1, '1.0', null, null)], 'new');

    const changed = saveMix(db, header('NONE'), [row(2, '2.0', null, null)], 'update');

    expect(changed).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS c FROM mix_bin_amounts').get()).toEqual({ c: 1 });
    expect(loadMixDetail(db, 'NONE')).toBeUndefined();
  });

  it('全空欄の行もそのまま保存する', () => {
    saveMix(db, header('M1'), [row(1, null, null, null)], 'new');

    expect(loadMixDetail(db, 'M1')?.rows).toEqual([row(1, null, null, null)]);
  });

  it('新規で同じ配合番号は一意制約の例外を投げる', () => {
    saveMix(db, header('M1'), [], 'new');

    expect(() => saveMix(db, header('M1'), [], 'new')).toThrow();
  });

  it('一覧は配合番号順、ビン行はビン番号順', () => {
    saveMix(db, header('B'), [row(3, '3', null, null), row(1, '1', null, null)], 'new');
    saveMix(db, header('A', { nominalName: null }), [], 'new');

    expect(listMixes(db).map((h) => h.mixNo)).toEqual(['A', 'B']);
    expect(loadMixDetail(db, 'B')?.rows.map((r) => r.binNo)).toEqual([1, 3]);
  });

  it('選択肢は呼び方、なければ配合番号をラベルにする', () => {
    saveMix(db, header('B', { nominalName: '呼び方B' }), [], 'new');
    saveMix(db, header('A', { nominalName: null }), [], 'new');

    expect(listMixOptions(db)).toEqual([
      { code: 'A', label: 'A' },
      { code: 'B', label: '呼び方B' },
    ]);
  });

  it('全配合の行を配合番号ごとにまとめて返す(行のない配合は空配列)', () => {
    saveMix(db, header('A'), [row(2, '2.0', null, null), row(1, '1.0', null, null)], 'new');
    saveMix(db, header('B'), [], 'new');

    const details = listMixDetails(db);

    expect([...details.keys()]).toEqual(['A', 'B']);
    expect(details.get('A')?.map((r) => r.binNo)).toEqual([1, 2]);
    expect(details.get('B')).toEqual([]);
  });

  it('削除でヘッダとビン行がなくなる', () => {
    saveMix(db, header('M1'), [row(1, '1.0', null, null)], 'new');
    saveMix(db, header('M2'), [row(1, '1.0', null, null)], 'new');

    deleteMix(db, 'M1');

    expect(loadMixDetail(db, 'M1')).toBeUndefined();
    expect(
      db.prepare("SELECT COUNT(*) AS c FROM mix_bin_amounts WHERE mix_no = 'M1'").get(),
    ).toEqual({ c: 0 });
    expect(loadMixDetail(db, 'M2')?.rows).toHaveLength(1);
  });

  it('使用件数は伝票・予定・配合表単位量の行を数える', () => {
    saveMix(db, header('M1'), [row(1, '1', null, null), row(2, '2', null, null)], 'new');
    insertPlan('M1', 1);
    insertPlan('M1', 2);
    insertTicket('M1', 1);

    expect(countMixUsage(db, 'M1')).toEqual({ tickets: 1, plans: 2, amountRows: 2 });
    expect(countMixUsage(db, 'NONE')).toEqual({ tickets: 0, plans: 0, amountRows: 0 });
  });

  it('伝票での使用有無は予定だけでは真にならない', () => {
    saveMix(db, header('M1'), [], 'new');
    saveMix(db, header('M2'), [], 'new');
    insertPlan('M1', 1);
    insertTicket('M2', 1);

    expect(hasMixUsageByTickets(db, 'M1')).toBe(false);
    expect(hasMixUsageByTickets(db, 'M2')).toBe(true);
  });

  it('ビン行の挿入で失敗すると、呼び出し側のトランザクションがヘッダごと取り消す(新規)', () => {
    expect(() =>
      runInTransaction(db, (tx) =>
        saveMix(tx, header('M1'), [row(1, '1', null, null), row(99, '9', null, null)], 'new'),
      ),
    ).toThrow();

    expect(loadMixDetail(db, 'M1')).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS c FROM mix_bin_amounts').get()).toEqual({ c: 0 });
  });

  it('更新の途中で失敗すると保存前のヘッダとビン行が残る', () => {
    saveMix(db, header('M1'), [row(1, '1.0', null, null)], 'new');
    const before = loadMixDetail(db, 'M1');

    expect(() =>
      runInTransaction(db, (tx) =>
        saveMix(
          tx,
          header('M1', { remarks: '失敗する更新' }),
          [row(2, '2.0', null, null), row(99, '9', null, null)],
          'update',
        ),
      ),
    ).toThrow();

    expect(loadMixDetail(db, 'M1')).toEqual(before);
  });
});
