'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { FieldErrors } from '@/domain/result';
import { ConfirmDialog } from './ConfirmDialog';
import styles from './Editor.module.css';
import {
  useEditorState,
  type EditorNotice,
  type EditorMessages,
  type EditorProps as EditorStateProps,
} from './useEditorState';

export const DEFAULT_REGISTER_CONFIRM = '登録しますか?';
export const DEFAULT_DELETE_CONFIRM = '削除しますか?';

/** 一覧の列。`render` で行から表示内容を作る。 */
export interface EditorColumn<V> {
  readonly label: string;
  readonly render: (row: V) => ReactNode;
}

/** `renderFields` に渡す、入力欄の描画に必要な状態と操作。 */
export interface EditorFieldsContext<V> {
  readonly values: V;
  readonly fieldErrors: FieldErrors;
  /** 更新の状態では true。キー項目を読み取り専用にする(7.4)。 */
  readonly isKeyLocked: boolean;
  readonly changeValue: <F extends keyof V & string>(field: F, value: V[F]) => void;
}

/** `extraActions` に渡す、操作欄の追加ボタンの描画に必要な状態。 */
export interface EditorExtraActionsContext<K> {
  /** 一覧で選択中の行のキー。未選択は null。 */
  readonly selectedKey: K | null;
}

export interface EditorProps<K, V> extends EditorStateProps<K, V> {
  readonly keyFields: readonly (keyof V & string)[];
  readonly columns: readonly EditorColumn<V>[];
  /**
   * 入力欄の中身。各フィールドは `FieldError`/`CodeComboField` で組む。
   * 呼び出される領域は、行の選択・「新規」のたびに再マウントされる。
   */
  readonly renderFields: (context: EditorFieldsContext<V>) => ReactNode;
  readonly onClose: () => void;
  /** 「閉じる」の隣に足す操作。渡さなければ何も足さない。 */
  readonly extraActions?: (context: EditorExtraActionsContext<K>) => ReactNode;
  readonly messages?: EditorMessages;
  readonly confirmMessages?: { readonly register?: string; readonly delete?: string };
}

function activateOnKey(event: KeyboardEvent, activate: () => void): void {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  activate();
}

interface RowListProps<K, V> {
  readonly rows: readonly V[];
  readonly columns: readonly EditorColumn<V>[];
  readonly keyOf: (row: V) => K;
  readonly selectedKey: K | null;
  readonly onSelect: (row: V) => void;
}

