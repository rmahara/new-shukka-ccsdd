import { reportMessages } from '@/domain/report/messages';
import type { SearchParamsInput } from '@/domain/tanniryo/condition';
import { CONDITION_FIELD_KEYS } from '@/domain/tanniryo/types';
import { getDb } from '@/server/db/connection';
import {
  prepareTanniryoReport,
  renderTanniryoPdf,
  type PrepareTanniryoOutcome,
} from '@/server/report/tanniryo-report';
import {
  dispositionOf,
  failureResponse,
  HTTP_BAD_REQUEST,
  HTTP_NOT_FOUND,
  HTTP_UNPROCESSABLE,
  pdfResponse,
  textResponse,
} from '../_lib/responses';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROUTE = '/api/report/tanniryo';
// 出力条件画面と同じ検索条件のキー。これ以外(download など)は条件として扱わない
const SEARCH_KEYS: readonly string[] = [...CONDITION_FIELD_KEYS, 'showKijun'];

/** クエリから検索条件を取り出す。同名キーが重複していれば最初の値(parseCondition と同じ)。 */
function toSearchParams(query: URLSearchParams): SearchParamsInput {
  const entries: [string, string][] = [];
  for (const key of SEARCH_KEYS) {
    const value = query.get(key);
    if (value !== null) entries.push([key, value]);
  }
  return Object.fromEntries(entries);
}

type NotOk = Exclude<PrepareTanniryoOutcome, { kind: 'ok' }>;

function errorResponse(outcome: NotOk): Response {
  switch (outcome.kind) {
    case 'invalid':
      return textResponse(HTTP_BAD_REQUEST, [
        reportMessages.invalidCondition,
        ...Object.values(outcome.errors),
      ]);
    case 'empty':
      return textResponse(HTTP_NOT_FOUND, [reportMessages.noTickets]);
    case 'noPrintable':
      return textResponse(HTTP_UNPROCESSABLE, [
        reportMessages.noPrintable,
        ...outcome.skipped.map((item) => `${item.label}: ${item.reason}`),
      ]);
  }
}

export async function GET(request: Request): Promise<Response> {
  try {
    const query = new URL(request.url).searchParams;
    const db = getDb();
    const outcome = prepareTanniryoReport(db, toSearchParams(query));
    if (outcome.kind !== 'ok') return errorResponse(outcome);
    const pdf = await renderTanniryoPdf(db, outcome);
    return pdfResponse(pdf, outcome.fileName, dispositionOf(query));
  } catch (error) {
    return failureResponse(error, ROUTE);
  }
}
