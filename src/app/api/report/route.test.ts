// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tanniryoFileName } from '@/domain/report/file-names';
import { reportMessages } from '@/domain/report/messages';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { closeDb, registerDb } from '@/server/db/connection';
import { seedSampleData } from '@/server/db/seed';
import { openTempDb, type TempDb } from '../../../../tests/shukka-fixtures';
import { GET as getNonyusho } from './nonyusho/route';
import { GET as getTanniryo } from './tanniryo/route';

const loggerError = vi.hoisted(() => vi.fn());
vi.mock('@/server/logging/logger', () => ({ getLogger: () => ({ error: loggerError }) }));
vi.mock('@/server/report/pdf-renderer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/report/pdf-renderer')>();
  return { ...actual, renderPdf: vi.fn(actual.renderPdf) };
});

import { renderPdf } from '@/server/report/pdf-renderer';

const FROM = '2026-12-01';
const TO = '2026-12-07';
const BASE = 'http://localhost:3199/api/report';
const TANNIRYO_QUERY = `shipDateFrom=${FROM}&shipDateTo=${TO}`;
const SAMPLE_TICKET = '2026-12-01|1|1|1';
const PDF_MAGIC = '%PDF';

const tanniryo = (query: string): Promise<Response> =>
  getTanniryo(new Request(`${BASE}/tanniryo?${query}`));
const nonyusho = (query: string): Promise<Response> =>
  getNonyusho(new Request(`${BASE}/nonyusho?${query}`));
const ticketQuery = (key: string): string => `ticket=${encodeURIComponent(key)}`;

async function head(response: Response): Promise<string> {
  return Buffer.from(await response.arrayBuffer())
    .subarray(0, PDF_MAGIC.length)
    .toString('latin1');
}

function expectNoStore(response: Response): void {
  expect(response.headers.get('Cache-Control')).toBe('no-store');
}

function expectNoFrameBlocking(response: Response): void {
  expect(response.headers.get('X-Frame-Options')).toBeNull();
  expect(response.headers.get('Content-Security-Policy')).toBeNull();
}

