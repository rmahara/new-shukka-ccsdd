import { describe, expect, test } from 'vitest';
import type { AppError, Result } from '@/domain/result';
import {
  createInitialEditorState,
  editorReducer,
  isKeyLocked,
  type EditorAction,
  type EditorState,
} from './editor-reducer';

interface Row {
  readonly code: string;
  readonly name: string;
}
type State = EditorState<string, Row>;
type Action = EditorAction<string, Row>;

const BLANK: Row = { code: '', name: '' };
const KEY_FIELDS: readonly (keyof Row & string)[] = ['code'];
const keyOf = (row: Row): string => row.code;

function freeze<T extends object>(value: T): T {
  return Object.freeze(value);
}

function initial(): State {
  return freeze(createInitialEditorState<string, Row>(freeze({ ...BLANK })));
}

function run(state: State, action: Action): State {
  return editorReducer(state, action);
}

function selected(row: Row = { code: 'A1', name: '東京' }): State {
  return run(initial(), { type: 'selectRow', key: row.code, values: freeze({ ...row }) });
}

function applyResult(
  state: State,
  operation: 'register' | 'delete',
  result: Result<unknown>,
): State {
  return run(state, {
    type: 'applyResult',
    operation,
    result,
    successMessage: '完了しました。',
    initialValues: freeze({ ...BLANK }),
    keyOf,
  });
}

type MessageError = Exclude<AppError, { kind: 'validation' }>;

const fail = (error: AppError): Result<unknown> => ({ ok: false, error });

describe('editorReducer: 行の選択・新規・キー固定', () => {
  test('行を選ぶと update になり、値・選択キーが行の内容になる(7.2)', () => {
    const state = selected();

    expect(state.mode).toBe('update');
    expect(state.selectedKey).toBe('A1');
    expect(state.values).toEqual({ code: 'A1', name: '東京' });
    expect(isKeyLocked(state)).toBe(true);
  });

  test('行を選ぶと項目別エラー・通知・確認待ちがクリアされる', () => {
    const dirty: State = {
      ...initial(),
      fieldErrors: { code: 'エラー' },
      notice: { kind: 'error', message: 'x', reason: 'conflict' },
      pendingConfirm: 'register',
    };

    const state = run(dirty, {
      type: 'selectRow',
      key: 'B2',
      values: { code: 'B2', name: '大阪' },
    });

    expect(state.fieldErrors).toEqual({});
    expect(state.notice).toBeNull();
    expect(state.pendingConfirm).toBeNull();
  });

  test('「新規」で new・初期値・選択キー null・エラーと通知がクリアされる(7.3)', () => {
    const dirty: State = {
      ...selected(),
      fieldErrors: { code: 'エラー' },
      notice: { kind: 'success', message: 'ok' },
      pendingConfirm: 'delete',
    };

    const state = run(dirty, { type: 'newEntry', values: freeze({ ...BLANK }) });

    expect(state).toEqual({
      mode: 'new',
      selectedKey: null,
      values: BLANK,
      fieldErrors: {},
      pendingConfirm: null,
      notice: null,
      isSubmitting: false,
    });
    expect(isKeyLocked(state)).toBe(false);
  });

  test('new ではキー項目を変更できる', () => {
    const state = run(initial(), {
      type: 'changeValue',
      field: 'code',
      value: 'Z9',
      keyFields: KEY_FIELDS,
    });

    expect(state.values.code).toBe('Z9');
  });

  test('update ではキー項目の変更を無視する(7.4)', () => {
    const before = selected();

    const after = run(before, {
      type: 'changeValue',
      field: 'code',
      value: 'Z9',
      keyFields: KEY_FIELDS,
    });

    expect(after).toBe(before);
    expect(after.values.code).toBe('A1');
  });

  test('update でも非キー項目は変更でき、元の状態は変わらない', () => {
    const before = selected();

    const after = run(before, {
      type: 'changeValue',
      field: 'name',
      value: '横浜',
      keyFields: KEY_FIELDS,
    });

    expect(after.values).toEqual({ code: 'A1', name: '横浜' });
    expect(before.values.name).toBe('東京');
  });
});

describe('editorReducer: 確認待ち', () => {
  test('登録の要求で pendingConfirm が register になる', () => {
    expect(run(initial(), { type: 'requestRegister' }).pendingConfirm).toBe('register');
  });

  test('update で選択中なら削除の要求で pendingConfirm が delete になる', () => {
    expect(run(selected(), { type: 'requestDelete' }).pendingConfirm).toBe('delete');
  });

  test('new での削除要求は無視する', () => {
    const before = initial();

    expect(run(before, { type: 'requestDelete' })).toBe(before);
  });

  test('cancelConfirm で pendingConfirm がクリアされる', () => {
    const state = run(run(initial(), { type: 'requestRegister' }), { type: 'cancelConfirm' });

    expect(state.pendingConfirm).toBeNull();
  });
});

