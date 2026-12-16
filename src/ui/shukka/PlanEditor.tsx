'use client';

import { useCallback, useMemo, useRef } from 'react';
import type { CodeOption } from '@/domain/code-match';
import type { AppError, Result } from '@/domain/result';
import { formatPlanNo, planKeyToString, type PlanKey } from '@/domain/shukka/keys';
import { planSchema, type PlanRegisterOutcome, type PlanRow } from '@/domain/shukka/plan';
import { toFieldErrors } from '@/domain/validation';
import { CodeComboField } from '../CodeComboField';
import { Editor, type EditorColumn, type EditorFieldsContext } from '../Editor';
import { FieldError, fieldErrorProps } from '../FieldError';
import styles from './PlanEditor.module.css';

export interface PlanEditorProps {
  readonly rows: readonly PlanRow[];
  /** 新規の入力欄の出荷日の初期値(ページで選んでいる日)。 */
  readonly shipDate: string;
  readonly contractOptions: readonly CodeOption[];
  readonly mixOptions: readonly CodeOption[];
  readonly register: (fd: FormData) => Promise<Result<PlanRegisterOutcome>>;
  readonly remove: (fd: FormData) => Promise<Result<null>>;
  readonly onClose: () => void;
}

/** 入力欄の値。出荷No・枝番は更新のときだけ持つ(画面には出さない)。 */
interface PlanForm {
  readonly shipDate: string;
  readonly shipNo: number | null;
  readonly branchNo: number | null;
  readonly contractCode: string;
  readonly mixNo: string;
  readonly plannedQuantity: string;
  readonly startTime: string;
  readonly remarks: string;
  readonly siteName: string;
  readonly callName: string;
}

type TextField = 'shipDate' | 'plannedQuantity' | 'startTime' | 'remarks';

const KEY_FIELDS = ['shipDate', 'contractCode', 'mixNo'] as const;

const toForm = (row: PlanRow): PlanForm => ({
  shipDate: row.shipDate,
  shipNo: row.shipNo,
  branchNo: row.branchNo,
  contractCode: row.contractCode,
  mixNo: row.mixNo,
  plannedQuantity: row.plannedQuantity,
  startTime: row.startTime,
  remarks: row.remarks ?? '',
  siteName: row.siteName ?? '',
  callName: row.callName ?? '',
});

const COLUMNS: readonly EditorColumn<PlanForm>[] = [
  { label: '出荷日', render: (row) => row.shipDate },
  {
    label: '出荷No-枝番',
    render: (row) =>
      row.shipNo === null || row.branchNo === null ? '' : formatPlanNo(row as PlanKey),
  },
  { label: '現場名', render: (row) => row.siteName },
  { label: '呼び方', render: (row) => row.callName },
  { label: '予定数量', render: (row) => row.plannedQuantity },
  { label: '開始時刻', render: (row) => row.startTime },
  { label: '備考', render: (row) => row.remarks },
];

function isPlanKey(value: unknown): value is PlanKey {
  if (typeof value !== 'object' || value === null) return false;
  const key = value as Record<string, unknown>;
  return (
    typeof key.shipDate === 'string' &&
    typeof key.shipNo === 'number' &&
    typeof key.branchNo === 'number'
  );
}

/** 登録後の通知。採番した出荷No-枝番を知らせる(1.9)。 */
const registeredMessage = (value: unknown): string =>
  isPlanKey(value) ? `登録しました。出荷No-枝番: ${formatPlanNo(value)}` : '登録しました。';

function toFormData(values: PlanForm, mode: 'new' | 'update', key: PlanKey | null): FormData {
  const fd = new FormData();
  fd.set('mode', mode);
  fd.set('shipDate', values.shipDate);
  fd.set('contractCode', values.contractCode);
  fd.set('mixNo', values.mixNo);
  fd.set('plannedQuantity', values.plannedQuantity);
  fd.set('startTime', values.startTime);
  fd.set('remarks', values.remarks);
  if (mode === 'update' && key !== null) {
    fd.set('shipNo', String(key.shipNo));
    fd.set('branchNo', String(key.branchNo));
  }
  return fd;
}

interface PlanFieldsProps {
  readonly context: EditorFieldsContext<PlanForm>;
  readonly contractOptions: readonly CodeOption[];
  readonly mixOptions: readonly CodeOption[];
}

