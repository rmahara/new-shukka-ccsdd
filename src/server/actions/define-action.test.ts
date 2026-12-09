import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { toFieldErrors } from '@/domain/validation';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import {
  createAction,
  DEFAULT_MESSAGES,
  NotFoundError,
  type ActionMessages,
  UNEXPECTED_MESSAGE,
  formDataToObject,
} from '@/server/actions/define-action';

const MIGRATIONS_DIR = resolve(import.meta.dirname, '../../../migrations');

const contractSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, '契約コードを入力してください。')
    .max(5, '契約コードが長すぎます。'),
  name: z.string().min(1, '契約者名を入力してください。'),
});

const form = (entries: Record<string, string>): FormData => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(entries)) fd.append(k, v);
  return fd;
};

describe('defineAction(共通ラッパー)', () => {
  let dir: string;
  let db: Db;
  let action: ReturnType<typeof createAction>;

  const countContracts = (): number =>
    (db.prepare('SELECT COUNT(*) AS c FROM contracts').get() as { c: number }).c;
  const insertContract = (tx: Db, code: string, name: string): void => {
    tx.prepare('INSERT INTO contracts (contract_code, contractor_name) VALUES (?, ?)').run(
      code,
      name,
    );
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shukka-action-'));
    db = openDatabase(join(dir, 'app.db'));
    applyMigrations(db, MIGRATIONS_DIR);
    action = createAction({ getDb: () => db });
  });
  afterEach(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  const register = (messages?: ActionMessages) =>
    action({
      name: 'registerContract',
      schema: contractSchema,
      messages,
      handler: (input, tx) => {
        insertContract(tx, input.code, input.name);
        return { saved: input.code };
      },
    });

  it('(a) 正常: handler が実行されコミットされ、値が返る', async () => {
    const result = await register()(form({ code: ' K1 ', name: '甲' }));
    expect(result).toEqual({ ok: true, value: { saved: 'K1' } });
    expect(countContracts()).toBe(1);
  });

  it('(b) 検証失敗: handler を呼ばず validation と項目別エラーを返す', async () => {
    const handler = vi.fn();
    const run = action({ name: 'x', schema: contractSchema, handler });
    const fd = form({ code: '', name: '' });
    const result = await run(fd);
    const expected = toFieldErrors(contractSchema.safeParse({ code: '', name: '' }).error!);
    expect(result).toEqual({ ok: false, error: { kind: 'validation', fieldErrors: expected } });
    expect(Object.keys(expected)).toEqual(['code', 'name']);
    expect(handler).not.toHaveBeenCalled();
    expect(countContracts()).toBe(0);
  });

  it('(c) 重複: conflict を既定文言で返し、messages で上書きできる', async () => {
    await register()(form({ code: 'K1', name: '甲' }));
    const dup = await register()(form({ code: 'K1', name: '乙' }));
    expect(dup).toEqual({
      ok: false,
      error: { kind: 'conflict', message: 'すでに登録されています' },
    });
    const custom = await register({ conflict: '契約コードは使用済みです' })(
      form({ code: 'K1', name: '乙' }),
    );
    expect(custom).toEqual({
      ok: false,
      error: { kind: 'conflict', message: '契約コードは使用済みです' },
    });
    expect(DEFAULT_MESSAGES.conflict).toBe('すでに登録されています');
  });

  describe('(d) 参照', () => {
    const insertAmount = (mixNo: string) =>
      action({
        name: 'insertAmount',
        schema: z.object({ mixNo: z.string() }),
        messages: undefined,
        handler: (input, tx) =>
          tx.prepare('INSERT INTO mix_bin_amounts (mix_no, bin_no) VALUES (?, 1)').run(input.mixNo)
            .changes,
      })(form({ mixNo }));

    it('存在しない親の挿入は reference(既定文言)になる', async () => {
      const result = await insertAmount('NOPE');
      expect(result).toEqual({
        ok: false,
        error: { kind: 'reference', message: '関連するデータがあるため操作できません' },
      });
    });

    it('子がある親の削除は reference になり、messages で上書きできる', async () => {
      db.exec(`INSERT INTO mixes (mix_no) VALUES ('M1');
               INSERT INTO bins (bin_no, material_kind) VALUES (1, 1);
               INSERT INTO mix_bin_amounts (mix_no, bin_no) VALUES ('M1', 1);`);
      const del = (messages?: { reference?: string }) =>
        action({
          name: 'deleteMix',
          schema: z.object({ mixNo: z.string() }),
          messages,
          handler: (input, tx) =>
            tx.prepare('DELETE FROM mixes WHERE mix_no = ?').run(input.mixNo).changes,
        })(form({ mixNo: 'M1' }));
      expect(await del()).toEqual({
        ok: false,
        error: { kind: 'reference', message: '関連するデータがあるため操作できません' },
      });
      expect(await del({ reference: '使用中です' })).toEqual({
        ok: false,
        error: { kind: 'reference', message: '使用中です' },
      });
      expect(db.prepare('SELECT COUNT(*) AS c FROM mixes').get()).toEqual({ c: 1 });
    });
  });

  it('(e) 削除済み: NotFoundError は not_found(既定+上書き)になり変更は取り消される', async () => {
    const run = (messages?: { not_found?: string }) =>
      action({
        name: 'updateContract',
        schema: contractSchema,
        messages,
        handler: (input, tx) => {
          insertContract(tx, 'TMP', 'temp');
          const changes = tx
            .prepare('UPDATE contracts SET contractor_name = ? WHERE contract_code = ?')
            .run(input.name, input.code).changes;
          if (changes === 0) throw new NotFoundError('gone');
          return changes;
        },
      })(form({ code: 'K9', name: '丙' }));
    expect(await run()).toEqual({
      ok: false,
      error: { kind: 'not_found', message: 'ほかの利用者が削除した可能性があります' },
    });
    expect(await run({ not_found: '削除済みです' })).toEqual({
      ok: false,
      error: { kind: 'not_found', message: '削除済みです' },
    });
    expect(countContracts()).toBe(0);
  });

  it('(f) 複数文の途中で例外が起きると全体がロールバックされる', async () => {
    const run = action({
      name: 'multi',
      schema: contractSchema,
      handler: (input, tx) => {
        insertContract(tx, 'A1', 'a');
        insertContract(tx, 'A2', 'b');
        insertContract(tx, input.code, input.name);
        insertContract(tx, 'A1', 'dup');
      },
    });
    const result = await run(form({ code: 'A3', name: 'c' }));
    expect(result.ok).toBe(false);
    expect(countContracts()).toBe(0);
  });

  describe('(g) 例外は呼び出し元に伝播しない', () => {
    it('想定外の例外は unexpected の固定文言になり、内部情報を含まない', async () => {
      const run = action({
        name: 'boom',
        schema: z.object({}),
        handler: () => {
          throw new Error('SELECT secret FROM C:\\data\\app.db');
        },
      });
      const promise = run(new FormData());
      await expect(promise).resolves.toEqual({
        ok: false,
        error: { kind: 'unexpected', message: UNEXPECTED_MESSAGE },
      });
    });

    it('Error 以外の throw・NOT NULL 違反・DB 取得失敗も結果で返る', async () => {
      const thrower = action({
        name: 'str',
        schema: z.object({}),
        handler: () => {
          throw 'text';
        },
      });
      await expect(thrower(new FormData())).resolves.toMatchObject({ ok: false });
      const notNull = action({
        name: 'nn',
        schema: z.object({}),
        handler: (_i, tx) =>
          tx.prepare('INSERT INTO contracts (contract_code) VALUES (NULL)').run(),
      });
      await expect(notNull(new FormData())).resolves.toMatchObject({
        ok: false,
        error: { kind: 'unexpected' },
      });
      const noDb = createAction({
        getDb: () => {
          throw new Error('設定が不正です C:\\secret');
        },
      })({ name: 'nodb', schema: z.object({}), handler: () => 1 });
      await expect(noDb(new FormData())).resolves.toEqual({
        ok: false,
        error: { kind: 'unexpected', message: UNEXPECTED_MESSAGE },
      });
    });

    it('スキーマの検証自体が例外を投げても結果で返る', async () => {
      const bad = z.string().transform(() => {
        throw new Error('x');
      });
      const run = action({ name: 'bad', schema: z.object({ a: bad }), handler: () => 1 });
      await expect(run(form({ a: 'v' }))).resolves.toMatchObject({
        ok: false,
        error: { kind: 'unexpected' },
      });
    });
  });

  describe('(h) FormData の変換', () => {
    it('文字列値・空フォーム', () => {
      expect(formDataToObject(form({ a: '1', b: '' }))).toEqual({ a: '1', b: '' });
      expect(formDataToObject(new FormData())).toEqual({});
    });
    it('同名キーが複数あれば配列にする', () => {
      const fd = new FormData();
      fd.append('k', 'x');
      fd.append('k', 'y');
      fd.append('s', 'only');
      expect(formDataToObject(fd)).toEqual({ k: ['x', 'y'], s: 'only' });
    });
    it('File 値はそのまま渡し、文字列スキーマでは検証エラーになる', async () => {
      const fd = new FormData();
      fd.append('code', new File(['x'], 'a.txt'));
      fd.append('name', 'n');
      expect(formDataToObject(fd).code).toBeInstanceOf(File);
      const result = await register()(fd);
      expect(result).toMatchObject({ ok: false, error: { kind: 'validation' } });
      expect(countContracts()).toBe(0);
    });
    it('__proto__ キーでもプロトタイプを汚染しない', () => {
      const fd = new FormData();
      fd.append('__proto__', 'x');
      const obj = formDataToObject(fd);
      expect(Object.getPrototypeOf(obj)).toBe(Object.prototype);
      expect(Object.hasOwn(obj, '__proto__')).toBe(true);
    });
  });

  it('(i) handler が Promise を返すと型エラーになり、実行時は unexpected になる', async () => {
    const run = action({
      name: 'async',
      schema: z.object({}),
      // @ts-expect-error Promise を返す handler は型で拒否される
      handler: (_i, tx) => {
        insertContract(tx, 'P1', 'p');
        return Promise.resolve(1);
      },
    });
    await expect(run(new FormData())).resolves.toEqual({
      ok: false,
      error: { kind: 'unexpected', message: UNEXPECTED_MESSAGE },
    });
    expect(countContracts()).toBe(0);
  });
});