describe('editorReducer: 結果の反映(7.6, 7.7, 7.12)', () => {
  const inputs = { code: 'A1', name: '入力中' };
  const editing = (): State => ({
    ...selected(),
    values: freeze({ ...inputs }),
    pendingConfirm: 'register',
    isSubmitting: true,
  });

  test.each<[string, MessageError]>([
    ['conflict', { kind: 'conflict', message: 'すでに登録されています。' }],
    ['not_found', { kind: 'not_found', message: 'ほかの利用者が削除した可能性があります。' }],
    ['reference', { kind: 'reference', message: '使用中のため削除できません。' }],
    ['busy', { kind: 'busy', message: '混み合っています。' }],
    ['unavailable', { kind: 'unavailable', message: '接続できません。' }],
    ['unexpected', { kind: 'unexpected', message: '処理に失敗しました。' }],
  ])('%s は error の通知になり、入力値を保持して確認待ちと実行中を解く', (_name, error) => {
    const state = applyResult(editing(), 'register', fail(error));

    expect(state.notice).toEqual({ kind: 'error', message: error.message, reason: error.kind });
    expect(state.values).toEqual(inputs);
    expect(state.mode).toBe('update');
    expect(state.pendingConfirm).toBeNull();
    expect(state.isSubmitting).toBe(false);
  });

  test('validation は fieldErrors に設定し、入力値を保持し、通知を消す', () => {
    const withNotice: State = { ...editing(), notice: { kind: 'success', message: '前回' } };

    const state = applyResult(
      withNotice,
      'register',
      fail({ kind: 'validation', fieldErrors: { name: '必須です。' } }),
    );

    expect(state.fieldErrors).toEqual({ name: '必須です。' });
    expect(state.values).toEqual(inputs);
    expect(state.notice).toBeNull();
  });

  test('更新の成功は success の通知を出し、update のまま入力値を保持する', () => {
    const state = applyResult({ ...editing(), fieldErrors: { name: '古いエラー' } }, 'register', {
      ok: true,
      value: null,
    });

    expect(state.notice).toEqual({ kind: 'success', message: '完了しました。' });
    expect(state.mode).toBe('update');
    expect(state.values).toEqual(inputs);
    expect(state.fieldErrors).toEqual({});
    expect(state.isSubmitting).toBe(false);
  });

  test('新規登録の成功は update になり、選択キーが登録したキーになる', () => {
    const newState: State = {
      ...initial(),
      values: freeze({ code: 'N1', name: '新規' }),
      isSubmitting: true,
    };

    const state = applyResult(newState, 'register', { ok: true, value: null });

    expect(state.mode).toBe('update');
    expect(state.selectedKey).toBe('N1');
    expect(state.values).toEqual({ code: 'N1', name: '新規' });
    expect(state.notice?.kind).toBe('success');
  });

  test('削除の成功は new に戻して入力を初期化し、success の通知を出す', () => {
    const state = applyResult({ ...editing(), pendingConfirm: 'delete' }, 'delete', {
      ok: true,
      value: null,
    });

    expect(state).toEqual({
      mode: 'new',
      selectedKey: null,
      values: BLANK,
      fieldErrors: {},
      pendingConfirm: null,
      notice: { kind: 'success', message: '完了しました。' },
      isSubmitting: false,
    });
  });

  test('削除の失敗(not_found)では選択と入力を保持する', () => {
    const state = applyResult(
      { ...editing(), pendingConfirm: 'delete' },
      'delete',
      fail({ kind: 'not_found', message: '削除済みです。' }),
    );

    expect(state.mode).toBe('update');
    expect(state.selectedKey).toBe('A1');
    expect(state.values).toEqual(inputs);
  });
});

describe('editorReducer: 実行中', () => {
  const submitting = (): State =>
    run(run(selected(), { type: 'requestRegister' }), { type: 'submitStart' });

  test('submitStart で確認待ちが解け、実行中になる', () => {
    const state = submitting();

    expect(state.isSubmitting).toBe(true);
    expect(state.pendingConfirm).toBeNull();
  });

  test('実行中は選択・新規・入力・確認要求を無視する', () => {
    const before = submitting();
    const actions: Action[] = [
      { type: 'selectRow', key: 'B2', values: { code: 'B2', name: 'x' } },
      { type: 'newEntry', values: BLANK },
      { type: 'changeValue', field: 'name', value: 'y', keyFields: KEY_FIELDS },
      { type: 'requestRegister' },
      { type: 'requestDelete' },
    ];

    for (const action of actions) {
      expect(run(before, action)).toBe(before);
    }
  });
});

describe('editorReducer: 不変更新', () => {
  test('凍結した状態に対して全アクションが例外なく動く', () => {
    const base = freeze({ ...selected() });
    const actions: Action[] = [
      { type: 'selectRow', key: 'B2', values: freeze({ code: 'B2', name: 'x' }) },
      { type: 'newEntry', values: freeze({ ...BLANK }) },
      { type: 'changeValue', field: 'name', value: 'y', keyFields: KEY_FIELDS },
      { type: 'requestRegister' },
      { type: 'requestDelete' },
      { type: 'cancelConfirm' },
      { type: 'submitStart' },
    ];

    for (const action of actions) {
      expect(() => run(base, action)).not.toThrow();
    }
    expect(() =>
      applyResult(freeze({ ...base, isSubmitting: true }), 'register', { ok: true, value: null }),
    ).not.toThrow();
    expect(base.values).toEqual({ code: 'A1', name: '東京' });
  });
});
