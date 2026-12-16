'use client';

import { useCallback, useReducer, useRef } from 'react';
import type { FieldErrors, Result } from '@/domain/result';
import {
  createInitialEditorState,
  editorReducer,
  isKeyLocked,
  type EditorAction,
  type EditorMode,
  type EditorNotice,
  type EditorState,
  type PendingConfirm,
} from './editor-reducer';

export type { EditorMode, EditorNotice, PendingConfirm } from './editor-reducer';

/** 登録成功の文言。関数のときは、成功した結果の `value` から文言を作る。 */
export type RegisteredMessage = string | ((value: unknown) => string);

export interface EditorMessages {
  readonly registered?: RegisteredMessage;
  readonly deleted?: string;
}

export interface EditorProps<K, V> {
  readonly rows: readonly V[];
  readonly keyOf: (row: V) => K;
  readonly initialValues: () => V;
  readonly onRegister: (values: V, mode: 'new' | 'update') => Promise<Result<unknown>>;
  readonly onDelete: (key: K) => Promise<Result<unknown>>;
}

export interface UseEditorStateOptions<K, V> extends EditorProps<K, V> {
  /** 更新の状態で変更できない項目(キー項目)。 */
  readonly keyFields: readonly (keyof V & string)[];
  /** 成功時の通知の文言。未指定は既定の文言。 */
  readonly messages?: EditorMessages;
}

export interface EditorStateApi<K, V> {
  readonly mode: EditorMode;
  readonly selectedKey: K | null;
  readonly values: V;
  readonly fieldErrors: FieldErrors;
  readonly pendingConfirm: PendingConfirm | null;
  readonly notice: EditorNotice | null;
  readonly isSubmitting: boolean;
  readonly isKeyLocked: boolean;
  readonly selectRow: (row: V) => void;
  readonly newEntry: () => void;
  readonly changeValue: <F extends keyof V & string>(field: F, value: V[F]) => void;
  readonly requestRegister: () => void;
  readonly requestDelete: () => void;
  readonly confirm: (answer: 'yes' | 'no') => Promise<void>;
}

export const DEFAULT_REGISTERED_MESSAGE = '登録しました。';
export const DEFAULT_DELETED_MESSAGE = '削除しました。';
/** 通信断などでアクションが例外を投げたときの固定文言(内部情報を含めない)。 */
export const ACTION_FAILURE_MESSAGE = '処理に失敗しました。時間をおいて再度お試しください。';

function resolveRegisteredMessage(
  registered: RegisteredMessage | undefined,
  result: Result<unknown>,
): string {
  if (registered === undefined) return DEFAULT_REGISTERED_MESSAGE;
  if (typeof registered === 'string') return registered;
  // 失敗の結果では文言は使われない(成功のときだけ value がある)。
  return result.ok ? registered(result.value) : DEFAULT_REGISTERED_MESSAGE;
}

const ACTION_FAILURE_RESULT: Result<unknown> = {
  ok: false,
  error: { kind: 'unexpected', message: ACTION_FAILURE_MESSAGE },
};

/** 編集画面の状態管理。状態遷移は純粋な `editorReducer` に任せ、ここでは確認後の実行だけを担う。 */
export function useEditorState<K, V>(options: UseEditorStateOptions<K, V>): EditorStateApi<K, V> {
  const { keyOf, initialValues, onRegister, onDelete, keyFields, messages } = options;
  const [state, dispatch] = useReducer<EditorState<K, V>, undefined, [EditorAction<K, V>]>(
    editorReducer,
    undefined,
    () => createInitialEditorState<K, V>(initialValues()),
  );
  // 同じ描画内の連続呼び出しでも二重に実行しないための同期的な印。
  const inFlight = useRef(false);

  const selectRow = useCallback(
    (row: V) => dispatch({ type: 'selectRow', key: keyOf(row), values: row }),
    [keyOf],
  );
  const newEntry = useCallback(
    () => dispatch({ type: 'newEntry', values: initialValues() }),
    [initialValues],
  );
  const changeValue = useCallback(
    <F extends keyof V & string>(field: F, value: V[F]) =>
      dispatch({ type: 'changeValue', field, value, keyFields }),
    [keyFields],
  );
  const requestRegister = useCallback(() => dispatch({ type: 'requestRegister' }), []);
  const requestDelete = useCallback(() => dispatch({ type: 'requestDelete' }), []);

  const confirm = useCallback(
    async (answer: 'yes' | 'no') => {
      const { pendingConfirm, values, mode, selectedKey } = state;
      if (pendingConfirm === null || inFlight.current) return;
      if (answer === 'no' || (pendingConfirm === 'delete' && selectedKey === null)) {
        dispatch({ type: 'cancelConfirm' });
        return;
      }
      inFlight.current = true;
      dispatch({ type: 'submitStart' });
      let result: Result<unknown>;
      try {
        result =
          pendingConfirm === 'register'
            ? await onRegister(values, mode)
            : await onDelete(selectedKey as K);
      } catch {
        result = ACTION_FAILURE_RESULT;
      }
      inFlight.current = false;
      dispatch({
        type: 'applyResult',
        operation: pendingConfirm,
        result,
        successMessage:
          pendingConfirm === 'register'
            ? resolveRegisteredMessage(messages?.registered, result)
            : (messages?.deleted ?? DEFAULT_DELETED_MESSAGE),
        initialValues: initialValues(),
        keyOf,
      });
    },
    [state, onRegister, onDelete, messages, initialValues, keyOf],
  );

  return {
    mode: state.mode,
    selectedKey: state.selectedKey,
    values: state.values,
    fieldErrors: state.fieldErrors,
    pendingConfirm: state.pendingConfirm,
    notice: state.notice,
    isSubmitting: state.isSubmitting,
    isKeyLocked: isKeyLocked(state),
    selectRow,
    newEntry,
    changeValue,
    requestRegister,
    requestDelete,
    confirm,
  };
}
