import { reportMessages } from '@/domain/report/messages';
import { getDb } from '@/server/db/connection';
import { prepareNonyusho, renderNonyushoPdf } from '@/server/report/nonyusho-report';
import {
  dispositionOf,
  failureResponse,
  HTTP_BAD_REQUEST,
  HTTP_NOT_FOUND,
  pdfResponse,
  textResponse,
} from '../_lib/responses';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROUTE = '/api/report/nonyusho';
const TICKET_PARAM = 'ticket';

export async function GET(request: Request): Promise<Response> {
  try {
    const query = new URL(request.url).searchParams;
    const outcome = prepareNonyusho(getDb(), query.get(TICKET_PARAM) ?? undefined);
    if (outcome.kind === 'invalidKey') {
      return textResponse(HTTP_BAD_REQUEST, [reportMessages.invalidTicketKey]);
    }
    if (outcome.kind === 'notFound') {
      return textResponse(HTTP_NOT_FOUND, [reportMessages.nonyushoNotFound]);
    }
    const pdf = await renderNonyushoPdf(outcome.data, outcome.fileName);
    return pdfResponse(pdf, outcome.fileName, dispositionOf(query));
  } catch (error) {
    return failureResponse(error, ROUTE);
  }
}
