import { afterEach, describe, expect, it } from 'vitest';
import { tanniryoFileName } from '@/domain/report/file-names';
import { layoutTicket } from '@/domain/report/tanniryo-layout';
import { FORMULA_LINES } from '@/domain/tanniryo/formulas';
import { SETTING_KEYS } from '@/domain/settings/keys';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import type { Db } from '@/server/db/connection';
import { seedSampleData } from '@/server/db/seed';
import { readShipDateBounds } from '@/server/db/tanniryo-repo';
import {
  openTempDb,
  seedBin,
  seedContract,
  seedMix,
  seedMixBinAmount,
  seedPlan,
  seedTicket,
  type TempDb,
} from '../../../tests/shukka-fixtures';
import { seedTicketBatch } from '../../../tests/tanniryo-fixtures';
import {
  prepareTanniryoReport,
  renderTanniryoPdf,
  type PrepareTanniryoOutcome,
} from './tanniryo-report';

let temp: TempDb | undefined;
afterEach(() => {
  temp?.cleanup();
  temp = undefined;
});

const DATE = '2026-12-10';
type Ok = Extract<PrepareTanniryoOutcome, { kind: 'ok' }>;

function open(): Db {
  temp = openTempDb();
  return temp.db;
}

/** 配合 H001・ビン 1(セメント)・ビン 2(細骨材)を入れ、伝票 n 件ぶん(動荷重つき)を作る。 */
function openWithTickets(
  shipNos: readonly number[],
  dateOf: (shipNo: number) => string = () => DATE,
): Db {
  const db = open();
  seedMix(db, { mixNo: 'H001', nominalName: '配合A' });
  seedBin(db, { binNo: 1, materialKind: 1, weighDecimals: 0, binSymbol: 'C' });
  seedBin(db, { binNo: 2, materialKind: 3, weighDecimals: 0, binSymbol: 'S' });
  seedMixBinAmount(db, { mixNo: 'H001', binNo: 1, unitAmount: '300' });
  seedMixBinAmount(db, { mixNo: 'H001', binNo: 2, unitAmount: '800' });
  for (const shipNo of shipNos) {
    const shipDate = dateOf(shipNo);
    const contractCode = `K${String(shipNo)}`;
    seedContract(db, { contractCode, contractorName: `施工者${String(shipNo)}` });
    seedPlan(db, { shipDate, shipNo, branchNo: 1, contractCode, mixNo: 'H001' });
    seedTicket(db, { shipDate, shipNo, branchNo: 1, contractCode, mixNo: 'H001' });
    seedTicketBatch(
      db,
      { shipDate, shipNo, branchNo: 1, ticketSeq: 1 },
      {
        batchNo: 1,
        weighTime: '09:00',
        volume: '1.00',
        details: [
          { binNo: 1, setValue: '300', measuredValue: '300' },
          { binNo: 2, setValue: '800', measuredValue: '800' },
        ],
      },
    );
  }
  return db;
}

const params = (overrides: Record<string, string> = {}): Record<string, string> => ({
  shipDateFrom: DATE,
  shipDateTo: DATE,
  ...overrides,
});

function expectOk(outcome: PrepareTanniryoOutcome): Ok {
  if (outcome.kind !== 'ok') throw new Error(`ok ではなく ${outcome.kind}`);
  return outcome;
}

function dumpAllTables(db: Db): string {
  const names = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
    .all() as { name: string }[];
  return JSON.stringify(
    names.map(({ name }) => ({ name, rows: db.prepare(`SELECT * FROM "${name}"`).all() })),
  );
}

function dataVersion(db: Db): number {
  return db.pragma('data_version', { simple: true }) as number;
}

async function openPdf(pdf: Buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // isEvalSupported は型定義に無いが実行時の設定なので、変数を介して渡す
  const options = {
    data: new Uint8Array(pdf),
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  };
  return pdfjs.getDocument(options).promise;
}

async function pageCountOf(pdf: Buffer): Promise<number> {
  return (await openPdf(pdf)).numPages;
}

