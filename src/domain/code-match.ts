import { err, ok, type AppError, type Result } from '@/domain/result';

export interface CodeOption {
  readonly code: string;
  readonly label: string;
}

export type CodeMatch =
  /** コード欄をマスタ表記に直す。 */
  | { readonly kind: 'matched'; readonly option: CodeOption }
  /** 入力は欄に残す。 */
  | { readonly kind: 'unregistered'; readonly input: string };

const normalizeCase = (value: string): string => value.toLowerCase();

/**
 * コード欄の入力をマスタと照合する(7.8)。
 * 前後の空白と大文字小文字を無視し、完全一致を優先する。空入力は対象外として null を返す。
 */
export function matchCode(input: string, options: readonly CodeOption[]): CodeMatch | null {
  const trimmed = input.trim();
  if (trimmed === '') return null;

  const exact = options.find((option) => option.code === trimmed);
  const found =
    exact ?? options.find((option) => normalizeCase(option.code) === normalizeCase(trimmed));

  return found ? { kind: 'matched', option: found } : { kind: 'unregistered', input };
}

const validationError = (label: string, message: string): AppError => ({
  kind: 'validation',
  fieldErrors: { [label]: message },
});

/**
 * 登録時のコード欄検査。空(7.10)と未登録(7.11)を日本語メッセージの検証エラーで返す。
 * エラーの項目キーには label を用いる。
 */
export function checkCodeSelection(
  input: string,
  options: readonly CodeOption[],
  label: string,
): Result<CodeOption, AppError> {
  const matched = matchCode(input, options);
  if (matched === null) {
    return err(validationError(label, `${label}を入力するか、一覧から選んでください。`));
  }
  if (matched.kind === 'unregistered') {
    return err(validationError(label, `未登録の${label}です(${matched.input.trim()})。`));
  }
  return ok(matched.option);
}
