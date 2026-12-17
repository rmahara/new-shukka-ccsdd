import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sanitizeFileNamePart } from '@/domain/report/file-names';
import { ticketKeyToString, type TicketKey } from '@/domain/shukka/keys';
import type { Db } from '@/server/db/connection';
import { seedSampleData } from '@/server/db/seed';
import { prepareNonyusho, renderNonyushoPdf } from '@/server/report/nonyusho-report';
import { prepareTanniryoReport, renderTanniryoPdf } from '@/server/report/tanniryo-report';
import { openTempDb, type TempDb } from './shukka-fixtures';

// 6.3 目視比較用の PDF の書き出し。REPORT_SAMPLES=1 のときだけ実行する(通常はスキップ)。
// 出力先: test-results/report-samples/(.gitignore 済み)

const ENABLED = process.env.REPORT_SAMPLES === '1';
const OUTPUT_DIR = join('test-results', 'report-samples');
const PDF_MAGIC = '%PDF';
const LONG_TEST_TIMEOUT_MS = 180_000;

async function pageCountOf(file: string): Promise<number> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const params = {
    data: new Uint8Array(readFileSync(file)),
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  };
  return (await pdfjs.getDocument(params).promise).numPages;
}

function expectValidPdfFile(file: string): Promise<number> {
  expect(readFileSync(file).subarray(0, PDF_MAGIC.length).toString('latin1')).toBe(PDF_MAGIC);
  return pageCountOf(file);
}

function listTicketKeys(db: Db): readonly TicketKey[] {
  const rows = db
    .prepare(
      'SELECT ship_date, ship_no, branch_no, ticket_seq FROM shipment_tickets ' +
        'ORDER BY ship_date, ship_no, branch_no, ticket_seq',
    )
    .all() as { ship_date: string; ship_no: number; branch_no: number; ticket_seq: number }[];
  return rows.map((row) => ({
    shipDate: row.ship_date,
    shipNo: row.ship_no,
    branchNo: row.branch_no,
    ticketSeq: row.ticket_seq,
  }));
}

function sampleFileName(key: TicketKey): string {
  const shipNo = `${String(key.shipNo).padStart(3, '0')}-${String(key.branchNo).padStart(2, '0')}`;
  const parts = [key.shipDate, shipNo, String(key.ticketSeq)].map(sanitizeFileNamePart);
  return `nonyusho_${parts.join('_')}.pdf`;
}

describe.skipIf(!ENABLED)('目視比較用のサンプル PDF の書き出し(REPORT_SAMPLES=1)', () => {
  let temp: TempDb;
  beforeAll(() => {
    temp = openTempDb();
    seedSampleData(temp.db);
    mkdirSync(OUTPUT_DIR, { recursive: true });
  });
  afterAll(() => temp.cleanup());

  it.each([
    ['tanniryo-with-kijun.pdf', '1'],
    ['tanniryo-without-kijun.pdf', '0'],
  ])(
    '単位量計量印字記録を %s に書き出す',
    async (fileName, showKijun) => {
      const bounds = temp.db
        .prepare('SELECT MIN(ship_date) AS a, MAX(ship_date) AS b FROM shipment_tickets')
        .get() as { a: string; b: string };
      const outcome = prepareTanniryoReport(temp.db, {
        shipDateFrom: bounds.a,
        shipDateTo: bounds.b,
        showKijun,
      });
      if (outcome.kind !== 'ok') throw new Error(`準備が ok にならない: ${outcome.kind}`);
      const file = join(OUTPUT_DIR, fileName);
      writeFileSync(file, await renderTanniryoPdf(temp.db, outcome));
      expect(await expectValidPdfFile(file)).toBeGreaterThanOrEqual(1);
    },
    LONG_TEST_TIMEOUT_MS,
  );

  it(
    '全伝票の納入書を nonyusho_{出荷日}_{出荷No-枝番}_{伝票No}.pdf に書き出す',
    async () => {
      const keys = listTicketKeys(temp.db);
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        const outcome = prepareNonyusho(temp.db, ticketKeyToString(key));
        if (outcome.kind !== 'ok') throw new Error(`${ticketKeyToString(key)}: ${outcome.kind}`);
        const file = join(OUTPUT_DIR, sampleFileName(key));
        writeFileSync(file, await renderNonyushoPdf(outcome.data, outcome.fileName));
        expect(await expectValidPdfFile(file)).toBeGreaterThanOrEqual(1);
      }
    },
    LONG_TEST_TIMEOUT_MS,
  );
});
