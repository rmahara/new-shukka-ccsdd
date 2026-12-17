import { afterEach, describe, expect, it } from 'vitest';
import { nonyushoFileName } from '@/domain/report/file-names';
import { SETTING_KEYS } from '@/domain/settings/keys';
import type { Db } from '@/server/db/connection';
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
import { prepareNonyusho, renderNonyushoPdf, type PrepareNonyushoOutcome } from './nonyusho-report';

let temp: TempDb | undefined;
afterEach(() => {
  temp?.cleanup();
  temp = undefined;
});

type Ok = Extract<PrepareNonyushoOutcome, { kind: 'ok' }>;

const SHIP_DATE = '2026-12-10';
const A5_WIDTH_PT = 595.44;
const A5_HEIGHT_PT = 419.76;

function setSetting(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO settings (setting_key, setting_value) VALUES (?, ?)').run(key, value);
}

/** 契約・配合・ビン付きで、出荷No 7・枝番 3・伝票No 2 の伝票を 1 件入れる。 */
function openWithTicket(): Db {
  temp = openTempDb();
  const { db } = temp;
  seedContract(db, { contractCode: 'K001', contractorName: '施工者甲', siteName: '現場乙' });
  seedMix(db, { mixNo: 'H001', nominalName: '配合A' });
  seedBin(db, { binNo: 1, materialKind: 1, weighDecimals: 0, binSymbol: 'C' });
  seedMixBinAmount(db, { mixNo: 'H001', binNo: 1, unitAmount: '300' });
  seedPlan(db, {
    shipDate: SHIP_DATE,
    shipNo: 7,
    branchNo: 3,
    contractCode: 'K001',
    mixNo: 'H001',
  });
  seedTicket(db, {
    shipDate: SHIP_DATE,
    shipNo: 7,
    branchNo: 3,
    ticketSeq: 1,
    contractCode: 'K001',
    mixNo: 'H001',
  });
  seedTicket(db, {
    shipDate: SHIP_DATE,
    shipNo: 7,
    branchNo: 3,
    ticketSeq: 2,
    contractCode: 'K001',
    mixNo: 'H001',
  });
  setSetting(db, SETTING_KEYS.companyName, '試験会社');
  setSetting(db, SETTING_KEYS.factoryName, '試験工場');
  return db;
}

const KEY_TEXT = `${SHIP_DATE}|7|3|2`;

function expectOk(outcome: PrepareNonyushoOutcome): Ok {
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
  const options = {
    data: new Uint8Array(pdf),
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: false,
    verbosity: 0,
  };
  return pdfjs.getDocument(options).promise;
}

async function pageTextOf(pdf: Buffer): Promise<string> {
  const page = await (await openPdf(pdf)).getPage(1);
  const content = await page.getTextContent();
  return content.items.map((item) => ('str' in item ? item.str : '')).join('');
}

describe('prepareNonyusho の結果の形', () => {
  it.each([
    ['undefined', undefined],
    ['空', ''],
    ['区切りが足りない', `${SHIP_DATE}|7|3`],
    ['区切りが多い', `${SHIP_DATE}|7|3|2|1`],
    ['出荷No が数でない', `${SHIP_DATE}|x|3|2`],
    ['出荷No が範囲外', `${SHIP_DATE}|1000|3|2`],
    ['枝番が 0', `${SHIP_DATE}|7|0|2`],
    ['枝番が範囲外', `${SHIP_DATE}|7|100|2`],
    ['伝票No が 0', `${SHIP_DATE}|7|3|0`],
    ['伝票No が数でない', `${SHIP_DATE}|7|3|a`],
    ['日付が不正', `2026-13-40|7|3|2`],
  ])('キーの形が不正なら invalidKey(%s)(2.4)', (_label, text) => {
    const db = openWithTicket();
    expect(prepareNonyusho(db, text)).toEqual({ kind: 'invalidKey' });
  });

  it('形は正しいが存在しない伝票は notFound(2.4)', () => {
    const db = openWithTicket();
    expect(prepareNonyusho(db, `${SHIP_DATE}|7|3|9`)).toEqual({ kind: 'notFound' });
    expect(prepareNonyusho(db, `2026-01-01|7|3|2`)).toEqual({ kind: 'notFound' });
  });

  it('載せられる伝票は ok でファイル名とデータを持つ(2.2、2.5)', () => {
    const db = openWithTicket();
    const ok = expectOk(prepareNonyusho(db, KEY_TEXT));
    expect(ok.fileName).toBe('納入書_2026-12-10_007-03_2.pdf');
    expect(ok.data.makerName).toContain('試験会社');
  });
});

