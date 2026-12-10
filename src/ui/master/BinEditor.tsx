'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { binSchema, type BinRegisterOutcome, type BinRow } from '@/domain/master/bin';
import { MATERIAL_KINDS, materialLabel } from '@/domain/master/material-kind';
import { masterMessages } from '@/domain/master/messages';
import { err, ok, type AppError, type Result } from '@/domain/result';
import { toFieldErrors } from '@/domain/validation';
import { ConfirmDialog, type ConfirmAnswer } from '../ConfirmDialog';
import { Editor, type EditorColumn, type EditorFieldsContext } from '../Editor';
import { FieldError, fieldErrorProps } from '../FieldError';
import { ACTION_FAILURE_MESSAGE } from '../useEditorState';
import styles from './BinEditor.module.css';

export interface BinEditorProps {
  readonly rows: readonly BinRow[];
  readonly register: (fd: FormData) => Promise<Result<BinRegisterOutcome>>;
  readonly remove: (fd: FormData) => Promise<Result<null>>;
  readonly onClose: () => void;
}

/** 入力欄の値。数値の項目も未入力を表せるよう文字列で持つ。 */
interface BinForm {
  readonly binNo: string;
  readonly materialKind: string;
  readonly materialName: string;
  readonly binSymbol: string;
  readonly weighDecimals: string;
  readonly isActive: boolean;
}

type TextFieldName = 'binNo' | 'materialName' | 'binSymbol' | 'weighDecimals';

const KEY_FIELDS = ['binNo'] as const;

const TEXT_FIELDS: readonly { readonly name: TextFieldName; readonly label: string }[] = [
  { name: 'binNo', label: 'ビン番号' },
  { name: 'materialName', label: '材料名' },
  { name: 'binSymbol', label: 'ビン記号' },
  { name: 'weighDecimals', label: '計量値の小数桁' },
];

const COLUMNS: readonly EditorColumn<BinForm>[] = [
  { label: 'ビン番号', render: (row) => row.binNo },
  {
    label: '材料区分',
    render: (row) => materialLabel(Number(row.materialKind) as BinRow['materialKind']),
  },
  { label: '材料名', render: (row) => row.materialName },
  { label: 'ビン記号', render: (row) => row.binSymbol },
  { label: '小数桁', render: (row) => row.weighDecimals },
  { label: '使用', render: (row) => (row.isActive ? '使用' : '未使用') },
];

/** 新規は「使用」を既定でオンにする(3.7)。 */
const initialValues = (): BinForm => ({
  binNo: '',
  materialKind: '',
  materialName: '',
  binSymbol: '',
  weighDecimals: '',
  isActive: true,
});

const toForm = (row: BinRow): BinForm => ({
  binNo: String(row.binNo),
  materialKind: String(row.materialKind),
  materialName: row.materialName ?? '',
  binSymbol: row.binSymbol ?? '',
  weighDecimals: String(row.weighDecimals),
  isActive: row.isActive,
});

/** 一覧の行と登録した入力が同じキーになるよう、ビン番号の表記ゆれ(空白・先頭の 0)をそろえる。 */
function keyOf(form: BinForm): string {
  const text = form.binNo.trim();
  return /^[0-9]+$/.test(text) ? String(Number(text)) : text;
}

/** 入力値(未加工)から FormData を組む。サーバーが同じ検証をやり直す。偽の使用は送らない。 */
function toFormData(values: BinForm, extra: Readonly<Record<string, string>>): FormData {
  const fd = new FormData();
  for (const { name } of TEXT_FIELDS) fd.set(name, values[name]);
  fd.set('materialKind', values.materialKind);
  if (values.isActive) fd.set('isActive', 'on');
  for (const [name, value] of Object.entries(extra)) fd.set(name, value);
  return fd;
}

const validationError = (fieldErrors: Readonly<Record<string, string>>): Result<never> => {
  const error: AppError = { kind: 'validation', fieldErrors };
  return err(error);
};

function renderFields({
  values,
  fieldErrors,
  isKeyLocked,
  changeValue,
}: EditorFieldsContext<BinForm>) {
  const kindField = (
    <div key="materialKind" className={styles.field}>
      <label htmlFor="bin-materialKind">材料区分</label>
      <select
        id="bin-materialKind"
        name="materialKind"
        value={values.materialKind}
        onChange={(event) => changeValue('materialKind', event.target.value)}
        {...fieldErrorProps('materialKind', fieldErrors)}
      >
        <option value="">選択してください</option>
        {MATERIAL_KINDS.map(({ kind, label }) => (
          <option key={kind} value={String(kind)}>
            {label}
          </option>
        ))}
      </select>
      <FieldError name="materialKind" errors={fieldErrors} />
    </div>
  );
  const textField = ({ name, label }: (typeof TEXT_FIELDS)[number]) => (
    <div key={name} className={styles.field}>
      <label htmlFor={`bin-${name}`}>{label}</label>
      <input
        id={`bin-${name}`}
        name={name}
        type="text"
        inputMode={name === 'binNo' || name === 'weighDecimals' ? 'numeric' : undefined}
        value={values[name]}
        readOnly={isKeyLocked && name === 'binNo'}
        onChange={(event) => changeValue(name, event.target.value)}
        {...fieldErrorProps(name, fieldErrors)}
      />
      <FieldError name={name} errors={fieldErrors} />
    </div>
  );
  const [binNoField, nameField, symbolField, decimalsField] = TEXT_FIELDS.map(textField);
  return (
    <>
      {binNoField}
      {kindField}
      {nameField}
      {symbolField}
      {decimalsField}
      <div className={styles.checkField}>
        <input
          id="bin-isActive"
          name="isActive"
          type="checkbox"
          checked={values.isActive}
          onChange={(event) => changeValue('isActive', event.target.checked)}
          {...fieldErrorProps('isActive', fieldErrors)}
        />
        <label htmlFor="bin-isActive">使用</label>
        <FieldError name="isActive" errors={fieldErrors} />
      </div>
    </>
  );
}

