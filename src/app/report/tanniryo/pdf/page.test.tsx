import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tanniryoFileName } from '@/domain/report/file-names';
import { reportMessages } from '@/domain/report/messages';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { closeDb, registerDb, type Db } from '@/server/db/connection';
import { seedSampleData } from '@/server/db/seed';
import { openTempDb, type TempDb } from '../../../../../tests/shukka-fixtures';
import TanniryoPdfPage, { dynamic } from './page';

const FROM = '2026-12-01';
const TO = '2026-12-07';

type Params = Readonly<Record<string, string | readonly string[] | undefined>>;

const PERIOD: Params = { shipDateFrom: FROM, shipDateTo: TO };
const ZERO_KIJUN: Params = {
  kijun1: '1',
  kijun2: '1',
  kijun3: '1',
  kijun4: '1',
  kijun5: '1',
  kijun6: '1',
  gosaDigits: '0',
};

const renderPage = async (params: Params) =>
  render(await TanniryoPdfPage({ searchParams: Promise.resolve(params) }));

/** href の検索条件を、キー順に依らず比べられる形にする。 */
function queryOf(href: string | null): Record<string, string> {
  const query = (href ?? '').split('?')[1] ?? '';
  return Object.fromEntries(new URLSearchParams(query));
}

function pathOf(href: string | null): string {
  return (href ?? '').split('?')[0] ?? '';
}

