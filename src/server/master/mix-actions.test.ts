import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { BinRow } from '@/domain/master/bin';
import { masterMessages } from '@/domain/master/messages';
import type { MixRowInput } from '@/domain/master/mix-rows';
import type { ActionDeps } from '@/server/actions/define-action';
import { insertBin } from '@/server/db/bins-repo';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { listMixes, loadMixDetail } from '@/server/db/mixes-repo';
import { createMixActions, mixActions } from '@/server/master/mix-actions';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');
const REVALIDATE_PATH = '/master/mixes';

const bin = (binNo: number, materialKind: number, weighDecimals: number, isActive = true): BinRow =>
  ({
    binNo,
    materialKind,
    materialName: `材料${binNo}`,
    weighDecimals,
    isActive,
    binSymbol: `B${binNo}`,
  }) as BinRow;

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

const r = (binNo: number, inputAmount = '', ratio = '', unitAmount = ''): MixRowInput => ({
  binNo,
  inputAmount,
  ratio,
  unitAmount,
});

/** 反映済みの行: セメント 8、細骨材 4・5(総量 100.3 を 50:50 → 50.2 / 50.1。8.8)。 */
const reflectedRows = (): MixRowInput[] => [
  r(8, '302', '', '302'),
  r(4, '100.3', '50', '50.2'),
  r(5, '', '50', '50.1'),
];

const entries = (
  rows: readonly MixRowInput[] | string,
  overrides: Record<string, string> = {},
): Record<string, string> => ({
  mode: 'new',
  mixNo: 'M1',
  nominalName: '24-18-20',
  nominalStrength: '24',
  slumpCm: '18',
  maxAggregateMm: '20',
  cementType: '',
  volumeFactor: '1.015',
  fineAggregateRatio: '',
  remarks: '',
  rows: typeof rows === 'string' ? rows : JSON.stringify(rows),
  ...overrides,
});