/**
 * 桁減らしの確認の間は「登録」が送信中で無効になり、ブラウザは閉じたあとのフォーカスを戻せない。
 * 確認が終わったあと、「登録」が有効に戻った時点で明示的にフォーカスを戻す(確認が出たときだけ使う)。
 */
function useRefocusRegisterButton() {
  const containerRef = useRef<HTMLDivElement>(null);
  const observerRef = useRef<MutationObserver | null>(null);
  const stop = useCallback(() => {
    observerRef.current?.disconnect();
    observerRef.current = null;
  }, []);
  const findRegisterButton = useCallback(
    () =>
      Array.from(containerRef.current?.querySelectorAll('button') ?? []).find(
        (button) => button.textContent === '登録',
      ),
    [],
  );
  const start = useCallback(() => {
    const container = containerRef.current;
    if (container === null) return;
    stop();
    const tryFocus = (): boolean => {
      const target = findRegisterButton();
      if (target === undefined || target.disabled) return false;
      target.focus();
      return true;
    };
    const observer = new MutationObserver(() => {
      if (tryFocus()) stop();
    });
    observer.observe(container, { attributes: true, attributeFilter: ['disabled'], subtree: true });
    observerRef.current = observer;
  }, [findRegisterButton, stop]);
  useEffect(() => stop, [stop]);
  return { containerRef, start };
}

/**
 * ビンの編集画面。共通の Editor にビンの項目を載せ、登録前に domain の検証をかける。
 * 小数桁を減らす変更は、サーバーが「確認が必要」と返したときに確認ダイアログ(既定「いいえ」)を出し、
 * 同意があれば確認済みの印を付けて同じ内容で再送信する(4.1〜4.3)。
 */
export function BinEditor({ rows, register, remove, onClose }: BinEditorProps) {
  const formRows = useMemo(() => rows.map(toForm), [rows]);
  const [reductionMessage, setReductionMessage] = useState<string | null>(null);
  const resolveReduction = useRef<((answer: ConfirmAnswer) => void) | null>(null);
  const refocus = useRefocusRegisterButton();
  const startRefocus = refocus.start;

  /** 桁減らしの警告を出し、回答を待つ。 */
  const askReduction = useCallback(
    (message: string) =>
      new Promise<ConfirmAnswer>((resolve) => {
        resolveReduction.current = resolve;
        setReductionMessage(message);
      }),
    [],
  );
  const answerReduction = useCallback(
    (answer: ConfirmAnswer) => {
      resolveReduction.current?.(answer);
      resolveReduction.current = null;
      setReductionMessage(null);
      startRefocus();
    },
    [startRefocus],
  );

  const onRegister = useCallback(
    async (values: BinForm, mode: 'new' | 'update'): Promise<Result<unknown>> => {
      const parsed = binSchema.safeParse(values);
      if (!parsed.success) return validationError(toFieldErrors(parsed.error));
      const result = await register(toFormData(values, { mode }));
      if (!result.ok) return result;
      if (result.value.status === 'saved') return ok(result.value.row);
      if ((await askReduction(result.value.message)) === 'no') {
        return validationError({ weighDecimals: masterMessages.binDecimalsReduceDeclined });
      }
      const resent = await register(toFormData(values, { mode, confirmedDecimalsReduction: 'on' }));
      if (!resent.ok) return resent;
      if (resent.value.status === 'saved') return ok(resent.value.row);
      // 確認済みの印を付けても確認を求められた場合は想定外として扱う。
      return err<AppError>({ kind: 'unexpected', message: ACTION_FAILURE_MESSAGE });
    },
    [register, askReduction],
  );
  const onDelete = useCallback(
    (binNo: string) => {
      const fd = new FormData();
      fd.set('binNo', binNo);
      return remove(fd);
    },
    [remove],
  );

  return (
    <div ref={refocus.containerRef}>
      <Editor<string, BinForm>
        rows={formRows}
        keyOf={keyOf}
        initialValues={initialValues}
        onRegister={onRegister}
        onDelete={onDelete}
        keyFields={KEY_FIELDS}
        columns={COLUMNS}
        renderFields={renderFields}
        onClose={onClose}
      />
      <ConfirmDialog
        open={reductionMessage !== null}
        message={reductionMessage ?? ''}
        defaultChoice="no"
        onAnswer={answerReduction}
      />
    </div>
  );
}