function backLink(): HTMLElement {
  return screen.getByRole('link', { name: reportMessages.backToCondition });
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

describe('app/report/tanniryo/pdf/page', () => {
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
    await renderPage({ ...PERIOD, ...ZERO_KIJUN });
    expect(dynamic).toBe('force-dynamic');
    expect(
      screen.getByRole('heading', { level: 1, name: '単位量計量印字記録' }),
    ).toBeInTheDocument();
  });

  describe('誤り', () => {
    it('項目別のメッセージを出し、PDF は表示せず、戻るリンクに入力した条件を引き継ぐ', async () => {
      await renderPage({ shipDateFrom: 'abc', shipDateTo: TO, ...ZERO_KIJUN, kijun2: '-1' });
      expect(screen.getByText(reportMessages.invalidCondition)).toBeInTheDocument();
      expect(screen.getByText(tanniryoMessages.shipDateFormat)).toBeInTheDocument();
      expect(screen.getByText(tanniryoMessages.kijunInvalid(2))).toBeInTheDocument();
      expect(screen.queryByTitle(/\.pdf$/)).not.toBeInTheDocument();
      const href = backLink().getAttribute('href');
      expect(pathOf(href)).toBe('/report/tanniryo');
      expect(queryOf(href)).toEqual({
        shipDateFrom: 'abc',
        shipDateTo: TO,
        ...ZERO_KIJUN,
        kijun2: '-1',
      });
    });
  });

  describe('該当なし', () => {
    it('メッセージと戻るリンクを出す', async () => {
      const params = { shipDateFrom: '2030-01-01', shipDateTo: '2030-01-02', ...ZERO_KIJUN };
      await renderPage(params);
      expect(screen.getByText(tanniryoMessages.noTickets)).toBeInTheDocument();
      expect(screen.queryByTitle(/\.pdf$/)).not.toBeInTheDocument();
      expect(queryOf(backLink().getAttribute('href'))).toEqual(params);
    });
  });

  describe('すべて計算できない', () => {
    it('理由を伝票ごと(位置と理由)に出し、PDF は表示しない', async () => {
      temp.db.prepare('UPDATE shipment_tickets SET mix_no = NULL').run();
      await renderPage({ ...PERIOD, ...ZERO_KIJUN });
      expect(screen.getByText(reportMessages.noPrintable)).toBeInTheDocument();
      expect(screen.getAllByText(tanniryoMessages.failedMixNotFound).length).toBeGreaterThan(1);
      expect(screen.getAllByText(/^2026\/12\/01 出荷No-枝番 /).length).toBeGreaterThan(1);
      expect(screen.queryByTitle(/\.pdf$/)).not.toBeInTheDocument();
      expect(queryOf(backLink().getAttribute('href'))).toMatchObject(PERIOD);
    });
  });

  describe('一部計算できない', () => {
    it('載せ、載せなかった伝票と理由を出す。iframe とダウンロードの URL は条件どおり', async () => {
      temp.db
        .prepare(
          `UPDATE shipment_tickets SET mix_no = NULL
           WHERE ship_date = ? AND ship_no = 1 AND branch_no = 1 AND ticket_seq = 1`,
        )
        .run(FROM);
      await renderPage({ ...PERIOD, ...ZERO_KIJUN });
      expect(
        screen.getByRole('heading', { name: reportMessages.skippedHeading }),
      ).toBeInTheDocument();
      expect(screen.getByText(tanniryoMessages.failedMixNotFound)).toBeInTheDocument();
      expect(screen.getByText('2026/12/01 出荷No-枝番 001-01 伝票No 01')).toBeInTheDocument();
      const frame = screen.getByTitle(tanniryoFileName(FROM, TO));
      expect(pathOf(frame.getAttribute('src'))).toBe('/api/report/tanniryo');
      expect(screen.queryByText(reportMessages.noPrintable)).not.toBeInTheDocument();
    });
  });

  describe('載せられる', () => {
    it('iframe の title はファイル名、src とダウンロードの href は同じ条件(download=1 つき)', async () => {
      const params = { ...PERIOD, ...ZERO_KIJUN, showKijun: '1' };
      await renderPage(params);
      const frame = screen.getByTitle(tanniryoFileName(FROM, TO));
      expect(frame.tagName).toBe('IFRAME');
      expect(pathOf(frame.getAttribute('src'))).toBe('/api/report/tanniryo');
      expect(queryOf(frame.getAttribute('src'))).toEqual(params);
      const download = screen.getByRole('link', { name: reportMessages.downloadLink });
      expect(pathOf(download.getAttribute('href'))).toBe('/api/report/tanniryo');
      expect(queryOf(download.getAttribute('href'))).toEqual({ ...params, download: '1' });
      expect(pathOf(backLink().getAttribute('href'))).toBe('/report/tanniryo');
      expect(queryOf(backLink().getAttribute('href'))).toEqual(params);
      expect(screen.queryByText(reportMessages.skippedHeading)).not.toBeInTheDocument();
    });

    it('無関係なキー(download、未知のキー)は条件に引き継がず、値はエンコードされる', async () => {
      await renderPage({
        ...PERIOD,
        ...ZERO_KIJUN,
        shipNoFrom: '002',
        download: '1',
        foo: 'bar&baz=1',
      });
      const frame = screen.getByTitle(tanniryoFileName(FROM, TO));
      const query = queryOf(frame.getAttribute('src'));
      expect(query).not.toHaveProperty('download');
      expect(query).not.toHaveProperty('foo');
      expect(query.shipNoFrom).toBe('002');
      expect(frame.getAttribute('src')).not.toContain('foo');
      const download = screen.getByRole('link', { name: reportMessages.downloadLink });
      expect(download.getAttribute('href')?.match(/download=1/g)).toHaveLength(1);
      expect(backLink().getAttribute('href')).not.toContain('download');
    });

    it('同名キーが重複しているときは最初の値を使う', async () => {
      await renderPage({ ...PERIOD, ...ZERO_KIJUN, shipNoFrom: ['002', '003'] });
      const frame = screen.getByTitle(tanniryoFileName(FROM, TO));
      expect(queryOf(frame.getAttribute('src')).shipNoFrom).toBe('002');
    });
  });

  it('画面を開く前後で、全テーブルのデータが変わらない', async () => {
    const before = snapshotAll(temp.db);
    await renderPage({ ...PERIOD, ...ZERO_KIJUN });
    await renderPage({ shipDateFrom: 'abc' });
    await renderPage({ shipDateFrom: '2030-01-01', shipDateTo: '2030-01-02' });
    expect(snapshotAll(temp.db)).toEqual(before);
  });
});