function RowList<K, V>({ rows, columns, keyOf, selectedKey, onSelect }: RowListProps<K, V>) {
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column.label} scope="col">
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const key = keyOf(row);
          const isSelected = selectedKey !== null && Object.is(key, selectedKey);
          return (
            <tr
              key={String(key)}
              tabIndex={0}
              aria-current={isSelected ? 'true' : undefined}
              className={isSelected ? styles.selected : undefined}
              onClick={() => onSelect(row)}
              onKeyDown={(event) => activateOnKey(event, () => onSelect(row))}
            >
              {columns.map((column) => (
                <td key={column.label}>{column.render(row)}</td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** 結果の通知(7.12)。エラーは role="alert"、成功は role="status"。 */
function NoticeView({ notice }: { readonly notice: EditorNotice | null }) {
  if (notice === null) return null;
  if (notice.kind === 'error') {
    return (
      <p role="alert" className={styles.error}>
        {notice.message}
      </p>
    );
  }
  return (
    <p role="status" aria-live="polite" className={styles.success}>
      {notice.message}
    </p>
  );
}

interface ActionBarProps {
  readonly isSubmitting: boolean;
  readonly isNew: boolean;
  readonly onNew: () => void;
  readonly onRegister: () => void;
  readonly onDelete: () => void;
  readonly onClose: () => void;
  readonly extra?: ReactNode;
}

/** 操作ボタンを見分ける印。確認の後にフォーカスを戻す先の特定に使う。 */
const ACTION_ATTRIBUTE = 'data-editor-action';

function ActionBar({
  isSubmitting,
  isNew,
  onNew,
  onRegister,
  onDelete,
  onClose,
  extra,
}: ActionBarProps) {
  const busy = isSubmitting;
  return (
    <div className={styles.actions}>
      <button type="button" disabled={busy} onClick={onNew} data-editor-action="new">
        新規
      </button>
      <button type="button" disabled={busy} onClick={onRegister} data-editor-action="register">
        登録
      </button>
      <button type="button" disabled={busy || isNew} onClick={onDelete} data-editor-action="delete">
        削除
      </button>
      <button type="button" disabled={busy} onClick={onClose}>
        閉じる
      </button>
      {extra}
    </div>
  );
}

/**
 * 確認ダイアログを閉じ、保存が終わったあとに、確認を開いたボタンへフォーカスを戻す。
 * 保存中はボタンが無効になるため、ダイアログ標準のフォーカス復帰では戻れない(body に落ちる)。
 * 戻り先のボタンが無効のとき(削除の成功後など)は「新規」へ移す。
 */
function useRestoreFocusAfterConfirm(
  containerRef: RefObject<HTMLElement | null>,
  pendingConfirm: 'register' | 'delete' | null,
  isSubmitting: boolean,
): void {
  const trigger = useRef<'register' | 'delete' | null>(null);
  useEffect(() => {
    if (pendingConfirm !== null) {
      trigger.current = pendingConfirm;
      return;
    }
    if (isSubmitting || trigger.current === null) return;
    const action = trigger.current;
    trigger.current = null;
    const find = (name: string) =>
      containerRef.current?.querySelector<HTMLButtonElement>(`[${ACTION_ATTRIBUTE}="${name}"]`);
    const target = find(action);
    (target && !target.disabled ? target : find('new'))?.focus();
  }, [containerRef, pendingConfirm, isSubmitting]);
}

/**
 * 「一覧 + 入力欄 + 新規/登録/削除/閉じる」の共通の画面構成(7.1)。
 * 状態管理は `useEditorState`、確認は `ConfirmDialog`(削除は既定「いいえ」、7.5)。
 */
export function Editor<K, V>(props: EditorProps<K, V>) {
  const {
    rows,
    keyOf,
    columns,
    renderFields,
    onClose,
    extraActions,
    confirmMessages,
    ...stateOptions
  } = props;
  const state = useEditorState<K, V>({ rows, keyOf, ...stateOptions });
  // 行の選択・「新規」のたびに増やし、入力欄を再マウントして内部の未確定入力を捨てる。
  const [resetCount, setResetCount] = useState(0);
  const { selectRow, newEntry } = state;
  const handleSelect = useCallback(
    (row: V) => {
      selectRow(row);
      setResetCount((count) => count + 1);
    },
    [selectRow],
  );
  const handleNew = useCallback(() => {
    newEntry();
    setResetCount((count) => count + 1);
  }, [newEntry]);

  const { pendingConfirm } = state;
  const editorRef = useRef<HTMLDivElement>(null);
  useRestoreFocusAfterConfirm(editorRef, pendingConfirm, state.isSubmitting);
  const confirmMessage =
    pendingConfirm === 'register'
      ? (confirmMessages?.register ?? DEFAULT_REGISTER_CONFIRM)
      : pendingConfirm === 'delete'
        ? (confirmMessages?.delete ?? DEFAULT_DELETE_CONFIRM)
        : '';

  return (
    <div ref={editorRef} className={styles.editor}>
      <section className={styles.list} aria-label="一覧">
        <RowList
          rows={rows}
          columns={columns}
          keyOf={keyOf}
          selectedKey={state.selectedKey}
          onSelect={handleSelect}
        />
        <NoticeView notice={state.notice} />
      </section>
      <section className={styles.form} aria-label="入力欄">
        <div key={`${state.mode}:${String(state.selectedKey)}:${resetCount}`}>
          {renderFields({
            values: state.values,
            fieldErrors: state.fieldErrors,
            isKeyLocked: state.isKeyLocked,
            changeValue: state.changeValue,
          })}
        </div>
        <ActionBar
          isSubmitting={state.isSubmitting}
          isNew={state.mode === 'new'}
          onNew={handleNew}
          onRegister={state.requestRegister}
          onDelete={state.requestDelete}
          onClose={onClose}
          extra={extraActions?.({ selectedKey: state.selectedKey })}
        />
      </section>
      <ConfirmDialog
        open={pendingConfirm !== null}
        message={confirmMessage}
        defaultChoice={pendingConfirm === 'register' ? 'yes' : 'no'}
        onAnswer={(answer) => void state.confirm(answer)}
      />
    </div>
  );
}
