import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { z } from 'zod';
import type { AppError } from '@/domain/result';
import { toFieldErrors } from '@/domain/validation';
import { ActionFailure, classifyError } from '@/server/actions/classify-error';
import { openDatabase, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import {
  BUSY_MESSAGE,
  UNAVAILABLE_MESSAGE,
  createAction,
  DEFAULT_MESSAGES,
  NotFoundError,
  type ActionDeps,
  type ActionMessages,
  UNEXPECTED_MESSAGE,
  formDataToObject,
} from '@/server/actions/define-action';
import { createLogger, logUnexpected } from '@/server/logging/logger';
import { Writable } from 'node:stream';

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
  let logSpy: Mock<NonNullable<ActionDeps['logUnexpected']>>;
  let revalidateSpy: Mock<NonNullable<ActionDeps['revalidate']>>;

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
    logSpy = vi.fn<NonNullable<ActionDeps['logUnexpected']>>();
    revalidateSpy = vi.fn<NonNullable<ActionDeps['revalidate']>>();
    action = createAction({
      getDb: () => db,
      logUnexpected: logSpy,
      revalidate: revalidateSpy,
    });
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
        logUnexpected: logSpy,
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
  describe('(j) ActionFailure(handler 個別の拒否)', () => {
    const rejectAfterInsert = (appError: AppError, messages?: ActionMessages) =>
      action({
        name: 'rejectOp',
        schema: contractSchema,
        messages,
        revalidate: ['/a'],
        handler: (input, tx) => {
          insertContract(tx, input.code, input.name);
          throw new ActionFailure(appError);
        },
      })(form({ code: 'F1', name: '甲' }));

    it('種別・文言をそのまま返し、変更を取り消し、ログも再取得もしない(既定文言で上書きされない)', async () => {
      const appError: AppError = {
        kind: 'reference',
        message: '予定が 3 件あるため削除できません',
      };
      const result = await rejectAfterInsert(appError, { reference: '上書きされてはならない' });
      expect(result).toEqual({ ok: false, error: appError });
      expect(countContracts()).toBe(0);
      expect(logSpy).not.toHaveBeenCalled();
      expect(revalidateSpy).not.toHaveBeenCalled();
    });

    it('項目別エラー(validation)をそのまま保って返す', async () => {
      const appError: AppError = {
        kind: 'validation',
        fieldErrors: { code: '重複しています', name: '長すぎます' },
      };
      expect(await rejectAfterInsert(appError)).toEqual({ ok: false, error: appError });
      expect(countContracts()).toBe(0);
    });

    it('conflict / not_found の種別も保つ', async () => {
      const conflict: AppError = { kind: 'conflict', message: '契約コードは使用済みです' };
      const notFound: AppError = { kind: 'not_found', message: '対象がありません' };
      expect(await rejectAfterInsert(conflict)).toEqual({ ok: false, error: conflict });
      expect(await rejectAfterInsert(notFound)).toEqual({ ok: false, error: notFound });
    });

    it('クラスが二重になっても name で判定する(appError を持つ name 一致の Error)', () => {
      const appError: AppError = { kind: 'reference', message: '件数付き' };
      const twin = Object.assign(new Error('twin'), { name: 'ActionFailure', appError });
      expect(classifyError(twin, undefined)).toEqual({ error: appError, shouldLog: false });
    });

    it('name だけ一致して appError を持たない Error は想定外として扱う', () => {
      const fake = Object.assign(new Error('fake'), { name: 'ActionFailure' });
      expect(classifyError(fake, undefined)).toMatchObject({
        error: { kind: 'unexpected' },
        shouldLog: true,
      });
    });
  });

  describe('5.2 失敗時の扱いと再取得', () => {
    const DB_PATH_MARK = 'C:\\data\\secret\\app.db';
    const ok0 = (name: string, extra: Partial<Parameters<typeof action>[0]> = {}) =>
      action({ name, schema: z.object({}), handler: () => 1, ...extra });

    it('(a) busy: ロック待ち超過は busy・固定文言で、内部情報なし・ログ記録なし', async () => {
      const other = openDatabase(join(dir, 'app.db'), { busyTimeoutMs: 150 });
      db.exec('BEGIN IMMEDIATE');
      try {
        const run = createAction({
          getDb: () => other,
          logUnexpected: logSpy,
          revalidate: revalidateSpy,
        })({
          name: 'busyOp',
          schema: contractSchema,
          revalidate: ['/contracts'],
          handler: (input, tx) => insertContract(tx, input.code, input.name),
        });
        const result = await run(form({ code: 'B1', name: 'b' }));
        expect(result).toEqual({ ok: false, error: { kind: 'busy', message: BUSY_MESSAGE } });
        expect(JSON.stringify(result)).not.toMatch(/SQLITE|database is locked|app\.db/);
        expect(logSpy).not.toHaveBeenCalled();
        expect(revalidateSpy).not.toHaveBeenCalled();
      } finally {
        db.exec('ROLLBACK');
        other.close();
      }
      expect(countContracts()).toBe(0);
    });

    it('(b) unavailable: 接続不可は固定文言で、ログにリクエスト ID・操作名・スタックが残る', async () => {
      const cause = Object.assign(new Error(`unable to open database file ${DB_PATH_MARK}`), {
        code: 'SQLITE_CANTOPEN',
      });
      const run = createAction({
        getDb: () => {
          throw cause;
        },
        logUnexpected: logSpy,
        revalidate: revalidateSpy,
      })({ name: 'openOp', schema: z.object({}), handler: () => 1 });
      const result = await run(new FormData());
      expect(result).toEqual({
        ok: false,
        error: { kind: 'unavailable', message: UNAVAILABLE_MESSAGE },
      });
      expect(JSON.stringify(result)).not.toContain(DB_PATH_MARK);
      expect(logSpy).toHaveBeenCalledTimes(1);
      const [context, logged] = logSpy.mock.calls[0]!;
      expect(context.operation).toBe('openOp');
      expect(context.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(logged).toBe(cause);
      expect((logged as Error).stack).toContain(DB_PATH_MARK.slice(0, 6));
    });

    it('(c) unexpected: NOT NULL 違反は固定文言で、ログに詳細が渡る', async () => {
      const run = action({
        name: 'nnOp',
        schema: z.object({}),
        handler: (_i, tx) =>
          tx.prepare('INSERT INTO contracts (contract_code) VALUES (NULL)').run(),
      });
      const result = await run(new FormData());
      expect(result).toEqual({
        ok: false,
        error: { kind: 'unexpected', message: UNEXPECTED_MESSAGE },
      });
      expect(JSON.stringify(result)).not.toMatch(/NOT NULL|contracts|SQLITE/);
      expect(logSpy).toHaveBeenCalledTimes(1);
      const [context, logged] = logSpy.mock.calls[0]!;
      expect(context.operation).toBe('nnOp');
      expect(String((logged as Error).message)).toMatch(/NOT NULL/);
    });

    it('conflict/reference/not_found/validation はログに残さない', async () => {
      await register()(form({ code: 'K1', name: '甲' }));
      await register()(form({ code: 'K1', name: '乙' }));
      await register()(form({ code: '', name: '' }));
      await action({
        name: 'nf',
        schema: z.object({}),
        handler: () => {
          throw new NotFoundError();
        },
      })(new FormData());
      expect(logSpy).not.toHaveBeenCalled();
    });

    it('(d) ログ関数が例外を投げても、結果が返る', async () => {
      logSpy.mockImplementation(() => {
        throw new Error('log sink down');
      });
      const run = action({
        name: 'boom',
        schema: z.object({}),
        handler: () => {
          throw new Error('x');
        },
      });
      await expect(run(new FormData())).resolves.toEqual({
        ok: false,
        error: { kind: 'unexpected', message: UNEXPECTED_MESSAGE },
      });
    });

    it('(e) リクエスト ID は呼び出しごとに異なる', async () => {
      const run = action({
        name: 'boom',
        schema: z.object({}),
        handler: () => {
          throw new Error('x');
        },
      });
      await run(new FormData());
      await run(new FormData());
      const ids = logSpy.mock.calls.map(([context]) => context.requestId);
      expect(ids).toHaveLength(2);
      expect(new Set(ids).size).toBe(2);
    });

    describe('(f) revalidate', () => {
      it('成功時に指定パスの数だけ呼ばれる', async () => {
        const result = await ok0('rv', { revalidate: ['/a', '/b'] })(new FormData());
        expect(result.ok).toBe(true);
        expect(revalidateSpy.mock.calls.map(([p]) => p)).toEqual(['/a', '/b']);
      });

      it('指定がなければ呼ばれない', async () => {
        await ok0('rv')(new FormData());
        expect(revalidateSpy).not.toHaveBeenCalled();
      });

      it('失敗のどの種類でも呼ばれない', async () => {
        const paths = ['/a'] as const;
        const failing = (name: string, error: unknown) =>
          action({
            name,
            schema: z.object({}),
            revalidate: paths,
            handler: () => {
              throw error;
            },
          })(new FormData());
        const coded = (code: string) => Object.assign(new Error('e'), { code });
        await failing('nf', new NotFoundError());
        await failing('conflict', coded('SQLITE_CONSTRAINT_UNIQUE'));
        await failing('reference', coded('SQLITE_CONSTRAINT_FOREIGNKEY'));
        await failing('busy', coded('SQLITE_BUSY'));
        await failing('unavailable', coded('SQLITE_CANTOPEN'));
        await failing('unexpected', new Error('x'));
        await action({ name: 'v', schema: contractSchema, revalidate: paths, handler: () => 1 })(
          form({ code: '', name: '' }),
        );
        expect(revalidateSpy).not.toHaveBeenCalled();
      });

      it('再取得が例外を投げても例外は伝播せず、保存済みの成功結果を保ち、ログに残す', async () => {
        revalidateSpy.mockImplementation(() => {
          throw new Error('revalidate down');
        });
        const result = await register()(form({ code: 'R1', name: 'r' }));
        expect(result).toEqual({ ok: true, value: { saved: 'R1' } });
        const run = action({
          name: 'rvFail',
          schema: contractSchema,
          revalidate: ['/c'],
          handler: (input, tx) => insertContract(tx, input.code, input.name),
        });
        await expect(run(form({ code: 'R2', name: 'r' }))).resolves.toMatchObject({ ok: true });
        expect(countContracts()).toBe(2);
        expect(logSpy).toHaveBeenCalledTimes(1);
        expect(logSpy.mock.calls[0]![0].operation).toBe('rvFail');
      });
    });

    it('(g) 実ロガー: 操作名・リクエスト ID・種別・スタックが出て、秘密のキーはマスクされる', async () => {
      let text = '';
      const stdout = new Writable({
        write(chunk: Buffer, _enc, done) {
          text += chunk.toString();
          done();
        },
      });
      const logger = createLogger(
        { databasePath: 'x.db', logDir: null, logLevel: 'info' },
        { stdout },
      );
      const real = createAction({
        getDb: () => db,
        logUnexpected: (context, error) => logUnexpected(context, error, logger),
        revalidate: revalidateSpy,
      });
      const secretError = Object.assign(new TypeError('failed'), { token: 'tok-12345-secret' });
      const result = await real({
        name: 'realLog',
        schema: z.object({}),
        handler: () => {
          throw secretError;
        },
      })(new FormData());
      expect(result).toMatchObject({ ok: false, error: { kind: 'unexpected' } });
      const line = JSON.parse(text.trim().split('\n')[0]!) as {
        operation?: string;
        requestId?: string;
        err?: unknown;
      };
      expect(line.operation).toBe('realLog');
      expect(line.requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(JSON.stringify(line.err)).toContain('TypeError');
      expect(JSON.stringify(line.err)).toContain('stack');
      expect(text).not.toContain('tok-12345-secret');
    });
  });
});