describe('prepareTanniryoReport の結果の形', () => {
  it('条件の誤りは項目別のエラーで返す(1.4)', () => {
    const db = openWithTickets([1]);
    const outcome = prepareTanniryoReport(
      db,
      params({ shipDateFrom: 'abc', kijun1: 'x', shipNoFrom: '9' }),
    );
    expect(outcome.kind).toBe('invalid');
    if (outcome.kind !== 'invalid') return;
    expect(outcome.errors.shipDateFrom).toBe(tanniryoMessages.shipDateFormat);
    expect(outcome.errors.kijun1).toBe(tanniryoMessages.kijunInvalid(1));
    expect(outcome.errors.shipNoFrom).toBe(tanniryoMessages.shipNoFormat);
  });

  it('該当なしは empty(1.5)', () => {
    const db = openWithTickets([1]);
    const outcome = prepareTanniryoReport(
      db,
      params({ shipDateFrom: '2026-01-01', shipDateTo: '2026-01-31' }),
    );
    expect(outcome).toEqual({ kind: 'empty' });
  });

  it('全件が計算できる場合は ok で、載せない伝票は無く、ファイル名が決まる(1.2, 1.9)', () => {
    const db = openWithTickets([1, 2]);
    const ok = expectOk(prepareTanniryoReport(db, params()));
    expect(ok.tables).toHaveLength(2);
    expect(ok.skipped).toEqual([]);
    expect(ok.warnings).toEqual([]);
    expect(ok.fileName).toBe(tanniryoFileName(DATE, DATE));
    expect(ok.fileName).toBe(`単位量計量印字記録_${DATE}_${DATE}.pdf`);
    expect(ok.condition.shipDateFrom).toBe(DATE);
  });

  it('一部が計算できない場合は、載せる伝票と載せない伝票(理由つき)に分ける(1.7)', () => {
    const db = openWithTickets([1, 2, 3]);
    db.prepare('UPDATE shipment_tickets SET mix_no = NULL WHERE ship_no = 2').run();
    const ok = expectOk(prepareTanniryoReport(db, params()));
    expect(ok.tables).toHaveLength(2);
    expect(ok.skipped).toEqual([
      {
        label: '2026/12/10 出荷No-枝番 002-01 伝票No 01',
        reason: tanniryoMessages.failedMixNotFound,
      },
    ]);
  });

  it('すべて計算できない場合は noPrintable で、理由を伝票ごとに返す(1.6)', () => {
    const db = openWithTickets([1, 2]);
    db.prepare('UPDATE shipment_tickets SET mix_no = NULL').run();
    const outcome = prepareTanniryoReport(db, params());
    expect(outcome.kind).toBe('noPrintable');
    if (outcome.kind !== 'noPrintable') return;
    expect(outcome.skipped.map((s) => s.reason)).toEqual([
      tanniryoMessages.failedMixNotFound,
      tanniryoMessages.failedMixNotFound,
    ]);
    expect(outcome.skipped[1]?.label).toContain('002-01');
  });

  it('警告は文言にして伝票の位置つきで集め、載せる伝票は残る(1.10)', () => {
    const db = openWithTickets([1, 2]);
    seedBin(db, { binNo: 3, materialKind: 3, isActive: false, binSymbol: 'X' });
    seedMixBinAmount(db, { mixNo: 'H001', binNo: 3, unitAmount: '100' });
    const ok = expectOk(prepareTanniryoReport(db, params()));
    expect(ok.tables).toHaveLength(2);
    expect(ok.warnings).toHaveLength(2);
    expect(ok.warnings[0]?.label).toBe('2026/12/10 出荷No-枝番 001-01 伝票No 01');
    expect(ok.warnings[0]?.lines).toHaveLength(1);
    expect(ok.warnings[0]?.lines[0]).toContain('3');
  });

  it('ファイル名は開始日と終了日をその順に使う(1.9)', () => {
    const db = openWithTickets([1, 2], (n) => (n === 1 ? '2026-12-10' : '2026-12-11'));
    const from = '2026-12-10';
    const to = '2026-12-11';
    const ok = expectOk(prepareTanniryoReport(db, { shipDateFrom: from, shipDateTo: to }));
    expect(ok.tables).toHaveLength(2);
    expect(ok.fileName).toBe(tanniryoFileName(from, to));
    expect(ok.fileName).toBe('単位量計量印字記録_2026-12-10_2026-12-11.pdf');
    expect(ok.fileName).not.toBe(tanniryoFileName(to, from));
  });

  it('showKijun を指定すると表に基準が出る(画面と同じ条件)', () => {
    const db = openWithTickets([1]);
    const off = expectOk(prepareTanniryoReport(db, params()));
    const on = expectOk(prepareTanniryoReport(db, params({ showKijun: '1' })));
    expect(JSON.stringify(on.tables)).not.toBe(JSON.stringify(off.tables));
  });
});

