'use client';

import { useCallback } from 'react';
import { contractSchema, type ContractRow } from '@/domain/master/contract';
import { err, type AppError, type Result } from '@/domain/result';
import { toFieldErrors } from '@/domain/validation';
import { Editor, type EditorColumn, type EditorFieldsContext } from '../Editor';
import { FieldError, fieldErrorProps } from '../FieldError';
import styles from './ContractEditor.module.css';

export interface ContractEditorProps {
  readonly rows: readonly ContractRow[];
  readonly register: (fd: FormData) => Promise<Result<ContractRow>>;
  readonly remove: (fd: FormData) => Promise<Result<null>>;
  readonly onClose: () => void;
}

type TextField = keyof ContractRow;

const KEY_FIELDS = ['contractCode'] as const;

/** 入力欄の定義。キー項目は更新状態で固定される。 */
const FIELDS: readonly { readonly name: TextField; readonly label: string }[] = [
  { name: 'contractCode', label: '契約コード' },
  { name: 'contractorName', label: '施工者名' },
  { name: 'siteName', label: '現場名' },
  { name: 'siteAddress', label: '現場住所' },
  { name: 'phone', label: '電話番号' },
  { name: 'remarks', label: '備考' },
];

const COLUMNS: readonly EditorColumn<ContractRow>[] = [
  { label: '契約コード', render: (row) => row.contractCode },
  { label: '施工者名', render: (row) => row.contractorName ?? '' },
  { label: '現場名', render: (row) => row.siteName ?? '' },
];

/** 入力欄は常に文字列として扱うため、初期値は空文字にする。 */
const initialValues = (): ContractRow => ({
  contractCode: '',
  contractorName: '',
  siteName: '',
  siteAddress: '',
  phone: '',
  remarks: '',
});

const keyOf = (row: ContractRow): string => row.contractCode;

/** 入力値(未加工)から FormData を組む。サーバーが同じ検証をやり直す。 */
function toFormData(values: ContractRow, extra: Readonly<Record<string, string>>): FormData {
  const fd = new FormData();
  for (const { name } of FIELDS) fd.set(name, values[name] ?? '');
  for (const [name, value] of Object.entries(extra)) fd.set(name, value);
  return fd;
}

function renderFields({
  values,
  fieldErrors,
  isKeyLocked,
  changeValue,
}: EditorFieldsContext<ContractRow>) {
  return (
    <>
      {FIELDS.map(({ name, label }) => (
        <div key={name} className={styles.field}>
          <label htmlFor={`contract-${name}`}>{label}</label>
          <input
            id={`contract-${name}`}
            name={name}
            type="text"
            value={values[name] ?? ''}
            readOnly={isKeyLocked && name === 'contractCode'}
            onChange={(event) => changeValue(name, event.target.value)}
            {...fieldErrorProps(name, fieldErrors)}
          />
          <FieldError name={name} errors={fieldErrors} />
        </div>
      ))}
    </>
  );
}

/** 契約の編集画面。共通の Editor に契約の項目を載せ、登録前に domain の検証をかける。 */
export function ContractEditor({ rows, register, remove, onClose }: ContractEditorProps) {
  const onRegister = useCallback(
    async (values: ContractRow, mode: 'new' | 'update'): Promise<Result<unknown>> => {
      const parsed = contractSchema.safeParse(values);
      if (!parsed.success) {
        const error: AppError = { kind: 'validation', fieldErrors: toFieldErrors(parsed.error) };
        return err(error);
      }
      return register(toFormData(values, { mode }));
    },
    [register],
  );
  const onDelete = useCallback(
    (contractCode: string) => {
      const fd = new FormData();
      fd.set('contractCode', contractCode);
      return remove(fd);
    },
    [remove],
  );

  return (
    <Editor<string, ContractRow>
      rows={rows}
      keyOf={keyOf}
      initialValues={initialValues}
      onRegister={onRegister}
      onDelete={onDelete}
      keyFields={KEY_FIELDS}
      columns={COLUMNS}
      renderFields={renderFields}
      onClose={onClose}
    />
  );
}
