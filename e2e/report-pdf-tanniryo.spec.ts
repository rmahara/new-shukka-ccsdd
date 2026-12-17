import { expect, test, type APIResponse, type Page } from '@playwright/test';
import {
  cleanUp,
  createMasters,
  fillTicket,
  notice,
  registerPlan,
  registerWithYes,
  type Dataset,
} from './shukka-helpers';

// 単位量計量印字記録の PDF(report-pdf 6.1。要件 1.1、1.5、1.8、1.9、3.7)。
// 出力条件の画面で結果を確認 → 「PDF を出力」→ プレビュー画面 → PDF 本体(HTTP の応答)までを、本番ビルドで確認する。
// 本番ビルドで pdfkit・フォントが動くこと(設計 R-1)も、この E2E の成功で確認する。
// PDF の中身(不合格の表示など)は単体テストで確認済みなので、ここでは画面の表示と HTTP の応答だけを見る。
// 全スペックが 1 つの DB を共有するため、使うデータは契約 PDFC1・配合 PDFMIX1・ビン 1〜2 に限り、
// 最後(失敗しても)に画面から削除して空に戻す(startup.spec.ts が「業務テーブルは空」を確認する)。

const SHIP_DATE = '2026-03-06';
const EMPTY_DATE = '2026-03-07';
const DATA: Dataset = {
  dates: [SHIP_DATE],
  contracts: [{ code: 'PDFC1', site: 'PDF現場1' }],
  mixes: [{ no: 'PDFMIX1', callName: 'PDF配合1' }],
  cement: { binNo: '1', kindLabel: 'セメント', name: 'PDFセメント', symbol: 'PC' },
  fine: { binNo: '2', kindLabel: '細骨材', name: 'PDF細骨材', symbol: 'PS' },
};
const [CONTRACT] = DATA.contracts;
const [MIX] = DATA.mixes;

const TICKET_LABEL = `001-01 ${CONTRACT?.site} ${MIX?.callName}`;
const REPORT_PATH = '/report/tanniryo';
const PREVIEW_PATH = `${REPORT_PATH}/pdf`;
const EXPECTED_FILE_NAME = `単位量計量印字記録_${SHIP_DATE}_${SHIP_DATE}.pdf`;
const NO_TICKETS_MESSAGE = '条件に合う出荷実績がありません。';

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

/** 動荷重のバッチ 1 件(セメントと細骨材。計量値は設定値と同じ)を登録する。 */
async function registerBatch(page: Page): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await field(page, '伝票').selectOption({ index: 1 });
  await field(page, '計量時刻').fill('09:30');
  await field(page, '練量').fill('1.5');
  const cell = (bin: Dataset['cement'], name: string) =>
    field(page, `ビン${bin.binNo} ${bin.name}の${name}`);
  await cell(DATA.cement, '設定値').fill('300');
  await cell(DATA.cement, '計量値').fill('300');
  await cell(DATA.fine, '設定値').fill('800');
  await cell(DATA.fine, '計量値').fill('800');
  await registerWithYes(page);
  await expect(notice(page)).toContainText('バッチ数: 1');
}

/** 出力条件の画面で、出荷日の範囲を入れて「結果を表示」を押す(結果の表示は呼び出し側が待つ)。 */
async function showResult(page: Page, date: string): Promise<void> {
  await page.goto(REPORT_PATH);
  await field(page, '出荷日(開始)').fill(date);
  await field(page, '出荷日(終了)').fill(date);
  await page.getByRole('button', { name: '結果を表示', exact: true }).click();
}

/** 応答のヘッダ content-disposition から、filename* をデコードしたファイル名を取り出す。 */
function decodedFileName(response: APIResponse): string {
  const disposition = response.headers()['content-disposition'] ?? '';
  const match = /filename\*=UTF-8''([^;]+)/.exec(disposition);
  return match?.[1] === undefined ? '' : decodeURIComponent(match[1]);
}

