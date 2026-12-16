'use client';

import { useId, useState } from 'react';
import { MATERIAL_KINDS } from '@/domain/master/material-kind';
import type { FieldErrors } from '@/domain/result';
import type { ConditionErrors, RawCondition } from '@/domain/tanniryo/condition';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { KIJUN_FIELD_KEYS, type ConditionFieldKey } from '@/domain/tanniryo/types';
import { FieldError, fieldErrorProps } from '../FieldError';
import styles from './ConditionForm.module.css';

export interface ConditionFormProps {
  /** 入力欄の初期値。 */
  readonly initial: RawCondition;
  /** 項目別の誤り。 */
  readonly errors: ConditionErrors;
  /** 保存したことの通知を出すか。 */
  readonly saved: boolean;
  /** 「保存」。現在の入力値を渡す。保存は呼び出し側が行う。 */
  readonly onSave: (raw: RawCondition) => void;
  /** 「結果を表示」。現在の入力値を渡す。遷移は呼び出し側が行う。 */
  readonly onShow: (raw: RawCondition) => void;
}

type TextKey = Exclude<ConditionFieldKey, 'gosaDigits'>;

const GOSA_DIGITS_OPTIONS = ['0', '1', '2'] as const;
const SHIP_NO_EXAMPLE = '002-01-003';
const SHIP_NO_HINT = '入力例: 002 / 002-01 / 002-01-003(空欄は指定なし)';
const DECIMAL_TEXT_PATTERN = /^[0-9]*\.?[0-9]*$/;

/** 基準の入力値が 0 と同値(0、0.0 など。数値として読めて 0)か。 */
function isZeroKijunText(text: string): boolean {
  const trimmed = text.trim();
  if (!/[0-9]/.test(trimmed) || !DECIMAL_TEXT_PATTERN.test(trimmed)) return false;
  return Number(trimmed) === 0;
}

/** 項目別の誤りを FieldError の形(値が必ず文字列)にそろえる。 */
function toFieldErrors(errors: ConditionErrors): FieldErrors {
  const entries = Object.entries(errors).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  );
  return Object.fromEntries(entries);
}

interface FieldFrameProps {
  readonly name: ConditionFieldKey;
  readonly label: string;
  readonly inputId: string;
  readonly errors: FieldErrors;
  readonly hint?: string;
  readonly children: React.ReactNode;
}

function FieldFrame({ name, label, inputId, errors, hint, children }: FieldFrameProps) {
  return (
    <div className={styles.field}>
      <label htmlFor={inputId}>{label}</label>
      {children}
      {hint === undefined ? null : <small className={styles.hint}>{hint}</small>}
      <FieldError name={name} errors={errors} />
    </div>
  );
}

interface TextFieldProps {
  readonly name: TextKey;
  readonly label: string;
  readonly type: 'text' | 'date';
  readonly values: RawCondition;
  readonly errors: FieldErrors;
  readonly onChange: (name: TextKey, value: string) => void;
  readonly placeholder?: string;
  readonly hint?: string;
}

function TextField({
  name,
  label,
  type,
  values,
  errors,
  onChange,
  placeholder,
  hint,
}: TextFieldProps) {
  const inputId = `${useId()}-${name}`;
  return (
    <FieldFrame name={name} label={label} inputId={inputId} errors={errors} hint={hint}>
      <input
        id={inputId}
        name={name}
        type={type}
        value={values[name]}
        placeholder={placeholder}
        onChange={(event) => onChange(name, event.target.value)}
        {...fieldErrorProps(name, errors)}
      />
    </FieldFrame>
  );
}

interface SectionProps {
  readonly values: RawCondition;
  readonly errors: FieldErrors;
  readonly onChange: (name: TextKey, value: string) => void;
}

