import { describe, expect, it } from 'vitest';
import { assertNever, err, ok, type AppError, type Result } from '@/domain/result';

const describeError = (error: AppError): string => {
  switch (error.kind) {
    case 'validation':
      return Object.values(error.fieldErrors).join(',');
    case 'conflict':
    case 'reference':
    case 'not_found':
    case 'busy':
    case 'unavailable':
    case 'unexpected':
      return error.message;
    default:
      return assertNever(error);
  }
};

describe('Result', () => {
  it('ok は成功の値を持つ', () => {
    const result: Result<number> = ok(1);
    expect(result).toEqual({ ok: true, value: 1 });
  });

  it('err は失敗のエラーを持つ', () => {
    const result: Result<number> = err({ kind: 'busy', message: '再度お試しください。' });
    expect(result).toEqual({ ok: false, error: { kind: 'busy', message: '再度お試しください。' } });
  });
});

describe('AppError', () => {
  it('validation は項目名からメッセージへの対応を持つ', () => {
    const error: AppError = {
      kind: 'validation',
      fieldErrors: { name: '名前を入力してください。' },
    };
    expect(describeError(error)).toBe('名前を入力してください。');
  });

  it('メッセージを持つ種別はメッセージを返す', () => {
    const kinds = [
      'conflict',
      'reference',
      'not_found',
      'busy',
      'unavailable',
      'unexpected',
    ] as const;
    for (const kind of kinds) {
      expect(describeError({ kind, message: kind })).toBe(kind);
    }
  });

  it('全種別を網羅しない分岐は型検査で失敗する', () => {
    const incomplete = (error: AppError): string => {
      switch (error.kind) {
        case 'validation':
          return 'v';
        default:
          // @ts-expect-error 残りの種別が未処理のため、never に代入できない
          return assertNever(error);
      }
    };
    expect(incomplete({ kind: 'validation', fieldErrors: {} })).toBe('v');
    expect(() => incomplete({ kind: 'busy', message: 'x' })).toThrow();
  });
});
