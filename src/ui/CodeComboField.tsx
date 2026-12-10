'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { checkCodeSelection, type CodeOption } from '@/domain/code-match';
import type { AppError, Result } from '@/domain/result';
import styles from './CodeComboField.module.css';
import { FieldError, fieldErrorProps } from './FieldError';

export interface CodeComboFieldProps {
  readonly label: string;
  readonly options: readonly CodeOption[];
  /** 確定済みのコード。外から変わるとコード欄とコンボを合わせ直す(直近に確定した値と同じ値への戻しは検知しないので、初期化は `key` で再マウントする)。 */
  readonly value: string;
  /** 確定したコード(マスタの表記)。未確定の入力途中では呼ばない。 */
  readonly onChange: (code: string) => void;
  /** 呼び出し元が持つエラー(登録時の検査結果など)。部品内の照合エラーがあればそちらを優先する。 */
  readonly error?: string;
}

/**
 * 登録時のコード欄検査(7.10, 7.11)。domain の `checkCodeSelection` に委譲する。
 * 失敗時の `fieldErrors` のキーは label。
 */
export function validateCodeField(
  value: string,
  options: readonly CodeOption[],
  label: string,
): Result<CodeOption, AppError> {
  return checkCodeSelection(value, options, label);
}

const hasCode = (options: readonly CodeOption[], code: string): boolean =>
  options.some((option) => option.code === code);

/** コード欄の確定を判定し、エラー文言(なければ null)と確定したコードを返す。 */
function judge(
  text: string,
  options: readonly CodeOption[],
  label: string,
): { readonly code: string | null; readonly message: string | null } {
  const result = validateCodeField(text, options, label);
  if (result.ok) return { code: result.value.code, message: null };
  const message =
    result.error.kind === 'validation' ? (result.error.fieldErrors[label] ?? null) : null;
  return { code: null, message };
}

/**
 * コード欄(テキスト)とコンボ(選択)の組(7.8〜7.11)。
 * 入力途中の文字列は部品内で持ち、Enter かフォーカス離脱で確定したときだけ `onChange` を呼ぶ。
 * 未登録の入力は欄に残してエラーを示す。
 */
export function CodeComboField({ label, options, value, onChange, error }: CodeComboFieldProps) {
  const id = useId();
  const [text, setText] = useState(value);
  const [selected, setSelected] = useState(hasCode(options, value) ? value : '');
  const [message, setMessage] = useState<string | null>(null);
  // 最後に確定(または外から受け取った)コード。外からの変更の検出と、同じコードでの再通知の抑止に使う。
  const [settled, setSettled] = useState(value);

  if (value !== settled) {
    setSettled(value);
    setText(value);
    setSelected(hasCode(options, value) ? value : '');
    setMessage(null);
  }

  const settle = (code: string) => {
    if (code === settled) return;
    setSettled(code);
    onChange(code);
  };

  const confirm = (showEmptyError: boolean) => {
    const { code, message: errorMessage } = judge(text, options, label);
    if (code !== null) {
      setText(code);
      setSelected(code);
      setMessage(null);
      settle(code);
      return;
    }
    setSelected('');
    if (text.trim() === '') {
      setMessage(showEmptyError ? errorMessage : null);
    } else {
      setMessage(errorMessage);
    }
    settle('');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    // 日本語 IME の変換確定の Enter では何もしない。
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    confirm(true);
  };

  const handleSelect = (code: string) => {
    setSelected(code);
    setText(code);
    setMessage(null);
    settle(code);
  };

  const shownMessage = message ?? (error === undefined || error === '' ? null : error);
  const errors = shownMessage === null ? {} : { [id]: shownMessage };

  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}</label>
      <div className={styles.controls}>
        <input
          id={id}
          type="text"
          className={styles.code}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setMessage(null);
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => confirm(false)}
          {...fieldErrorProps(id, errors)}
        />
        <select
          aria-label={`${label}の一覧`}
          value={selected}
          onChange={(event) => handleSelect(event.target.value)}
        >
          <option value="">選択してください</option>
          {options.map((option) => (
            <option key={option.code} value={option.code}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      <FieldError name={id} errors={errors} />
    </div>
  );
}
