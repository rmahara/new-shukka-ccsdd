'use client';

import { useCallback, useMemo, useRef } from 'react';
import type { AppError, Result } from '@/domain/result';
import {
  formatPlanNo,
  ticketKeyToString,
  type PlanKey,
  type TicketKey,
} from '@/domain/shukka/keys';
import { shukkaMessages } from '@/domain/shukka/messages';
import {
  ticketSchema,
  type TicketFormContext,
  type TicketPlanOption,
  type TicketRegisterOutcome,
  type TicketRow,
} from '@/domain/shukka/ticket';
import { planKeyToString } from '@/domain/shukka/keys';
import { toFieldErrors } from '@/domain/validation';
import {
  Editor,
  type EditorColumn,
  type EditorExtraActionsContext,
  type EditorFieldsContext,
} from '../Editor';
import { FieldError, fieldErrorProps } from '../FieldError';
import { NonyushoButton } from '../report/NonyushoButton';
import { ShukkaDateField } from './ShukkaDateField';
import styles from './TicketEditor.module.css';

export interface TicketEditorProps {
  readonly rows: readonly TicketRow[];
  /** 出荷日・その日の予定の選択肢・番号の目安。 */
  readonly context: TicketFormContext;
  readonly register: (fd: FormData) => Promise<Result<TicketRegisterOutcome>>;
  readonly remove: (fd: FormData) => Promise<Result<null>>;
  readonly onClose: () => void;
}

/** 入力欄の値。key は更新のときだけ持つ(画面には出さない)。 */
interface TicketForm {
  readonly key: TicketKey | null;
  readonly planKey: string;
  readonly contractCode: string;
  readonly mixNo: string;
  readonly vehicleNo: string;
  readonly producedQuantity: string;
  readonly departureTime: string;
  readonly dailyTicketSeq: number;
  readonly siteName: string;
  readonly callName: string;
}

type TextField = 'vehicleNo' | 'producedQuantity' | 'departureTime';

const KEY_FIELDS = ['planKey'] as const;

const toForm = (row: TicketRow): TicketForm => ({
  key: row,
  planKey: planKeyToString(row),
  contractCode: row.contractCode,
  mixNo: row.mixNo,
  vehicleNo: row.vehicleNo,
  producedQuantity: row.producedQuantity,
  departureTime: row.departureTime,
  dailyTicketSeq: row.dailyTicketSeq,
  siteName: row.siteName ?? '',
  callName: row.callName ?? '',
});

const COLUMNS: readonly EditorColumn<TicketForm>[] = [
  { label: '出荷No-枝番', render: (row) => (row.key === null ? '' : formatPlanNo(row.key)) },
  { label: '伝票No', render: (row) => (row.key === null ? '' : row.key.ticketSeq) },
  { label: '現場名', render: (row) => row.siteName },
  { label: '呼び方', render: (row) => row.callName },
  { label: '車番', render: (row) => row.vehicleNo },
  { label: '製造量', render: (row) => row.producedQuantity },
  { label: '発時刻', render: (row) => row.departureTime },
  {
    label: '当日伝票累計台数',
    render: (row) => (row.dailyTicketSeq === 0 ? '' : row.dailyTicketSeq),
  },
];

function isOutcome(value: unknown): value is TicketRegisterOutcome {
  if (typeof value !== 'object' || value === null) return false;
  const outcome = value as Record<string, unknown>;
  const planKey = outcome.planKey as Record<string, unknown> | null | undefined;
  return (
    typeof outcome.ticketSeq === 'number' &&
    typeof planKey === 'object' &&
    planKey !== null &&
    typeof planKey.shipNo === 'number' &&
    typeof planKey.branchNo === 'number'
  );
}

/** 登録後の通知。採番した出荷No-枝番と伝票No を知らせる(4.11)。 */
const registeredMessage = (value: unknown): string =>
  isOutcome(value)
    ? `登録しました。出荷No-枝番: ${formatPlanNo(value.planKey)} / 伝票No: ${value.ticketSeq}`
    : '登録しました。';

const planLabel = (plan: TicketPlanOption): string =>
  [plan.planNo, plan.siteName, plan.callName].filter((part) => part).join(' ');

function toFormData(values: TicketForm, mode: 'new' | 'update', key: TicketKey | null): FormData {
  const fd = new FormData();
  fd.set('mode', mode);
  fd.set('vehicleNo', values.vehicleNo);
  fd.set('producedQuantity', values.producedQuantity);
  fd.set('departureTime', values.departureTime);
  if (mode === 'new') {
    fd.set('planKey', values.planKey);
  } else if (key !== null) {
    fd.set('ticketKey', ticketKeyToString(key));
  }
  return fd;
}