function RangeFields({ values, errors, onChange }: SectionProps) {
  const common = { values, errors, onChange };
  return (
    <fieldset className={styles.group}>
      <legend>出力範囲</legend>
      <TextField name="shipDateFrom" label="出荷日(開始)" type="date" {...common} />
      <TextField name="shipDateTo" label="出荷日(終了)" type="date" {...common} />
      <TextField
        name="shipNoFrom"
        label="出荷No(開始)"
        type="text"
        placeholder={SHIP_NO_EXAMPLE}
        hint={SHIP_NO_HINT}
        {...common}
      />
      <TextField
        name="shipNoTo"
        label="出荷No(終了)"
        type="text"
        placeholder={SHIP_NO_EXAMPLE}
        {...common}
      />
    </fieldset>
  );
}

function KijunFields({ values, errors, onChange }: SectionProps) {
  return (
    <fieldset className={styles.group}>
      <legend>合否判定基準</legend>
      {KIJUN_FIELD_KEYS.map((name, index) => (
        <TextField
          key={name}
          name={name}
          label={`${MATERIAL_KINDS[index]?.name ?? ''}(基準)`}
          type="text"
          values={values}
          errors={errors}
          onChange={onChange}
        />
      ))}
    </fieldset>
  );
}

interface PrintOptionFieldsProps {
  readonly values: RawCondition;
  readonly errors: FieldErrors;
  readonly onGosaDigitsChange: (value: string) => void;
  readonly onShowKijunChange: (checked: boolean) => void;
}

function PrintOptionFields({
  values,
  errors,
  onGosaDigitsChange,
  onShowKijunChange,
}: PrintOptionFieldsProps) {
  const selectId = `${useId()}-gosaDigits`;
  return (
    <fieldset className={styles.group}>
      <legend>印字</legend>
      <FieldFrame name="gosaDigits" label="差の桁" inputId={selectId} errors={errors}>
        <select
          id={selectId}
          name="gosaDigits"
          value={values.gosaDigits}
          onChange={(event) => onGosaDigitsChange(event.target.value)}
          {...fieldErrorProps('gosaDigits', errors)}
        >
          {GOSA_DIGITS_OPTIONS.map((digit) => (
            <option key={digit} value={digit}>
              {digit}
            </option>
          ))}
        </select>
      </FieldFrame>
      <label className={styles.check}>
        <input
          type="checkbox"
          name="showKijun"
          checked={values.showKijun}
          onChange={(event) => onShowKijunChange(event.target.checked)}
        />
        基準を印字する
      </label>
    </fieldset>
  );
}

/**
 * 出力条件の入力欄。入力中の値は部品が持ち、2 つのボタンに現在の値を渡す。
 * 保存・遷移は呼び出し側が行う。
 */
export function ConditionForm({ initial, errors, saved, onSave, onShow }: ConditionFormProps) {
  const [values, setValues] = useState<RawCondition>(initial);
  const fieldErrors = toFieldErrors(errors);
  const hasZeroKijun = KIJUN_FIELD_KEYS.some((key) => isZeroKijunText(values[key]));

  const changeText = (name: TextKey, value: string) => setValues((v) => ({ ...v, [name]: value }));

  return (
    <form className={styles.form} noValidate onSubmit={(event) => event.preventDefault()}>
      <RangeFields values={values} errors={fieldErrors} onChange={changeText} />
      <KijunFields values={values} errors={fieldErrors} onChange={changeText} />
      {hasZeroKijun ? <p className={styles.notice}>{tanniryoMessages.zeroKijunNotice}</p> : null}
      <PrintOptionFields
        values={values}
        errors={fieldErrors}
        onGosaDigitsChange={(gosaDigits) => setValues((v) => ({ ...v, gosaDigits }))}
        onShowKijunChange={(showKijun) => setValues((v) => ({ ...v, showKijun }))}
      />
      {saved ? (
        <p role="status" aria-live="polite" className={styles.success}>
          {tanniryoMessages.saved}
        </p>
      ) : null}
      <div className={styles.actions}>
        <button type="button" onClick={() => onSave(values)}>
          保存
        </button>
        <button type="button" onClick={() => onShow(values)}>
          結果を表示
        </button>
      </div>
    </form>
  );
}
