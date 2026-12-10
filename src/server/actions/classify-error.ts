import type { AppError } from '@/domain/result';
import { mapDbError } from '@/server/db/error-map';

/** handler が投げる。更新・削除の対象がすでに無いことを表し、not_found に変換される。 */
export class NotFoundError extends Error {
  constructor(message = '対象のデータが見つかりません') {
    super(message);
    this.name = 'NotFoundError';
  }
}

type OverridableKind = 'conflict' | 'reference' | 'not_found';
export type ActionMessages = Partial<Record<OverridableKind, string>>;

export const DEFAULT_MESSAGES: Readonly<Record<OverridableKind, string>> = {
  conflict: 'すでに登録されています',
  reference: '関連するデータがあるため操作できません',
  not_found: 'ほかの利用者が削除した可能性があります',
};

/** 内部情報を含まない固定文言(9.1〜9.3)。リクエスト ID は含めず、ログ側にのみ残す。 */
export const BUSY_MESSAGE = 'ほかの操作と重なりました。少し待ってからもう一度お試しください。';
export const UNAVAILABLE_MESSAGE = 'データの保存先に接続できません。管理者にお問い合わせください。';
export const UNEXPECTED_MESSAGE = '処理に失敗しました。時間をおいて再度お試しください。';

export interface Classified {
  readonly error: AppError;
  /** unexpected / unavailable のみ詳細をログに残す(busy などの通常運用の失敗は残さない)。 */
  readonly shouldLog: boolean;
}

/** バンドルでクラスが二重になっても判定できるよう、instanceof に加えて name も見る。 */
function isNotFound(error: unknown): boolean {
  return (
    error instanceof NotFoundError || (error instanceof Error && error.name === 'NotFoundError')
  );
}

/** 例外を AppError に分類する。 */
export function classifyError(error: unknown, messages: ActionMessages | undefined): Classified {
  if (isNotFound(error)) {
    const message = messages?.not_found ?? DEFAULT_MESSAGES.not_found;
    return { error: { kind: 'not_found', message }, shouldLog: false };
  }
  const { kind } = mapDbError(error);
  switch (kind) {
    case 'conflict':
    case 'reference':
      return {
        error: { kind, message: messages?.[kind] ?? DEFAULT_MESSAGES[kind] },
        shouldLog: false,
      };
    case 'busy':
      return { error: { kind: 'busy', message: BUSY_MESSAGE }, shouldLog: false };
    case 'unavailable':
      return { error: { kind: 'unavailable', message: UNAVAILABLE_MESSAGE }, shouldLog: true };
    default:
      return { error: { kind: 'unexpected', message: UNEXPECTED_MESSAGE }, shouldLog: true };
  }
}