function TextInput({
  name,
  label,
  context,
  readOnly = false,
}: {
  readonly name: TextField;
  readonly label: string;
  readonly context: EditorFieldsContext<PlanForm>;
  readonly readOnly?: boolean;
}) {
  const { values, fieldErrors, changeValue } = context;
  return (
    <div className={styles.field}>
      <label htmlFor={`plan-${name}`}>{label}</label>
      <input
        id={`plan-${name}`}
        name={name}
        type="text"
        value={values[name]}
        readOnly={readOnly}
        onChange={(event) => changeValue(name, event.target.value)}
        {...fieldErrorProps(name, fieldErrors)}
      />
      <FieldError name={name} errors={fieldErrors} />
    </div>
  );
}

function LockedCodeField({
  name,
  label,
  value,
}: {
  readonly name: string;
  readonly label: string;
  readonly value: string;
}) {
  return (
    <div className={styles.field}>
      <label htmlFor={`plan-${name}`}>{label}</label>
      <input id={`plan-${name}`} name={name} type="text" value={value} readOnly />
    </div>
  );
}

function PlanFields({ context, contractOptions, mixOptions }: PlanFieldsProps) {
  const { values, fieldErrors, isKeyLocked, changeValue } = context;
  return (
    <>
      <TextInput name="shipDate" label="出荷日" context={context} readOnly={isKeyLocked} />
      {isKeyLocked ? (
        <>
          <LockedCodeField name="contractCode" label="契約" value={values.contractCode} />
          <LockedCodeField name="mixNo" label="配合" value={values.mixNo} />
        </>
      ) : (
        <>
          <CodeComboField
            label="契約"
            options={contractOptions}
            value={values.contractCode}
            onChange={(code) => changeValue('contractCode', code)}
            error={fieldErrors.contractCode}
          />
          <CodeComboField
            label="配合"
            options={mixOptions}
            value={values.mixNo}
            onChange={(code) => changeValue('mixNo', code)}
            error={fieldErrors.mixNo}
          />
        </>
      )}
      <TextInput name="plannedQuantity" label="予定数量" context={context} />
      <TextInput name="startTime" label="開始時刻" context={context} />
      <TextInput name="remarks" label="備考" context={context} />
    </>
  );
}

/** 出荷予定の編集画面。共通の Editor に予定の項目を載せる。検査の本体はサーバーのアクション。 */
export function PlanEditor({
  rows,
  shipDate,
  contractOptions,
  mixOptions,
  register,
  remove,
  onClose,
}: PlanEditorProps) {
  const formRows = useMemo(() => rows.map(toForm), [rows]);
  // 新規登録の直後は入力値に出荷No・枝番が無いので、採番した結果を覚えておく。
  const lastOutcome = useRef<PlanKey | null>(null);

  const resolveKey = useCallback((values: PlanForm): PlanKey | null => {
    if (values.shipNo !== null && values.branchNo !== null) {
      return { shipDate: values.shipDate, shipNo: values.shipNo, branchNo: values.branchNo };
    }
    return lastOutcome.current;
  }, []);

  const keyOf = useCallback(
    (values: PlanForm): string => {
      const key = resolveKey(values);
      return key === null ? `${values.shipDate}||` : planKeyToString(key);
    },
    [resolveKey],
  );

  const initialValues = useCallback(
    (): PlanForm => ({
      shipDate,
      shipNo: null,
      branchNo: null,
      contractCode: '',
      mixNo: '',
      plannedQuantity: '',
      startTime: '',
      remarks: '',
      siteName: '',
      callName: '',
    }),
    [shipDate],
  );

  const onRegister = useCallback(
    async (values: PlanForm, mode: 'new' | 'update'): Promise<Result<unknown>> => {
      const key = resolveKey(values);
      const fd = toFormData(values, mode, key);
      const parsed = planSchema.safeParse(Object.fromEntries(fd));
      if (!parsed.success) {
        const error: AppError = { kind: 'validation', fieldErrors: toFieldErrors(parsed.error) };
        return { ok: false, error };
      }
      const result = await register(fd);
      if (result.ok) lastOutcome.current = result.value;
      return result;
    },
    [register, resolveKey],
  );

  const onDelete = useCallback(
    (planKey: string) => {
      const fd = new FormData();
      fd.set('planKey', planKey);
      return remove(fd);
    },
    [remove],
  );

  const renderFields = useCallback(
    (context: EditorFieldsContext<PlanForm>) => (
      <PlanFields context={context} contractOptions={contractOptions} mixOptions={mixOptions} />
    ),
    [contractOptions, mixOptions],
  );

  return (
    <Editor<string, PlanForm>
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
  );
}
