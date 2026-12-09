/** フィールド名 → 日本語メッセージ。画面とサーバーで共有する検証エラーの形。 */
export type FieldErrors = Readonly<Record<string, string>>;

/** 業務上起こり得る失敗の種別(判別共用体)。利用者向けメッセージに内部情報を含めない。 */
export type AppError =
  | { readonly kind: 'validation'; readonly fieldErrors: FieldErrors }
  | { readonly kind: 'conflict'; readonly message: string }
  | { readonly kind: 'reference'; readonly message: string }
  | { readonly kind: 'not_found'; readonly message: string }
  | { readonly kind: 'busy'; readonly message: string }
  | { readonly kind: 'unavailable'; readonly message: string }
  | { readonly kind: 'unexpected'; readonly message: string };

export type Result<T, E = AppError> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });

export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

/** switch の default で呼び、種別の網羅漏れを型検査で検出する。 */
export function assertNever(value: never): never {
  throw new Error(`未処理の種別です: ${JSON.stringify(value)}`);
}