describe('ファイル名の各部', () => {
  it('出荷日・出荷No・枝番・伝票No が取り違えられない(2.5)', () => {
    const db = openWithTicket();
    const ok = expectOk(prepareNonyusho(db, KEY_TEXT));
    expect(ok.fileName).toBe(nonyushoFileName(SHIP_DATE, '007-03', 2));
    expect(ok.fileName).not.toBe(nonyushoFileName(SHIP_DATE, '003-07', 2));
    expect(ok.fileName).not.toBe(nonyushoFileName(SHIP_DATE, '007-03', 7));
    expect(ok.fileName).not.toBe(nonyushoFileName('2026-12-03', '007-03', 2));
  });

  it('伝票No だけが違う別の伝票は別のファイル名になる', () => {
    const db = openWithTicket();
    const other = expectOk(prepareNonyusho(db, `${SHIP_DATE}|7|3|1`));
    expect(other.fileName).toBe('納入書_2026-12-10_007-03_1.pdf');
  });

  it('PDF のタイトルは拡張子なしのファイル名になる', async () => {
    const db = openWithTicket();
    const ok = expectOk(prepareNonyusho(db, KEY_TEXT));
    const doc = await openPdf(await renderNonyushoPdf(ok.data, ok.fileName));
    const info = (await doc.getMetadata()).info as { Title?: string };
    expect(info.Title).toBe('納入書_2026-12-10_007-03_2');
  });
});

describe('renderNonyushoPdf', () => {
  it('A5 横 1 ページで、固定項目と登録済みの値が載る(2.2、8.1)', async () => {
    const db = openWithTicket();
    const ok = expectOk(prepareNonyusho(db, KEY_TEXT));
    const pdf = await renderNonyushoPdf(ok.data, ok.fileName);
    const doc = await openPdf(pdf);
    expect(doc.numPages).toBe(1);
    const [x0, y0, x1, y1] = (await doc.getPage(1)).view;
    expect(x1! - x0!).toBeCloseTo(A5_WIDTH_PT, 2);
    expect(y1! - y0!).toBeCloseTo(A5_HEIGHT_PT, 2);
    const text = await pageTextOf(pdf);
    expect(text).toContain('レディーミクストコンクリート納入書');
    expect(text).toContain('製造会社名・工場名');
    expect(text).toContain('試験会社');
    expect(text).toContain('試験工場');
    expect(text).toContain('現場乙');
    expect(text).toContain('呼び方');
  });

  it('契約・配合が無い伝票でも空の値で PDF が出る(2.2)', async () => {
    temp = openTempDb();
    const { db } = temp;
    seedPlan(db, { shipDate: SHIP_DATE, shipNo: 1, branchNo: 1 });
    seedTicket(db, { shipDate: SHIP_DATE, shipNo: 1, branchNo: 1 });
    const ok = expectOk(prepareNonyusho(db, `${SHIP_DATE}|1|1|1`));
    const pdf = await renderNonyushoPdf(ok.data, ok.fileName);
    expect((await openPdf(pdf)).numPages).toBe(1);
    expect(await pageTextOf(pdf)).toContain('納入書');
  });

  it('入力欄の未登録の値でなく、常に登録済み(DB)の内容を読む(2.7)', async () => {
    const db = openWithTicket();
    db.prepare('UPDATE contracts SET site_name = ? WHERE contract_code = ?').run('現場丙', 'K001');
    const ok = expectOk(prepareNonyusho(db, KEY_TEXT));
    expect(await pageTextOf(await renderNonyushoPdf(ok.data, ok.fileName))).toContain('現場丙');
  });

  it('描画の失敗は握りつぶさず呼び出し側に伝える', async () => {
    const db = openWithTicket();
    const ok = expectOk(prepareNonyusho(db, KEY_TEXT));
    const broken = { ...ok.data, makerName: undefined } as unknown as typeof ok.data;
    await expect(renderNonyushoPdf(broken, ok.fileName)).rejects.toThrow();
  });
});

describe('読み取りのみ(1.11、2.6)', () => {
  it('prepare と render の前後で全テーブルの内容と data_version が変わらない', async () => {
    const db = openWithTicket();
    const beforeDump = dumpAllTables(db);
    const beforeVersion = dataVersion(db);
    prepareNonyusho(db, 'bad');
    prepareNonyusho(db, `${SHIP_DATE}|7|3|9`);
    const ok = expectOk(prepareNonyusho(db, KEY_TEXT));
    await renderNonyushoPdf(ok.data, ok.fileName);
    expect(dumpAllTables(db)).toBe(beforeDump);
    expect(dataVersion(db)).toBe(beforeVersion);
  });
});
