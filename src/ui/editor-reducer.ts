import type { AppError, FieldErrors, Result } from '@/domain/result';

export type EditorMode = 'new' | 'update';
export type PendingConfirm = 'register' | 'delete';
export type EditorOperation = PendingConfirm;

/** 通知。`kind` で成功と失敗を区別し、失敗では `reason` に AppError の種別を持つ(validation は項目別エラーで示すため含めない)。 */
export interface EditorNotice {
  readonly kind: 'success' | 'error';
  readonly message: string;
  readonly reason?: Exclude<AppError['kind'], 'validation'>;
}

export interface EditorState<K, V> {
  readonly mode: EditorMode;
  readonly selectedKey: K | null;
  readonly values: V;
  readonly fieldErrors: FieldErrors;
  readonly pendingConfirm: PendingConfirm | null;
  readonly notice: EditorNotice | null;
  /** 実行中。実行中は選択・入力・確認要求を受け付けない(結果の取り違え防止)。 */
  readonly isSubmitting: boolean;
}

export type EditorAction<K, V> =
  | { readonly type: 'selectRow'; readonly key: K; readonly values: V }
  | { readonly type: 'newEntry'; readonly values: V }
  | {
      readonly type: 'changeValue';
      readonly field: keyof V & string;
      readonly value: V[keyof V & string];
      readonly keyFields: readonly (keyof V & string)[];
    }
  | { readonly type: 'requestRegister' }
  | { readonly type: 'requestDelete' }
  | { readonly type: 'cancelConfirm' }
  | { readonly type: 'submitStart' }
  | {
      readonly type: 'applyResult';
      readonly operation: EditorOperation;
      readonly result: Result<unknown>;
      readonly successMessage: string;
      /** 削除成功後の新規状態に使う初期値。 */
      readonly initialValues: V;
      /** 新規登録の成功後に、登録した値から選択キーを求める。 */
      readonly keyOf: (values: V) => K;
    };

export function createInitialEditorState<K, V>(initialValues: V): EditorState<K, V> {
  return {
    mode: 'new',
    selectedKey: null,
    values: initialValues,
    fieldErrors: {},
    pendingConfirm: null,
    notice: null,
    isSubmitting: false,
  };
}

/** 更新の状態ではキー項目を変更できない(7.4)。 */
export function isKeyLocked<K, V>(state: EditorState<K, V>): boolean {
  return state.mode === 'update';
}

function applyFailure<K, V>(state: EditorState<K, V>, error: AppError): EditorState<K, V> {
  if (error.kind === 'validation') {
    return { ...state, fieldErrors: error.fieldErrors, notice: null };
  }
  return {
    ...state,
    fieldErrors: {},
    notice: { kind: 'error', message: error.message, reason: error.kind },
  };
}

function applySuccess<K, V>(
  state: EditorState<K, V>,
  action: Extract<EditorAction<K, V>, { type: 'applyResult' }>,
): EditorState<K, V> {
  const notice: EditorNotice = { kind: 'success', message: action.successMessage };
  if (action.operation === 'delete') {
    return {
      ...createInitialEditorState<K, V>(action.initialValues),
      notice,
    };
  }
  if (state.mode === 'new') {
    return {
      ...state,
      mode: 'update',
      selectedKey: action.keyOf(state.values),
      fieldErrors: {},
      notice,
    };
  }
  return { ...state, fieldErrors: {}, notice };
}

function applyResultAction<K, V>(
  state: EditorState<K, V>,
  action: Extract<EditorAction<K, V>, { type: 'applyResult' }>,
): EditorState<K, V> {
  const settled = { ...state, pendingConfirm: null, isSubmitting: false };
  return action.result.ok
    ? applySuccess(settled, action)
    : applyFailure(settled, action.result.error);
}

function changeValue<K, V>(
  state: EditorState<K, V>,
  action: Extract<EditorAction<K, V>, { type: 'changeValue' }>,
): EditorState<K, V> {
  if (state.isSubmitting) return state;
  if (isKeyLocked(state) && action.keyFields.includes(action.field)) return state;
  return { ...state, values: { ...state.values, [action.field]: action.value } };
}

export function editorReducer<K, V>(
  state: EditorState<K, V>,
  action: EditorAction<K, V>,
): EditorState<K, V> {
  switch (action.type) {
    case 'selectRow':
      if (state.isSubmitting) return state;
      return {
        ...state,
        mode: 'update',
        selectedKey: action.key,
        values: action.values,
        fieldErrors: {},
        notice: null,
        pendingConfirm: null,
      };
    case 'newEntry':
      if (state.isSubmitting) return state;
      return createInitialEditorState<K, V>(action.values);
    case 'changeValue':
      return changeValue(state, action);
    case 'requestRegister':
      if (state.isSubmitting) return state;
      return { ...state, pendingConfirm: 'register' };
    case 'requestDelete':
      if (state.isSubmitting || state.mode !== 'update' || state.selectedKey === null) {
        return state;
      }
      return { ...state, pendingConfirm: 'delete' };
    case 'cancelConfirm':
      return { ...state, pendingConfirm: null };
    case 'submitStart':
      return { ...state, pendingConfirm: null, isSubmitting: true };
    case 'applyResult':
      return applyResultAction(state, action);
  }
}
