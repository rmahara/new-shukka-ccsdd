import { act, renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import type { Result } from '@/domain/result';
import { useEditorState, type EditorProps } from './useEditorState';

interface Row {
  readonly code: string;
  readonly name: string;
}

const BLANK: Row = { code: '', name: '' };
const TOKYO: Row = { code: 'A1', name: '東京' };
const OSAKA: Row = { code: 'B2', name: '大阪' };
const ROWS: readonly Row[] = [TOKYO, OSAKA];
const OK: Result<unknown> = { ok: true, value: null };

function setup(overrides: Partial<EditorProps<string, Row>> = {}) {
  const onRegister = vi.fn<EditorProps<string, Row>['onRegister']>(async () => OK);
  const onDelete = vi.fn<EditorProps<string, Row>['onDelete']>(async () => OK);
  const props: EditorProps<string, Row> = {
    rows: ROWS,
    keyOf: (row) => row.code,
    initialValues: () => BLANK,
    onRegister,
    onDelete,
    ...overrides,
  };
  const view = renderHook(() => useEditorState({ ...props, keyFields: ['code'] }));
  return { ...view, onRegister, onDelete };
}

describe('useEditorState', () => {
  test('初期状態は new で、入力は initialValues', () => {
    const { result } = setup();

    expect(result.current.mode).toBe('new');
    expect(result.current.values).toEqual(BLANK);
    expect(result.current.isKeyLocked).toBe(false);
  });

  test('行の選択で update・キー固定になり、キー項目の変更は無視される(7.2, 7.4)', () => {
    const { result } = setup();

    act(() => result.current.selectRow(TOKYO));
    act(() => result.current.changeValue('code', 'Z9'));
    act(() => result.current.changeValue('name', '横浜'));

    expect(result.current.mode).toBe('update');
    expect(result.current.selectedKey).toBe('A1');
    expect(result.current.isKeyLocked).toBe(true);
    expect(result.current.values).toEqual({ code: 'A1', name: '横浜' });
  });

  test('「新規」で入力が初期状態に戻る(7.3)', () => {
    const { result } = setup();
    act(() => result.current.selectRow(TOKYO));

    act(() => result.current.newEntry());

    expect(result.current.mode).toBe('new');
    expect(result.current.values).toEqual(BLANK);
  });

  test('no の回答では何も実行せず確認待ちを解く', async () => {
    const { result, onRegister, onDelete } = setup();
    act(() => result.current.requestRegister());

    await act(() => result.current.confirm('no'));

    expect(onRegister).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(result.current.pendingConfirm).toBeNull();
  });

  test('登録で yes を回答すると onRegister が値とモード付きで 1 回呼ばれ、成功通知が出る', async () => {
    const { result, onRegister } = setup();
    act(() => result.current.changeValue('code', 'N1'));
    act(() => result.current.requestRegister());

    await act(() => result.current.confirm('yes'));

    expect(onRegister).toHaveBeenCalledTimes(1);
    expect(onRegister).toHaveBeenCalledWith({ code: 'N1', name: '' }, 'new');
    expect(result.current.notice).toEqual({ kind: 'success', message: '登録しました。' });
    expect(result.current.mode).toBe('update');
    expect(result.current.selectedKey).toBe('N1');
  });

  test('削除で yes を回答すると onDelete がキー付きで 1 回呼ばれ、new に戻る', async () => {
    const { result, onDelete } = setup();
    act(() => result.current.selectRow(OSAKA));
    act(() => result.current.requestDelete());

    await act(() => result.current.confirm('yes'));

    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith('B2');
    expect(result.current.mode).toBe('new');
    expect(result.current.values).toEqual(BLANK);
    expect(result.current.notice).toEqual({ kind: 'success', message: '削除しました。' });
  });

  test('new での削除要求は無視され、確認待ちにならない', () => {
    const { result } = setup();

    act(() => result.current.requestDelete());

    expect(result.current.pendingConfirm).toBeNull();
  });

  test('確認待ちがないときの confirm は何も実行しない', async () => {
    const { result, onRegister, onDelete } = setup();

    await act(() => result.current.confirm('yes'));

    expect(onRegister).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  test('重複(conflict)は通知に出て入力値が保持される(7.6)', async () => {
    const onRegister = vi.fn(async (): Promise<Result<unknown>> => ({
      ok: false,
      error: { kind: 'conflict', message: 'すでに登録されています。' },
    }));
    const { result } = setup({ onRegister });
    act(() => result.current.changeValue('code', 'A1'));
    act(() => result.current.changeValue('name', '入力中'));
    act(() => result.current.requestRegister());

    await act(() => result.current.confirm('yes'));

    expect(result.current.notice).toEqual({
      kind: 'error',
      message: 'すでに登録されています。',
      reason: 'conflict',
    });
    expect(result.current.values).toEqual({ code: 'A1', name: '入力中' });
    expect(result.current.mode).toBe('new');
  });

  test('削除済み(not_found)は通知に出て入力値が保持される(7.7)', async () => {
    const onRegister = vi.fn(async (): Promise<Result<unknown>> => ({
      ok: false,
      error: { kind: 'not_found', message: 'ほかの利用者が削除した可能性があります。' },
    }));
    const { result } = setup({ onRegister });
    act(() => result.current.selectRow(TOKYO));
    act(() => result.current.requestRegister());

    await act(() => result.current.confirm('yes'));

    expect(result.current.notice?.reason).toBe('not_found');
    expect(result.current.values).toEqual(TOKYO);
  });

  test('validation は fieldErrors に入り、入力値が保持される', async () => {
    const onRegister = vi.fn(async (): Promise<Result<unknown>> => ({
      ok: false,
      error: { kind: 'validation', fieldErrors: { name: '必須です。' } },
    }));
    const { result } = setup({ onRegister });
    act(() => result.current.changeValue('code', 'N1'));
    act(() => result.current.requestRegister());

    await act(() => result.current.confirm('yes'));

    expect(result.current.fieldErrors).toEqual({ name: '必須です。' });
    expect(result.current.values.code).toBe('N1');
  });

  test('実行中の二重呼び出しは無視され、onRegister は 1 回だけ呼ばれる', async () => {
    let release: (value: Result<unknown>) => void = () => undefined;
    const onRegister = vi.fn(
      () =>
        new Promise<Result<unknown>>((resolve) => {
          release = resolve;
        }),
    );
    const { result } = setup({ onRegister });
    act(() => result.current.requestRegister());

    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.confirm('yes');
      second = result.current.confirm('yes');
    });
    expect(result.current.isSubmitting).toBe(true);
    await act(async () => {
      release(OK);
      await Promise.all([first, second]);
    });

    expect(onRegister).toHaveBeenCalledTimes(1);
    expect(result.current.isSubmitting).toBe(false);
  });

  test('アクションが例外を投げたら固定の通知にし、入力値を保持する(内部情報を出さない)', async () => {
    const onRegister = vi.fn(async (): Promise<Result<unknown>> => {
      throw new Error('fetch failed: ECONNRESET 10.0.0.1');
    });
    const { result } = setup({ onRegister });
    act(() => result.current.changeValue('code', 'N1'));
    act(() => result.current.requestRegister());

    await act(() => result.current.confirm('yes'));

    expect(result.current.notice).toEqual({
      kind: 'error',
      message: '処理に失敗しました。時間をおいて再度お試しください。',
      reason: 'unexpected',
    });
    expect(result.current.values.code).toBe('N1');
    expect(result.current.isSubmitting).toBe(false);
  });
});