describe('配合の登録の処理', () => {
  let dir: string;
  let db: Db;
  let revalidateSpy: Mock<NonNullable<ActionDeps['revalidate']>>;
  let actions: ReturnType<typeof createMixActions>;

  const send = (rows: readonly MixRowInput[] | string, overrides: Record<string, string> = {}) =>
    actions.register(form(entries(rows, overrides)));
  const savedRows = () => loadMixDetail(db, 'M1')?.rows.map((x) => x.binNo);
  const insertTicket = (mixNo: string): void => {
    db.prepare(
      'INSERT INTO shipment_plans (ship_date, ship_no, branch_no, mix_no) VALUES (?, 1, 1, ?)',
    ).run('2026-12-10', mixNo);
    db.prepare(
      'INSERT INTO shipment_tickets (ship_date, ship_no, branch_no, ticket_seq, mix_no) VALUES (?, 1, 1, 1, ?)',
    ).run('2026-12-10', mixNo);
  };
  const expectValidation = (result: Awaited<ReturnType<typeof send>>): Record<string, string> => {
    expect(result.ok).toBe(false);
    if (result.ok || result.error.kind !== 'validation') throw new Error('validation 期待');
    expect(revalidateSpy).not.toHaveBeenCalled();
    return { ...result.error.fieldErrors };
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-mix-actions-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
    [bin(8, 1, 0), bin(4, 4, 1), bin(5, 4, 1), bin(6, 4, 1, false)].forEach((b) =>
      insertBin(db, b),
    );
    revalidateSpy = vi.fn<NonNullable<ActionDeps['revalidate']>>();
    actions = createMixActions({
      getDb: () => db,
      logUnexpected: vi.fn(),
      revalidate: revalidateSpy,
    });
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  it('既定の実体が公開されている', () => {
    expect(typeof mixActions.register).toBe('function');
    expect(typeof mixActions.remove).toBe('function');
  });

  describe('新規・更新と存在確認', () => {
    it('新規で保存し、ヘッダとビン行を書いて再取得を要求する(9.1)', async () => {
      const result = await send(reflectedRows());
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.value.header.mixNo).toBe('M1');
      expect(loadMixDetail(db, 'M1')?.rows).toEqual([
        { binNo: 4, inputAmount: '100.3', ratio: '50', unitAmount: '50.2' },
        { binNo: 5, inputAmount: null, ratio: '50', unitAmount: '50.1' },
        { binNo: 8, inputAmount: '302', ratio: null, unitAmount: '302' },
      ]);
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('配合番号の重複は conflict で拒否し、既存の配合は変わらない(6.5)', async () => {
      await send(reflectedRows());
      revalidateSpy.mockClear();
      const before = loadMixDetail(db, 'M1');
      const result = await send([], { nominalName: '別' });
      expect(result).toEqual({
        ok: false,
        error: { kind: 'conflict', message: masterMessages.mixDuplicate },
      });
      expect(loadMixDetail(db, 'M1')).toEqual(before);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('更新で対象がなければ not_found(11.3)', async () => {
      const result = await send([], { mode: 'update' });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe('not_found');
      expect(listMixes(db)).toHaveLength(0);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('更新でヘッダとビン行が入れ替わる(9.1)', async () => {
      await send(reflectedRows());
      const result = await send([r(8, '300', '', '300')], {
        mode: 'update',
        nominalName: '更新後',
      });
      expect(result.ok).toBe(true);
      const detail = loadMixDetail(db, 'M1');
      expect(detail?.header.nominalName).toBe('更新後');
      expect(detail?.rows).toEqual([
        { binNo: 8, inputAmount: '300', ratio: null, unitAmount: '300' },
      ]);
    });
  });

  describe('行の取り除き', () => {
    it('全空欄の行は保存しない(9.2)', async () => {
      const result = await send([...reflectedRows(), r(6)]);
      expect(result.ok).toBe(true);
      expect(savedRows()).toEqual([4, 5, 8]);
      const only = await send([r(8)], { mode: 'update' });
      expect(only.ok).toBe(true);
      expect(savedRows()).toEqual([]);
    });

    it('未使用ビンの行は、送られても保存済みでも登録で取り除く(9.3)', async () => {
      await send(reflectedRows());
      db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no, unit_amount) VALUES (?, 6, ?)').run(
        'M1',
        '9',
      );
      expect(savedRows()).toEqual([4, 5, 6, 8]);
      const sent = await send([...reflectedRows(), r(6, '', '', '9')], { mode: 'update' });
      expect(sent.ok).toBe(true);
      expect(savedRows()).toEqual([4, 5, 8]);
    });
  });

  describe('反映済みの確認', () => {
    it('入力単位量があるのに配合表単位量が空欄なら拒否する(9.4)', async () => {
      const errors = expectValidation(await send([r(8, '302', '', '')]));
      expect(errors).toEqual({ reflect: masterMessages.reflectRequired });
      expect(listMixes(db)).toHaveLength(0);
    });

    it('反映後に入力を変更して不一致なら拒否し、保存済みは変わらない(9.4)', async () => {
      await send(reflectedRows());
      revalidateSpy.mockClear();
      const before = loadMixDetail(db, 'M1');
      const changed = [r(8, '302', '', '302'), r(4, '200', '50', '50.2'), r(5, '', '50', '50.1')];
      const errors = expectValidation(await send(changed, { mode: 'update' }));
      expect(errors).toEqual({ reflect: masterMessages.reflectRequired });
      expect(loadMixDetail(db, 'M1')).toEqual(before);
    });

    it('入力単位量・配合表単位量とも全空欄なら反映なしで通る(9.5)', async () => {
      const result = await send([r(8, '', '', ''), r(4, '', '', '')]);
      expect(result.ok).toBe(true);
      expect(savedRows()).toEqual([]);
    });

    it('保存済みと同一内容の再登録は一致確認を省いて通る(9.6)', async () => {
      // 保存済みを一致しない値で直接用意する(再計算すると不一致になる内容)
      db.prepare('INSERT INTO mixes (mix_no, nominal_name, volume_factor) VALUES (?, ?, ?)').run(
        'M1',
        'x',
        '1.015',
      );
      db.prepare(
        'INSERT INTO mix_bin_amounts (mix_no, bin_no, input_amount, unit_amount) VALUES (?, 8, ?, ?)',
      ).run('M1', '302', '999');
      const result = await send([r(8, '302', '', '999')], { mode: 'update' });
      expect(result.ok).toBe(true);
    });

    it('8.8: 最後のビンの桁増え(50.2 / 50.1)をそのまま登録できる', async () => {
      const result = await send([r(4, '100.3', '50', '50.2'), r(5, '', '50', '50.1')]);
      expect(result.ok).toBe(true);
    });

    it('比率合計が 100 でなければ ratioTotal の項目エラーで返す', async () => {
      const errors = expectValidation(await send([r(4, '100', '50', '50'), r(5, '', '40', '40')]));
      expect(Object.keys(errors)).toEqual(['ratioTotal.4']);
    });

    it('行の項目の誤りは行ごとの項目エラーで返す(7.5)', async () => {
      const errors = expectValidation(await send([r(4, 'abc', '', '')]));
      expect(Object.keys(errors)).toEqual(['4.inputAmount']);
    });

    it('ビン一覧にないビン番号の行は拒否する', async () => {
      const errors = expectValidation(await send([r(99, '1', '', '1')]));
      expect(Object.keys(errors)).toEqual(['99.binNo']);
    });
  });

  describe('rows の JSON', () => {
    it.each([
      ['不正な JSON', '{not json'],
      ['空文字', ''],
      ['配列でない', '{"binNo":1}'],
      ['要素の型が違う', '[{"binNo":"4","inputAmount":"","ratio":"","unitAmount":""}]'],
      ['項目が足りない', '[{"binNo":4}]'],
    ])('%s は rows の validation エラーにする', async (_name, rows) => {
      const errors = expectValidation(await send(rows));
      expect(Object.keys(errors)).toEqual(['rows']);
      expect(listMixes(db)).toHaveLength(0);
    });

    it('ヘッダの誤りも項目別に返す(6)', async () => {
      const errors = expectValidation(await send([], { mixNo: '', nominalName: '' }));
      expect(Object.keys(errors).sort()).toEqual(['mixNo', 'nominalName']);
    });
  });

  describe('HG-10: 実績で使われている配合の空欄化(9.7)', () => {
    beforeEach(async () => {
      await send(reflectedRows());
      revalidateSpy.mockClear();
    });
    it('伝票で使われていれば、保存済みの配合表単位量を空欄にする行を拒否する', async () => {
      insertTicket('M1');
      const before = loadMixDetail(db, 'M1');
      // ビン 5 を行ごと落とす(比率も落ちるので合計が崩れないようビン 4 を 100% にする)
      const rows = [r(8, '302', '', '302'), r(4, '100.3', '100', '100.3')];
      const errors = expectValidation(await send(rows, { mode: 'update' }));
      expect(errors).toEqual({ '5.unitAmount': masterMessages.mixBlankBlocked('ビン5') });
      expect(loadMixDetail(db, 'M1')).toEqual(before);
    });

    it('伝票で使われていなければ許可する', async () => {
      const rows = [r(8, '302', '', '302'), r(4, '100.3', '100', '100.3')];
      const result = await send(rows, { mode: 'update' });
      expect(result.ok).toBe(true);
      expect(savedRows()).toEqual([4, 8]);
    });

    it('伝票で使われていれば、未使用ビンに保存済みの配合表単位量も黙って消さず拒否する', async () => {
      db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no, unit_amount) VALUES (?, 6, ?)').run(
        'M1',
        '9',
      );
      insertTicket('M1');
      const before = loadMixDetail(db, 'M1');
      const errors = expectValidation(await send(reflectedRows(), { mode: 'update' }));
      expect(errors).toEqual({ '6.unitAmount': masterMessages.mixBlankBlocked('ビン6') });
      expect(loadMixDetail(db, 'M1')).toEqual(before);
    });

    it('伝票で使われていなければ、未使用ビンの保存済みの行は許可されて取り除かれる(9.3)', async () => {
      db.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no, unit_amount) VALUES (?, 6, ?)').run(
        'M1',
        '9',
      );
      const result = await send(reflectedRows(), { mode: 'update' });
      expect(result.ok).toBe(true);
      expect(savedRows()).toEqual([4, 5, 8]);
    });

    it('使われていても、値を変えず空欄にしない更新は通る', async () => {
      insertTicket('M1');
      const result = await send(reflectedRows(), { mode: 'update', remarks: '変更' });
      expect(result.ok).toBe(true);
    });
  });

  describe('配合の削除(10.2, 10.3, 10.4, 11.3)', () => {
    const planOnly = (mixNo: string, shipNo = 1): void => {
      db.prepare(
        'INSERT INTO shipment_plans (ship_date, ship_no, branch_no, mix_no) VALUES (?, ?, 1, ?)',
      ).run('2026-12-10', shipNo, mixNo);
    };
    const remove = (mixNo: string) => actions.remove(form({ mixNo }));
    const rowCount = (): unknown => db.prepare('SELECT COUNT(*) AS c FROM mix_bin_amounts').get();

    beforeEach(async () => {
      await send(reflectedRows());
      revalidateSpy.mockClear();
    });

    it('未使用ならヘッダとビン行をすべて削除し、再取得を要求する(10.3, 10.4)', async () => {
      const result = await remove('M1');
      expect(result).toEqual({ ok: true, value: null });
      expect(listMixes(db)).toHaveLength(0);
      expect(rowCount()).toEqual({ c: 0 });
      expect(revalidateSpy).toHaveBeenCalledWith(REVALIDATE_PATH);
    });

    it('予定で使われていれば件数付きで拒否し、配合もビン行も残る(10.2)', async () => {
      planOnly('M1');
      const result = await remove('M1');
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.mixDeleteBlocked(1, 0) },
      });
      expect(savedRows()).toEqual([4, 5, 8]);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('伝票で使われていれば(伝票は予定に紐づく)件数付きで拒否し、配合もビン行も残る(10.2)', async () => {
      insertTicket('M1');
      const result = await remove('M1');
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.mixDeleteBlocked(1, 1) },
      });
      expect(savedRows()).toEqual([4, 5, 8]);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('予定と伝票の両方で使われていれば両方の件数を示す(10.2)', async () => {
      insertTicket('M1');
      planOnly('M1', 2);
      const result = await remove('M1');
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: masterMessages.mixDeleteBlocked(2, 1) },
      });
      expect(savedRows()).toEqual([4, 5, 8]);
    });

    it('存在しない配合は not_found(11.3)', async () => {
      const result = await remove('NONE');
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe('not_found');
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it.each([
      ['空', ''],
      ['長すぎる', '12345678901'],
    ])('配合番号が不正(%s)なら validation', async (_name, mixNo) => {
      const result = await remove(mixNo);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe('validation');
      expect(savedRows()).toEqual([4, 5, 8]);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('ヘッダの削除が失敗したら、ビン行も保存前のまま(10.3)', async () => {
      db.exec(
        "CREATE TRIGGER fail_mix_delete BEFORE DELETE ON mixes BEGIN SELECT RAISE(ABORT, 'boom'); END",
      );
      const before = loadMixDetail(db, 'M1');
      const result = await remove('M1');
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe('unexpected');
      expect(loadMixDetail(db, 'M1')).toEqual(before);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });
  });

  describe('保存の途中の失敗(9.8, 9.9)', () => {
    const failOnBin = (binNo: number, body: string): void => {
      db.exec(
        `CREATE TRIGGER fail_mix_row BEFORE INSERT ON mix_bin_amounts WHEN NEW.bin_no = ${binNo} BEGIN ${body} END`,
      );
    };

    it('新規でビン行の挿入が失敗したら、ヘッダも残らない', async () => {
      failOnBin(5, "SELECT RAISE(ABORT, 'boom');");
      const result = await send(reflectedRows());
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe('unexpected');
      expect(listMixes(db)).toHaveLength(0);
      expect(db.prepare('SELECT COUNT(*) AS c FROM mix_bin_amounts').get()).toEqual({ c: 0 });
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('更新でビン行の挿入が失敗したら、ヘッダも古いビン行も保存前のまま', async () => {
      await send(reflectedRows());
      revalidateSpy.mockClear();
      const before = loadMixDetail(db, 'M1');
      failOnBin(5, "SELECT RAISE(ABORT, 'boom');");
      const rows = [r(8, '300', '', '300'), r(4, '100.3', '50', '50.2'), r(5, '', '50', '50.1')];
      const result = await send(rows, { mode: 'update', nominalName: '更新後' });
      expect(result.ok).toBe(false);
      expect(loadMixDetail(db, 'M1')).toEqual(before);
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('検査をすり抜けた一意制約違反は conflict に分類され、全体が取り消される', async () => {
      failOnBin(5, 'INSERT INTO bins (bin_no, material_kind) VALUES (8, 1);');
      const result = await send(reflectedRows());
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.kind).toBe('conflict');
      expect(listMixes(db)).toHaveLength(0);
    });
  });
});
