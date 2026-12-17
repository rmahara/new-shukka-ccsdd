import { contentDisposition } from '@/domain/report/file-names';
import { reportMessages } from '@/domain/report/messages';
import { getLogger } from '@/server/logging/logger';

// 帳票ルート共通の応答の組み立て。ここにはルート固有の判断を置かない。
// フレーム表示を妨げるヘッダ(X-Frame-Options など)は、意図して付けない。

const DOWNLOAD_PARAM = 'download';
const DOWNLOAD_ON = '1';
const NO_STORE = 'no-store';

export const HTTP_BAD_REQUEST = 400;
export const HTTP_NOT_FOUND = 404;
export const HTTP_UNPROCESSABLE = 422;
const HTTP_SERVER_ERROR = 500;

/** `?download=1` のときだけ attachment、それ以外は inline。 */
export function dispositionOf(params: URLSearchParams): 'inline' | 'attachment' {
  return params.get(DOWNLOAD_PARAM) === DOWNLOAD_ON ? 'attachment' : 'inline';
}

export function pdfResponse(
  pdf: Uint8Array,
  fileName: string,
  disposition: 'inline' | 'attachment',
): Response {
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': contentDisposition(fileName, disposition),
      'Cache-Control': NO_STORE,
    },
  });
}

/** 日本語のプレーンテキストで返すエラー。 */
export function textResponse(status: number, lines: readonly string[]): Response {
  return new Response(lines.join('\n'), {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': NO_STORE },
  });
}

/** 生成の失敗。詳細はサーバーのログだけに残し、本文には出さない。 */
export function failureResponse(error: unknown, route: string): Response {
  getLogger().error({ err: error, route }, '帳票の作成に失敗しました');
  return textResponse(HTTP_SERVER_ERROR, [reportMessages.generationFailed]);
}