function TextInput({
  name,
  label,
  context,
}: {
  readonly name: TextField;
  readonly label: string;
  readonly context: EditorFieldsContext<TicketForm>;
}) {
  const { values, fieldErrors, changeValue } = context;
  return (
    <div className={styles.field}>
      <label htmlFor={`ticket-${name}`}>{label}</label>
      <input
        id={`ticket-${name}`}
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

function ReadOnlyField({
  id,
  label,
  value,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={`ticket-${id}`}>{label}</label>
      <input id={`ticket-${id}`} type="text" value={value} readOnly />
    </div>
  );
}

interface TicketFieldsProps {
  readonly context: EditorFieldsContext<TicketForm>;
  readonly form: TicketFormContext;
}

function TicketFields({ context, form }: TicketFieldsProps) {
  const { values, fieldErrors, isKeyLocked, changeValue } = context;
  const selected = form.plans.find((plan) => plan.planKey === values.planKey);
  const contractCode = values.contractCode || (selected?.contractCode ?? '');
  const mixNo = values.mixNo || (selected?.mixNo ?? '');
  return (
    <>
      <div className={styles.field}>
        <label htmlFor="ticket-planKey">予定</label>
        <select
          id="ticket-planKey"
          name="planKey"
          value={values.planKey}
          disabled={isKeyLocked}
          onChange={(event) => changeValue('planKey', event.target.value)}
          {...fieldErrorProps('planKey', fieldErrors)}
        >
          <option value="" />
          {form.plans.map((plan) => (
            <option key={plan.planKey} value={plan.planKey}>
              {planLabel(plan)}
            </option>
          ))}
        </select>
        <FieldError name="planKey" errors={fieldErrors} />
      </div>
      <ReadOnlyField id="contractCode" label="契約" value={contractCode} />
      <ReadOnlyField id="mixNo" label="配合" value={mixNo} />
      {!isKeyLocked && (
        <>
          <ReadOnlyField
            id="nextTicketSeq"
            label="次の伝票No(目安)"
            value={selected === undefined ? '' : String(selected.nextTicketSeq)}
          />
          <ReadOnlyField
            id="nextDailyTicketSeq"
            label="次の当日伝票累計台数(目安)"
            value={String(form.nextDailyTicketSeq)}
          />
        </>
      )}
      <TextInput name="vehicleNo" label="車番" context={context} />
      <TextInput name="producedQuantity" label="製造量" context={context} />
      <TextInput name="departureTime" label="発時刻" context={context} />
    </>
  );
}

/** 出荷実績(伝票)の編集画面。共通の Editor に伝票の項目を載せる。検査の本体はサーバーのアクション。 */
export function TicketEditor({ rows, context, register, remove, onClose }: TicketEditorProps) {
  const formRows = useMemo(() => rows.map(toForm), [rows]);
  // 新規登録の直後は入力値にキーが無いので、採番した結果を覚えておく。
  const lastOutcome = useRef<TicketKey | null>(null);

  const resolveKey = useCallback(
    (values: TicketForm): TicketKey | null => values.key ?? lastOutcome.current,
    [],
  );

  const keyOf = useCallback(
    (values: TicketForm): string => {
      const key = resolveKey(values);
      return key === null ? `${values.planKey}|` : ticketKeyToString(key);
    },
    [resolveKey],
  );

  const initialValues = useCallback(
    (): TicketForm => ({
      key: null,
      planKey: '',
      contractCode: '',
      mixNo: '',
      vehicleNo: '',
      producedQuantity: '',
      departureTime: '',
      dailyTicketSeq: 0,
      siteName: '',
      callName: '',
    }),
    [],
  );

  const onRegister = useCallback(
    async (values: TicketForm, mode: 'new' | 'update'): Promise<Result<unknown>> => {
      const fd = toFormData(values, mode, resolveKey(values));
      const parsed = ticketSchema.safeParse(Object.fromEntries(fd));
      if (!parsed.success) {
        const error: AppError = { kind: 'validation', fieldErrors: toFieldErrors(parsed.error) };
        return { ok: false, error };
      }
      const result = await register(fd);
      if (result.ok) {
        const { planKey, ticketSeq } = result.value;
        lastOutcome.current = { ...(planKey as PlanKey), ticketSeq };
      }
      return result;
    },
    [register, resolveKey],
  );

  const onDelete = useCallback(
    (ticketKey: string) => {
      const fd = new FormData();
      fd.set('ticketKey', ticketKey);
      return remove(fd);
    },
    [remove],
  );

  const renderFields = useCallback(
    (fieldsContext: EditorFieldsContext<TicketForm>) => (
      <TicketFields context={fieldsContext} form={context} />
    ),
    [context],
  );

  const extraActions = useCallback(
    ({ selectedKey }: EditorExtraActionsContext<string>) => (
      <NonyushoButton selectedKey={selectedKey} />
    ),
    [],
  );

  const hasNoPlans = context.plans.length === 0;

  return (
    <>
      <ShukkaDateField mode="input" value={context.date} />
      {hasNoPlans && <p className={styles.guidance}>{shukkaMessages.noPlansOnDay}</p>}
      {hasNoPlans && rows.length === 0 ? (
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      ) : (
        <Editor<string, TicketForm>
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
          extraActions={extraActions}
        />
      )}
    </>
  );
}
