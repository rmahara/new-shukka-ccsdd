import type { z } from 'zod';
import type { FieldErrors } from '../result';

/**
 * ZodError を「項目名 → 日本語メッセージ」に変換する。項目名は issue.path の先頭。
 * 同じ項目に複数の誤りがあれば最初のものを採り、項目を特定できない誤り(path が空)は含めない。
 */
export function toFieldErrors(error: z.ZodError): FieldErrors {
  const result: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (key === undefined) continue;
    const name = String(key);
    if (!Object.hasOwn(result, name)) result[name] = issue.message;
  }
  return result;
}
