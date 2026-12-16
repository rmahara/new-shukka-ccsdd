'use client';

import { useCallback, useMemo, useRef } from 'react';
import type { AppError, FieldErrors, Result } from '@/domain/result';
import {
  batchHeaderSchema,
  type BatchFormContext,
  type BatchRegisterOutcome,
  type BatchRow,
  type BatchTicketOption,
} from '@/domain/shukka/batch';
import {
  validateBatchDetails,
  type BatchDetailBin,
  type BatchDetailInput,
  type BatchDetailStored,
} from '@/domain/shukka/batch-details';
import {
  batchKeyToString,
  formatPlanNo,
  ticketKeyToString,
  type BatchKey,
} from '@/domain/shukka/keys';
import { shukkaMessages } from '@/domain/shukka/messages';
import { messages, toFieldErrors } from '@/domain/validation';
import { Editor, type EditorColumn, type EditorFieldsContext } from '../Editor';
import { FieldError, fieldErrorProps } from '../FieldError';
import { BatchDetailsTable, initialDetailValues } from './BatchDetailsTable';
import styles from './BatchEditor.module.css';
import { ShukkaDateField } from './ShukkaDateField';

/** `binsByBatch` で、まだ登録していない(新規の)バッチに表示するビンを入れるキー。 */
export const NEW_BATCH_BINS_KEY = 'new';

export interface BatchEditorProps {
  readonly rows: readonly BatchRow[];
  /** 出荷日・その日の伝票の選択肢・番号の目安。 */
  readonly context: BatchFormContext;
  /** バッチ(batchKeyToString)ごとの保存済みの明細。 */
  readonly detailsByBatch: Readonly<Record<string, readonly BatchDetailStored[]>>;
  /** 表示するビン(使用中 + 登録済み)。バッチのキー、新規は NEW_BATCH_BINS_KEY。 */
  readonly binsByBatch: Readonly<Record<string, readonly BatchDetailBin[]>>;
  readonly register: (fd: FormData) => Promise<Result<BatchRegisterOutcome>>;
  readonly remove: (fd: FormData) => Promise<Result<null>>;
  readonly onClose: () => void;
}

/** 入力欄の値。key は更新のときだけ持つ(画面には出さない)。 */
interface BatchForm {
  readonly key: BatchKey | null;
  readonly ticketKey: string;
  readonly dailyBatchSeq: string;
  readonly batchNo: string;
  readonly weighTime: string;
  readonly batchVolume: string;
  readonly details: readonly BatchDetailInput[];
}

type TextField = 'dailyBatchSeq' | 'weighTime' | 'batchVolume';

const KEY_FIELDS = ['ticketKey', 'batchNo'] as const;

const COLUMNS: readonly EditorColumn<BatchForm>[] = [
  {
    label: '当日累計バッチ数',
    render: (row) => (row.dailyBatchSeq === '' ? '' : row.dailyBatchSeq),
  },
  { label: '計量時刻', render: (row) => row.weighTime },
  { label: '出荷No-枝番', render: (row) => (row.key === null ? '' : formatPlanNo(row.key)) },
  { label: '伝票No', render: (row) => (row.key === null ? '' : row.key.ticketSeq) },
  { label: 'バッチ数', render: (row) => (row.key === null ? '' : row.key.batchNo) },
  { label: '練量', render: (row) => row.batchVolume },
];

const binsFor = (
  binsByBatch: BatchEditorProps['binsByBatch'],
  batchKey: string | null,
): readonly BatchDetailBin[] =>
  (batchKey === null ? undefined : binsByBatch[batchKey]) ?? binsByBatch[NEW_BATCH_BINS_KEY] ?? [];

function isOutcome(value: unknown): value is BatchRegisterOutcome {
  if (typeof value !== 'object' || value === null) return false;
  const outcome = value as Record<string, unknown>;
  const ticketKey = outcome.ticketKey as Record<string, unknown> | null | undefined;
  return (
    typeof outcome.batchNo === 'number' &&
    typeof ticketKey === 'object' &&
    ticketKey !== null &&
    typeof ticketKey.shipNo === 'number' &&
    typeof ticketKey.branchNo === 'number' &&
    typeof ticketKey.ticketSeq === 'number'
  );
}

/** 登録後の通知。出荷No-枝番・伝票No・バッチ数を知らせる。 */
const registeredMessage = (value: unknown): string =>
  isOutcome(value)
    ? `登録しました。出荷No-枝番: ${formatPlanNo(value.ticketKey)} / 伝票No: ${value.ticketKey.ticketSeq} / バッチ数: ${value.batchNo}`
    : '登録しました。';

