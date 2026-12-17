import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { flattenRows, layoutTicket } from '@/domain/report/tanniryo-layout';
import { ticketKeyToString, type TicketKey } from '@/domain/shukka/keys';
import { FORMULA_LINES } from '@/domain/tanniryo/formulas';
import type { Db } from '@/server/db/connection';
import { seedSampleData } from '@/server/db/seed';
import { prepareNonyusho, renderNonyushoPdf } from '@/server/report/nonyusho-report';
import { prepareTanniryoReport, renderTanniryoPdf } from '@/server/report/tanniryo-report';
import { openTempDb, type TempDb } from './shukka-fixtures';

// 6.3 サンプルの全伝票での整合確認(要件 6.8、9.2、9.3、9.5)。
// 本番の経路(計算 → レイアウト → PDF)で処理し、レイアウトのページ数と PDF のページ数、
// 行の収まり、納入書の用紙(A5 横 1 ページ)を確認する。

const A5_LANDSCAPE = { width: 595.28, height: 419.53 };
const SIZE_TOLERANCE = 1;
const LONG_TEST_TIMEOUT_MS = 180_000;

type PdfDocument = {
  readonly numPages: number;
  getPage(
    n: number,
  ): Promise<{ getViewport(p: { scale: number }): { width: number; height: number } }>;
};

async function openPdf(bytes: Buffer): Promise<PdfDocument> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const params = {
    data: new Uint8Array(bytes),
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  };
  return pdfjs.getDocument(params).promise;
}

function listTicketKeys(db: Db): readonly TicketKey[] {
  const rows = db
    .prepare(
      'SELECT ship_date, ship_no, branch_no, ticket_seq FROM shipment_tickets ' +
        'ORDER BY ship_date, ship_no, branch_no, ticket_seq',
    )
    .all() as {
    ship_date: string;
    ship_no: number;
    branch_no: number;
    ticket_seq: number;
  }[];
  return rows.map((row) => ({
    shipDate: row.ship_date,
    shipNo: row.ship_no,
    branchNo: row.branch_no,
    ticketSeq: row.ticket_seq,
  }));
}

function allPeriodParams(db: Db, showKijun: boolean): Record<string, string> {
  const bounds = db
    .prepare('SELECT MIN(ship_date) AS min_date, MAX(ship_date) AS max_date FROM shipment_tickets')
    .get() as { min_date: string; max_date: string };
  return {
    shipDateFrom: bounds.min_date,
    shipDateTo: bounds.max_date,
    showKijun: showKijun ? '1' : '0',
  };
}

let temp: TempDb;
beforeAll(() => {
  temp = openTempDb();
  seedSampleData(temp.db);
});
afterAll(() => temp.cleanup());

describe('サンプル全伝票の単位量計量印字記録の整合', () => {
  it.each([
    ['基準あり', true],
    ['基準なし', false],
  ])(
    '%s: レイアウトのページ数の合計と PDF のページ数が一致し、行がすべてページ内に収まる',
    async (_label, showKijun) => {
      const outcome = prepareTanniryoReport(temp.db, allPeriodParams(temp.db, showKijun));
      if (outcome.kind !== 'ok') throw new Error(`準備が ok にならない: ${outcome.kind}`);
      expect(outcome.tables.length).toBeGreaterThan(0);

      let expectedPages = 0;
      for (const table of outcome.tables) {
        const layout = layoutTicket(table, FORMULA_LINES.length);
        expectedPages += layout.pageCount;
        expect(layout.rows).toHaveLength(flattenRows(table).length);
        expect(layout.rows.map((row) => row.rowIndex)).toEqual(
          layout.rows.map((_row, index) => index),
        );
        for (const row of layout.rows) {
          expect(row.top + row.height).toBeLessThanOrEqual(layout.pageBottoms[row.pageInTicket]!);
        }
      }

      const pdf = await renderTanniryoPdf(temp.db, outcome);
      expect((await openPdf(pdf)).numPages).toBe(expectedPages);
    },
    LONG_TEST_TIMEOUT_MS,
  );

  it('載せられない伝票には、位置と理由が空でない形で返る', () => {
    const outcome = prepareTanniryoReport(temp.db, allPeriodParams(temp.db, true));
    if (outcome.kind !== 'ok') throw new Error(`準備が ok にならない: ${outcome.kind}`);
    for (const skipped of outcome.skipped) {
      expect(skipped.label).not.toBe('');
      expect(skipped.reason).not.toBe('');
    }
  });
});

describe('サンプル全伝票の納入書の整合', () => {
  it(
    '全伝票で準備と PDF 化が成功し、各 PDF が A5 横 1 ページになる',
    async () => {
      const keys = listTicketKeys(temp.db);
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        const keyText = ticketKeyToString(key);
        const outcome = prepareNonyusho(temp.db, keyText);
        if (outcome.kind !== 'ok') throw new Error(`${keyText}: ${outcome.kind}`);
        const doc = await openPdf(await renderNonyushoPdf(outcome.data, outcome.fileName));
        expect(doc.numPages, keyText).toBe(1);
        const viewport = (await doc.getPage(1)).getViewport({ scale: 1 });
        expect(Math.abs(viewport.width - A5_LANDSCAPE.width)).toBeLessThan(SIZE_TOLERANCE);
        expect(Math.abs(viewport.height - A5_LANDSCAPE.height)).toBeLessThan(SIZE_TOLERANCE);
      }
    },
    LONG_TEST_TIMEOUT_MS,
  );
});