function expectTextError(response: Response, status: number): void {
  expect(response.status).toBe(status);
  expect(response.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
  expectNoStore(response);
  expectNoFrameBlocking(response);
}

describe('app/api/report', () => {
  let temp: TempDb;

  beforeEach(() => {
    loggerError.mockClear();
    temp = openTempDb();
    registerDb(temp.db);
    seedSampleData(temp.db);
  });

  afterEach(() => {
    closeDb();
    temp.cleanup();
  });

  describe('GET /api/report/tanniryo', () => {
    it('PDF を inline で返す(application/pdf、%PDF、ファイル名、no-store)', async () => {
      const response = await tanniryo(TANNIRYO_QUERY);
      const fileName = tanniryoFileName(FROM, TO);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/pdf');
      const disposition = response.headers.get('Content-Disposition') ?? '';
      expect(disposition).toMatch(/^inline; filename="[\x20-\x7e]+\.pdf"; /);
      expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent(fileName)}`);
      expectNoStore(response);
      expectNoFrameBlocking(response);
      expect(await head(response)).toBe(PDF_MAGIC);
    });

    it('download=1 で attachment にする(download は検索条件に影響しない)', async () => {
      const response = await tanniryo(`${TANNIRYO_QUERY}&download=1`);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; /);
    });

    it('download が 1 以外なら inline のまま', async () => {
      const response = await tanniryo(`${TANNIRYO_QUERY}&download=0`);
      expect(response.headers.get('Content-Disposition')).toMatch(/^inline; /);
    });

    it('条件の誤りは 400 で、項目別のメッセージを本文に含める', async () => {
      const response = await tanniryo('shipDateFrom=abc&shipDateTo=2026-12-07');
      expectTextError(response, 400);
      const body = await response.text();
      expect(body).toContain(reportMessages.invalidCondition);
      expect(body).toContain(tanniryoMessages.shipDateFormat);
    });

    it('対象なしは 404', async () => {
      const response = await tanniryo('shipDateFrom=2030-01-01&shipDateTo=2030-01-02');
      expectTextError(response, 404);
      expect(await response.text()).toBe(reportMessages.noTickets);
    });

    it('すべて計算できないときは 422 で、理由を伝票ごとに本文へ出す', async () => {
      temp.db.prepare('UPDATE shipment_tickets SET mix_no = NULL').run();
      const response = await tanniryo(TANNIRYO_QUERY);
      expectTextError(response, 422);
      const body = await response.text();
      expect(body).toContain(reportMessages.noPrintable);
      expect(body).toContain(tanniryoMessages.failedMixNotFound);
      expect(body).toContain('2026/12/01 出荷No-枝番');
    });

    it('生成が失敗したら 500 で定型文だけを返し、詳細はログに残す', async () => {
      vi.mocked(renderPdf).mockRejectedValueOnce(new Error('secret /var/db/shukka.db SELECT 1'));
      const response = await tanniryo(TANNIRYO_QUERY);
      expectTextError(response, 500);
      const body = await response.text();
      expect(body).toBe(reportMessages.generationFailed);
      expect(body).not.toContain('secret');
      expect(loggerError).toHaveBeenCalledTimes(1);
      const [fields, message] = loggerError.mock.calls[0] as [
        { err: Error; route: string },
        string,
      ];
      expect(fields.err.message).toContain('secret');
      expect(fields.route).toBe('/api/report/tanniryo');
      expect(message).toBe('帳票の作成に失敗しました');
    });

    it('DB の取得に失敗しても 500 の定型文を返す', async () => {
      closeDb();
      temp.db.close();
      const response = await tanniryo(TANNIRYO_QUERY);
      expectTextError(response, 500);
      expect(await response.text()).toBe(reportMessages.generationFailed);
      expect(loggerError).toHaveBeenCalledTimes(1);
    });
  });

  describe('GET /api/report/nonyusho', () => {
    it('PDF を inline で返す(納入書_ のファイル名、%PDF、no-store)', async () => {
      const response = await nonyusho(ticketQuery(SAMPLE_TICKET));
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/pdf');
      const disposition = response.headers.get('Content-Disposition') ?? '';
      expect(disposition).toMatch(/^inline; filename="_+2026-12-01_[\x20-\x7e]+\.pdf"; /);
      expect(disposition).toContain(`filename*=UTF-8''${encodeURIComponent('納入書_2026-12-01_')}`);
      expectNoStore(response);
      expectNoFrameBlocking(response);
      expect(await head(response)).toBe(PDF_MAGIC);
    });

    it('download=1 で attachment にする', async () => {
      const response = await nonyusho(`${ticketQuery(SAMPLE_TICKET)}&download=1`);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; /);
    });

    it.each([
      ['ticket が無い', ''],
      ['形が不正', ticketQuery('abc')],
    ])('キーが不正(%s)は 400', async (_label, query) => {
      const response = await nonyusho(query);
      expectTextError(response, 400);
      expect(await response.text()).toBe(reportMessages.invalidTicketKey);
    });

    it('伝票が無ければ 404', async () => {
      const response = await nonyusho(ticketQuery('2026-12-01|9|9|9'));
      expectTextError(response, 404);
      expect(await response.text()).toBe(reportMessages.nonyushoNotFound);
    });

    it('生成が失敗したら 500 で定型文だけを返し、詳細はログに残す', async () => {
      vi.mocked(renderPdf).mockRejectedValueOnce(new Error('font /assets/fonts/x.ttf missing'));
      const response = await nonyusho(ticketQuery(SAMPLE_TICKET));
      expectTextError(response, 500);
      const body = await response.text();
      expect(body).toBe(reportMessages.generationFailed);
      expect(body).not.toContain('font');
      expect(loggerError).toHaveBeenCalledTimes(1);
      const [fields] = loggerError.mock.calls[0] as [{ route: string }];
      expect(fields.route).toBe('/api/report/nonyusho');
    });
  });
});