const ticketLabel = (ticket: BatchTicketOption): string =>
  [ticket.planNo, String(ticket.ticketSeq), ticket.siteName, ticket.callName]
    .filter((part) => part !== null && part !== '')
    .join(' ');

function toFormData(values: BatchForm, mode: 'new' | 'update', key: BatchKey | null): FormData {
  const fd = new FormData();
  fd.set('mode', mode);
  fd.set('dailyBatchSeq', values.dailyBatchSeq);
  fd.set('batchNo', values.batchNo);
  fd.set('weighTime', values.weighTime);
  fd.set('batchVolume', values.batchVolume);
  if (mode === 'new') {
    if (values.ticketKey !== '') fd.set('ticketKey', values.ticketKey);
  } else if (key !== null) {
    fd.set('batchKey', batchKeyToString(key));
  }
  fd.set('rows', JSON.stringify(values.details));
  return fd;
}

function TextInput({
  name,
  label,
  context,
}: {
  readonly name: TextField;
  readonly label: string;
  readonly context: EditorFieldsContext<BatchForm>;
}) {
  const { values, fieldErrors, changeValue } = context;
  return (
    <div className={styles.field}>
      <label htmlFor={`batch-${name}`}>{label}</label>
      <input
        id={`batch-${name}`}
        name={name}
        type="text"
        value={values[name]}
        onChange={(event) => changeValue(name, event.target.value)}
        {...fieldErrorProps(name, fieldErrors)}
      />
      <FieldError name={name} errors={fieldErrors} />
    </div>
  );
}

interface BatchFieldsProps {
  readonly context: EditorFieldsContext<BatchForm>;
  readonly form: BatchFormContext;
  readonly binsByBatch: BatchEditorProps['binsByBatch'];
  readonly resolveKey: (values: BatchForm) => BatchKey | null;
}

function BatchNoField({ context }: { readonly context: EditorFieldsContext<BatchForm> }) {
  const { values, fieldErrors, isKeyLocked, changeValue } = context;
  return (
    <div className={styles.field}>
      <label htmlFor="batch-batchNo">バッチ数</label>
      <input
        id="batch-batchNo"
        name="batchNo"
        type="text"
        value={values.batchNo}
        readOnly={isKeyLocked}
        onChange={isKeyLocked ? undefined : (event) => changeValue('batchNo', event.target.value)}
        {...fieldErrorProps('batchNo', fieldErrors)}
      />
      <FieldError name="batchNo" errors={fieldErrors} />
    </div>
  );
}

function BatchFields({ context, form, binsByBatch, resolveKey }: BatchFieldsProps) {
  const { values, fieldErrors, isKeyLocked, changeValue } = context;
  const key = resolveKey(values);
  const bins = binsFor(binsByBatch, isKeyLocked && key !== null ? batchKeyToString(key) : null);

  const changeTicket = (ticketKey: string): void => {
    const ticket = form.tickets.find((option) => option.ticketKey === ticketKey);
    changeValue('ticketKey', ticketKey);
    changeValue('batchNo', ticket === undefined ? '' : String(ticket.nextBatchNo));
  };

  return (
    <>
      <div className={styles.field}>
        <label htmlFor="batch-ticketKey">伝票</label>
        <select
          id="batch-ticketKey"
          name="ticketKey"
          value={values.ticketKey}
          disabled={isKeyLocked}
          onChange={(event) => changeTicket(event.target.value)}
          {...fieldErrorProps('ticketKey', fieldErrors)}
        >
          <option value="" />
          {form.tickets.map((ticket) => (
            <option key={ticket.ticketKey} value={ticket.ticketKey}>
              {ticketLabel(ticket)}
            </option>
          ))}
        </select>
        <FieldError name="ticketKey" errors={fieldErrors} />
      </div>
      <TextInput name="dailyBatchSeq" label="当日累計バッチ数" context={context} />
      <BatchNoField context={context} />
      <TextInput name="weighTime" label="計量時刻" context={context} />
      <TextInput name="batchVolume" label="練量" context={context} />
      <BatchDetailsTable
        bins={bins}
        values={values.details}
        errors={fieldErrors}
        onChange={(next) => changeValue('details', next)}
      />
    </>
  );
}

