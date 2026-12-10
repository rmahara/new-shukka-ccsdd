import type { FieldErrors } from '@/domain/result';
import styles from './FieldError.module.css';

/** 項目別エラー表示の id。入力欄の aria-describedby と対応させる。 */
export const fieldErrorId = (name: string): string => `${name}-error`;

/** 項目にエラーメッセージがあればそれを返す(空文字は「エラーなし」として扱う)。 */
const messageOf = (name: string, errors: FieldErrors): string | undefined => {
  const message = Object.hasOwn(errors, name) ? errors[name] : undefined;
  return message ? message : undefined;
};

type FieldErrorA11yProps = {
  readonly 'aria-invalid'?: true;
  readonly 'aria-describedby'?: string;
};

/**
 * 入力欄に展開して、エラー表示と関連付ける属性を返す。エラーがない項目では属性を付けない。
 * 例: `<input name="hinmei" {...fieldErrorProps('hinmei', errors)} />`
 */
export function fieldErrorProps(name: string, errors: FieldErrors): FieldErrorA11yProps {
  if (messageOf(name, errors) === undefined) return {};
  return { 'aria-invalid': true, 'aria-describedby': fieldErrorId(name) };
}

type FieldErrorProps = {
  readonly name: string;
  readonly errors: FieldErrors;
};

/** 項目別エラーを入力欄の近くに示す。エラーがない項目では何も描画しない。 */
export function FieldError({ name, errors }: FieldErrorProps) {
  const message = messageOf(name, errors);
  if (message === undefined) return null;
  return (
    <p id={fieldErrorId(name)} role="alert" className={styles.error}>
      {message}
    </p>
  );
}
