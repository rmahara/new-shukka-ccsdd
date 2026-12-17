import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nonyushoFileName } from '@/domain/report/file-names';
import { reportMessages } from '@/domain/report/messages';
import { closeDb, registerDb, type Db } from '@/server/db/connection';
import { seedSampleData } from '@/server/db/seed';
import { openTempDb, type TempDb } from '../../../../tests/shukka-fixtures';
import NonyushoPage, { dynamic } from './page';

const TICKET = '2026-12-01|1|1|1';
const FILE_NAME = nonyushoFileName('2026-12-01', '001-01', 1);
const TICKETS_PATH = '/shukka/tickets';

type Params = Readonly<Record<string, string | readonly string[] | undefined>>;

const renderPage = async (params: Params) =>
  render(
    await NonyushoPage({
      searchParams: Promise.resolve(params) as Promise<{ ticket?: string | string[] }>,
    }),
  );

function backLink(label: string): HTMLElement {
  return screen.getByRole('link', { name: label });
}

/** すべてのテーブルの中身。画面を開いても変わらないことの確認用。 */
function snapshotAll(db: Db): Record<string, unknown[]> {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all() as { name: string }[];
  return Object.fromEntries(
    tables.map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]),
  );
}

describe('app/report/nonyusho/page', () => {
  let temp: TempDb;

  beforeEach(() => {
    temp = openTempDb();
    registerDb(temp.db);
    seedSampleData(temp.db);
  });

  afterEach(() => {
    closeDb();
    temp.cleanup();
  });

  it('force-dynamic で、見出し h1 を持つ', async () => {
    await renderPage({ ticket: TICKET });
    expect(dynamic).toBe('force-dynamic');
    expect(screen.getByRole('heading', { level: 1, name: '納入書' })).toBeInTheDocument();
  });

  describe('キーが不正', () => {
    it.each([
      ['未指定', {}],
      ['形が不正', { ticket: 'abc' }],
      ['空', { ticket: '' }],
    ])('%s のとき、メッセージと戻るリンクを出し、PDF は表示しない', async (_name, params) => {
      await renderPage(params);
      expect(screen.getByText(reportMessages.invalidTicketKey)).toBeInTheDocument();
      expect(screen.queryByTitle(/\.pdf$/)).not.toBeInTheDocument();
      expect(backLink(reportMessages.backToTickets).getAttribute('href')).toBe(TICKETS_PATH);
    });
  });

  describe('見つからない', () => {
    it('メッセージと戻るリンクを出し、PDF は表示しない', async () => {
      await renderPage({ ticket: '2030-01-01|1|1|1' });
      expect(screen.getByText(reportMessages.nonyushoNotFound)).toBeInTheDocument();
      expect(screen.queryByTitle(/\.pdf$/)).not.toBeInTheDocument();
      expect(backLink(reportMessages.backToTickets).getAttribute('href')).toBe(TICKETS_PATH);
    });
  });

  describe('載せられる', () => {
    it('iframe の title はファイル名、src とダウンロードの href は ticket が一致(download=1 つき)', async () => {
      await renderPage({ ticket: TICKET });
      const frame = screen.getByTitle(FILE_NAME);
      expect(frame.tagName).toBe('IFRAME');
      const encoded = encodeURIComponent(TICKET);
      expect(encoded).toContain('%7C');
      expect(frame.getAttribute('src')).toBe(`/api/report/nonyusho?ticket=${encoded}`);
      const download = screen.getByRole('link', { name: reportMessages.downloadLink });
      expect(download.getAttribute('href')).toBe(
        `/api/report/nonyusho?ticket=${encoded}&download=1`,
      );
      expect(backLink(reportMessages.backToTickets).getAttribute('href')).toBe(TICKETS_PATH);
      expect(screen.queryByText(reportMessages.skippedHeading)).not.toBeInTheDocument();
      expect(screen.queryByText(reportMessages.warningHeading)).not.toBeInTheDocument();
    });

    it('他のクエリ(download、未知のキー)は iframe の src に入らない', async () => {
      await renderPage({ ticket: TICKET, download: '1', foo: 'bar' });
      const src = screen.getByTitle(FILE_NAME).getAttribute('src') ?? '';
      expect(src).not.toContain('download');
      expect(src).not.toContain('foo');
      const download = screen.getByRole('link', { name: reportMessages.downloadLink });
      expect(download.getAttribute('href')?.match(/download=1/g)).toHaveLength(1);
    });

    it('ticket が配列のときは最初の値を使う', async () => {
      await renderPage({ ticket: [TICKET, '2030-01-01|1|1|1'] });
      expect(screen.getByTitle(FILE_NAME)).toBeInTheDocument();
    });
  });

  it('画面を開く前後で、全テーブルのデータが変わらない', async () => {
    const before = snapshotAll(temp.db);
    await renderPage({ ticket: TICKET });
    await renderPage({});
    await renderPage({ ticket: '2030-01-01|1|1|1' });
    expect(snapshotAll(temp.db)).toEqual(before);
  });
});