test.describe.serial('単位量計量印字記録: PDF の出力', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser, DATA);
  });

  test('マスタ・予定・伝票・動荷重(合否が計算できる 1 伝票)を画面から用意する', async ({
    page,
  }) => {
    await createMasters(page, DATA);

    await page.goto(`/shukka/plans?date=${SHIP_DATE}`);
    await registerPlan(page, CONTRACT!, MIX!, '1.5');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01');

    await page.goto(`/shukka/tickets?date=${SHIP_DATE}`);
    await fillTicket(page, TICKET_LABEL, '3333', '09:00');
    await registerWithYes(page);
    await expect(notice(page)).toContainText('出荷No-枝番: 001-01');

    await page.goto(`/shukka/batches?date=${SHIP_DATE}`);
    await registerBatch(page);
  });

  test('結果の「PDF を出力」からプレビュー画面が開き、PDF の表示とダウンロードのリンクが出る', async ({
    page,
  }) => {
    await showResult(page, SHIP_DATE);
    await expect(page.getByRole('heading', { level: 2, name: '結果' })).toBeVisible();
    await expect(page.getByText('対象の伝票数: 1 件')).toBeVisible();

    await page.getByRole('link', { name: 'PDF を出力', exact: true }).click();

    await expect(page).toHaveURL(new RegExp(`${PREVIEW_PATH}\\?`));
    await expect(page.getByRole('heading', { level: 1, name: '単位量計量印字記録' })).toBeVisible();
    const frame = page.locator(`iframe[title="${EXPECTED_FILE_NAME}"]`);
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute('src', /^\/api\/report\/tanniryo\?/);
    const download = page.getByRole('link', { name: 'PDF をダウンロード', exact: true });
    await expect(download).toHaveAttribute('href', /download=1/);
    await expect(page.getByRole('link', { name: '出力条件に戻る', exact: true })).toBeVisible();
  });

  test('PDF 本体が application/pdf で %PDF から始まり、期待のファイル名が付く', async ({
    page,
    request,
  }) => {
    await showResult(page, SHIP_DATE);
    await page.getByRole('link', { name: 'PDF を出力', exact: true }).click();
    await expect(page.locator('iframe')).toBeVisible();
    const pdfSrc = await page.locator('iframe').getAttribute('src');
    const downloadHref = await page
      .getByRole('link', { name: 'PDF をダウンロード', exact: true })
      .getAttribute('href');
    expect(pdfSrc).not.toBeNull();
    expect(downloadHref).not.toBeNull();

    // 表示用(inline)
    const inline = await request.get(pdfSrc!);
    expect(inline.status()).toBe(200);
    expect(inline.headers()['content-type']).toContain('application/pdf');
    const body = await inline.body();
    expect(body.subarray(0, 4).toString('latin1')).toBe('%PDF');
    const inlineDisposition = inline.headers()['content-disposition'] ?? '';
    expect(inlineDisposition).not.toContain('attachment');
    expect(inlineDisposition).toContain("filename*=UTF-8''");
    expect(decodedFileName(inline)).toBe(EXPECTED_FILE_NAME);

    // ダウンロード(download=1)は attachment
    const attachment = await request.get(downloadHref!);
    expect(attachment.status()).toBe(200);
    expect(attachment.headers()['content-type']).toContain('application/pdf');
    expect(attachment.headers()['content-disposition']).toContain('attachment');
    expect(decodedFileName(attachment)).toBe(EXPECTED_FILE_NAME);
    expect((await attachment.body()).subarray(0, 4).toString('latin1')).toBe('%PDF');
  });

  test('該当なしの条件では、結果に「PDF を出力」が出ず、プレビュー画面は PDF を表示せずメッセージと戻るリンクを出す', async ({
    page,
  }) => {
    await showResult(page, EMPTY_DATE);
    await expect(page.getByText(NO_TICKETS_MESSAGE)).toBeVisible();
    await expect(page.getByRole('link', { name: 'PDF を出力', exact: true })).toHaveCount(0);

    const query = `shipDateFrom=${EMPTY_DATE}&shipDateTo=${EMPTY_DATE}`;
    await page.goto(`${PREVIEW_PATH}?${query}`);

    await expect(page.getByText(NO_TICKETS_MESSAGE)).toBeVisible();
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'PDF をダウンロード' })).toHaveCount(0);
    const back = page.getByRole('link', { name: '出力条件に戻る', exact: true });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(new RegExp(`${REPORT_PATH}\\?`));
    await expect(page.getByRole('heading', { level: 1, name: '単位量計算' })).toBeVisible();
  });
});
