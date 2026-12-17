import { nonyushoFileName } from '@/domain/report/file-names';
import { buildNonyushoData } from '@/domain/report/nonyusho-data';
import { layoutNonyusho } from '@/domain/report/nonyusho-layout';
import type { NonyushoData } from '@/domain/report/nonyusho-types';
import { parseTicketKey } from '@/domain/shukka/keys';
import type { Db } from '@/server/db/connection';
import { loadNonyushoInput } from '@/server/db/nonyusho-repo';
import { NONE } from '@/server/db/tickets-repo';
import { renderPdf } from './pdf-renderer';

// 納入書の帳票の準備(キーの検証 → 登録済みの元データの読み込み → 組み立て)と PDF 化。
// 読み取りのみ。入力欄の未登録の値は使わず、常に DB の内容を読む。

export type PrepareNonyushoOutcome =
  | { readonly kind: 'invalidKey' }
  | { readonly kind: 'notFound' }
  | { readonly kind: 'ok'; readonly data: NonyushoData; readonly fileName: string };

const PDF_EXTENSION_PATTERN = /\.pdf$/i;

/**
 * 伝票キー文字列(`2026-12-01|1|1|1`)の検証 → 元データの読み込み → 納入書の項目の組み立て。
 * DB の例外は握りつぶさず呼び出し側へ伝える。
 */
export function prepareNonyusho(db: Db, ticketKeyText: string | undefined): PrepareNonyushoOutcome {
  const key = ticketKeyText === undefined ? null : parseTicketKey(ticketKeyText);
  if (key === null) return { kind: 'invalidKey' };
  const input = loadNonyushoInput(db, key);
  if (input === NONE) return { kind: 'notFound' };
  return {
    kind: 'ok',
    data: buildNonyushoData(input),
    fileName: nonyushoFileName(input.shipDate, input.shipNoText, input.ticketSeq),
  };
}

/** レイアウトして PDF にする(A5 横 1 ページ)。フォントや描画の例外はそのまま伝える。 */
export async function renderNonyushoPdf(data: NonyushoData, fileName: string): Promise<Buffer> {
  return renderPdf([layoutNonyusho({ data })], {
    title: fileName.replace(PDF_EXTENSION_PATTERN, ''),
  });
}