describe('renderTanniryoPdf', () => {
  it('PDF のページ数は載せた伝票のページ数の合計になる(載せない伝票は数えない)', async () => {
    const db = openWithTickets([1, 2, 3]);
    db.prepare('UPDATE shipment_tickets SET mix_no = NULL WHERE ship_no = 2').run();
    const ok = expectOk(prepareTanniryoReport(db, params()));
    const expected = ok.tables.reduce(
      (sum, table) => sum + layoutTicket(table, FORMULA_LINES.length).pageCount,
      0,
    );
    const pdf = await renderTanniryoPdf(db, ok);
    expect(pdf.subarray(0, 4).toString('latin1')).toBe('%PDF');
    expect(await pageCountOf(pdf)).toBe(expected);
  });

  it('サンプルの全伝票を PDF にできる', async () => {
    const db = open();
    seedSampleData(db);
    const bounds = readShipDateBounds(db);
    const ok = expectOk(
      prepareTanniryoReport(db, {
        shipDateFrom: bounds?.min ?? '',
        shipDateTo: bounds?.max ?? '',
      }),
    );
    const expected = ok.tables.reduce(
      (sum, table) => sum + layoutTicket(table, FORMULA_LINES.length).pageCount,
      0,
    );
    expect(await pageCountOf(await renderTanniryoPdf(db, ok))).toBe(expected);
  });

  it('PDF のタイトルは拡張子なしのファイル名になる', async () => {
    const db = openWithTickets([1]);
    const ok = expectOk(prepareTanniryoReport(db, params()));
    const doc = await openPdf(await renderTanniryoPdf(db, ok));
    const metadata = await doc.getMetadata();
    const info = metadata.info as { Title?: string };
    expect(info.Title).toBe(`単位量計量印字記録_${DATE}_${DATE}`);
  });

  it('計算式の見出しと先頭の式が PDF に描かれる(3.7)', async () => {
    const db = openWithTickets([1]);
    const ok = expectOk(prepareTanniryoReport(db, params()));
    const doc = await openPdf(await renderTanniryoPdf(db, ok));
    const texts: string[] = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const content = await (await doc.getPage(n)).getTextContent();
      texts.push(content.items.map((item) => ('str' in item ? item.str : '')).join(''));
    }
    const all = texts.join('\n');
    const first = FORMULA_LINES[0];
    expect(all).toContain('計算式');
    expect(all).toContain(`${first?.symbol ?? ''} ${first?.text ?? ''}`);
  });

  it('会社名は設定から読んで描く(未登録は空)', async () => {
    const db = openWithTickets([1]);
    const ok = expectOk(prepareTanniryoReport(db, params()));
    const textOf = async (): Promise<string> => {
      const doc = await openPdf(await renderTanniryoPdf(db, ok));
      const page = await doc.getPage(1);
      const content = await page.getTextContent();
      return content.items.map((item) => ('str' in item ? item.str : '')).join('');
    };
    db.prepare('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)').run(
      SETTING_KEYS.companyName,
      '試験会社',
    );
    expect(await textOf()).toContain('試験会社');
  });

  it('描画の失敗は握りつぶさず呼び出し側に伝える', async () => {
    const db = openWithTickets([1]);
    const ok = expectOk(prepareTanniryoReport(db, params()));
    await expect(renderTanniryoPdf(db, { ...ok, tables: [] })).rejects.toThrow();
  });
});

describe('読み取りのみ(1.3, 1.11)', () => {
  it('準備と PDF 化の前後で、全テーブルの内容と data_version が変わらない', async () => {
    const db = openWithTickets([1, 2]);
    db.prepare('UPDATE shipment_tickets SET mix_no = NULL WHERE ship_no = 2').run();
    const before = dumpAllTables(db);
    const version = dataVersion(db);
    const ok = expectOk(
      prepareTanniryoReport(db, params({ kijun1: '99', gosaDigits: '2', showKijun: '1' })),
    );
    await renderTanniryoPdf(db, ok);
    expect(dumpAllTables(db)).toBe(before);
    expect(dataVersion(db)).toBe(version);
    const saved = db.prepare("SELECT COUNT(*) AS n FROM settings WHERE setting_key LIKE 'HANTEI%'");
    expect((saved.get() as { n: number }).n).toBe(0);
  });
});