/** 検査の本体はサーバー。ここでは同じ検査を先に行い、項目別のエラーを返す。 */
function preValidate(
  fd: FormData,
  bins: readonly BatchDetailBin[],
  stored: readonly BatchDetailStored[],
  details: readonly BatchDetailInput[],
): AppError | null {
  const header = batchHeaderSchema.safeParse(Object.fromEntries(fd));
  const headerErrors: FieldErrors = header.success ? {} : toFieldErrors(header.error);
  const detailResult = validateBatchDetails(bins, stored, details);
  const detailErrors: FieldErrors = detailResult.ok ? {} : fieldErrorsOf(detailResult.error);
  // zod は他の項目に誤りがあると伝票の検査(superRefine)を飛ばすので、未選択はここで示す。
  const ticketErrors: FieldErrors =
    fd.get('mode') === 'new' && fd.get('ticketKey') === null
      ? { ticketKey: messages.selectRequired('伝票') }
      : {};
  const fieldErrors = { ...ticketErrors, ...headerErrors, ...detailErrors };
  return Object.keys(fieldErrors).length === 0 ? null : { kind: 'validation', fieldErrors };
}

const fieldErrorsOf = (error: AppError): FieldErrors =>
  error.kind === 'validation' ? error.fieldErrors : {};

/** 出荷実績(バッチ)の編集画面。共通の Editor にバッチのヘッダと明細の表を載せる。 */
export function BatchEditor({
  rows,
  context,
  detailsByBatch,
  binsByBatch,
  register,
  remove,
  onClose,
}: BatchEditorProps) {
  const formRows = useMemo(
    () =>
      rows.map((row): BatchForm => {
        const key = batchKeyToString(row);
        return {
          key: row,
          ticketKey: ticketKeyToString(row),
          dailyBatchSeq: row.dailyBatchSeq === 0 ? '' : String(row.dailyBatchSeq),
          batchNo: String(row.batchNo),
          weighTime: row.weighTime ?? '',
          batchVolume: row.batchVolume ?? '',
          details: initialDetailValues(binsFor(binsByBatch, key), detailsByBatch[key] ?? []),
        };
      }),
    [rows, binsByBatch, detailsByBatch],
  );
  // 新規登録の直後は入力値にキーが無いので、採番した結果を覚えておく。
  const lastOutcome = useRef<BatchKey | null>(null);

  const resolveKey = useCallback(
    (values: BatchForm): BatchKey | null => values.key ?? lastOutcome.current,
    [],
  );

  const keyOf = useCallback(
    (values: BatchForm): string => {
      const key = resolveKey(values);
      return key === null ? `${values.ticketKey}|${values.batchNo}|` : batchKeyToString(key);
    },
    [resolveKey],
  );

  const initialValues = useCallback(
    (): BatchForm => ({
      key: null,
      ticketKey: '',
      dailyBatchSeq: String(context.nextDailyBatchSeq),
      batchNo: '',
      weighTime: '',
      batchVolume: '',
      details: initialDetailValues(binsFor(binsByBatch, null), []),
    }),
    [context.nextDailyBatchSeq, binsByBatch],
  );

  const onRegister = useCallback(
    async (values: BatchForm, mode: 'new' | 'update'): Promise<Result<unknown>> => {
      const key = resolveKey(values);
      const fd = toFormData(values, mode, key);
      const batchKey = mode === 'update' && key !== null ? batchKeyToString(key) : null;
      const stored = batchKey === null ? [] : (detailsByBatch[batchKey] ?? []);
      const error = preValidate(fd, binsFor(binsByBatch, batchKey), stored, values.details);
      if (error !== null) return { ok: false, error };
      const result = await register(fd);
      if (result.ok) {
        lastOutcome.current = { ...result.value.ticketKey, batchNo: result.value.batchNo };
      }
      return result;
    },
    [register, resolveKey, binsByBatch, detailsByBatch],
  );

  const onDelete = useCallback(
    (batchKey: string) => {
      const fd = new FormData();
      fd.set('batchKey', batchKey);
      return remove(fd);
    },
    [remove],
  );

  const renderFields = useCallback(
    (fieldsContext: EditorFieldsContext<BatchForm>) => (
      <BatchFields
        context={fieldsContext}
        form={context}
        binsByBatch={binsByBatch}
        resolveKey={resolveKey}
      />
    ),
    [context, binsByBatch, resolveKey],
  );

  const hasNoTickets = context.tickets.length === 0;

  return (
    <>
      <ShukkaDateField mode="input" value={context.date} />
      {hasNoTickets && <p className={styles.guidance}>{shukkaMessages.noTicketsOnDay}</p>}
      {hasNoTickets && rows.length === 0 ? (
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      ) : (
        <Editor<string, BatchForm>
          rows={formRows}
          keyOf={keyOf}
          initialValues={initialValues}
          onRegister={onRegister}
          onDelete={onDelete}
          keyFields={KEY_FIELDS}
          columns={COLUMNS}
          renderFields={renderFields}
          messages={{ registered: registeredMessage }}
          onClose={onClose}
        />
      )}
    </>
  );
}
