import { expect, test, type APIResponse } from '@playwright/test';
import {
  cleanUp,
  createMasters,
  fillTicket,
  listRows,
  notice,
  registerPlan,
  registerWithYes,
  type Dataset,
} from './shukka-helpers';

// 納入書の PDF(report-pdf 6.2。要件 2.1、2.2、2.3、2.5)。
// 出荷実績の画面で伝票を選んで「納入書」→ プレビュー画面 → PDF 本体(HTTP の応答)までを、本番ビルドで確認する。
// 全スペックが 1 つの DB を共有するため、使うデータは契約 PDFN1・配合 PDFNMIX1・ビン 1〜2 に限り、
// 最後(失敗しても)に画面から削除して空に戻す(startup.spec.ts が「業務テーブルは空」を確認する)。

const SHIP_DATE = '2026-03-08';
const DATA: Dataset = {
  dates: [SHIP_DATE],
  contracts: [{ code: 'PDFN1', site: '納入現場1' }],
  mixes: [{ no: 'PDFNMIX1', callName: '納入配合1' }],
  cement: { binNo: '1', kindLabel: 'セメント', name: 'PDFNセメント', symbol: 'PC' },
  fine: { binNo: '2', kindLabel: '細骨材', name: 'PDFN細骨材', symbol: 'PS' },
};
const [CONTRACT] = DATA.contracts;
const [MIX] = DATA.mixes;

const TICKET_LABEL = `001-01 ${CONTRACT?.site} ${MIX?.callName}`;
const TICKETS_URL = `/shukka/tickets?date=${SHIP_DATE}`;
const PREVIEW_PATH = '/report/nonyusho';
const EXPECTED_FILE_NAME = `納入書_${SHIP_DATE}_001-01_1.pdf`;
const NOT_SELECTED_MESSAGE = '納入書を出す伝票を一覧から選んでください。';
const INVALID_KEY_MESSAGE = '伝票の指定が正しくありません。';
const NOT_FOUND_MESSAGE = '選んだ伝票が見つかりません。';

/** 応答のヘッダ content-disposition から、filename* をデコードしたファイル名を取り出す。 */
function decodedFileName(response: APIResponse): string {
  const disposition = response.headers()['content-disposition'] ?? '';
  const match = /filename\*=UTF-8''([^;]+)/.exec(disposition);
  return match?.[1] === undefined ? '' : decodeURIComponent(match[1]);
}

test.describe.serial('納入書: PDF の出力', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser, DATA);
  });

  test('マスタ・予定・伝票を画面から用意する', async ({ page }) => {
    await createMasters(page, DATA);

    await page.goto(`/shukka/plans?date=${SHIP_DATE}`);
    await registerPlan(page, CONTRACT!, MIX!, '1.5');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01');

    await page.goto(TICKETS_URL);
    await fillTicket(page, TICKET_LABEL, '4444', '09:00');
    await registerWithYes(page);
    await expect(notice(page)).toContainText('出荷No-枝番: 001-01');
  });

  test('伝票を選ばずに「納入書」を押すと案内が出て、画面は遷移しない', async ({ page }) => {
    await page.goto(TICKETS_URL);
    await expect(listRows(page)).toHaveCount(1);

    await page.getByRole('button', { name: '納入書', exact: true }).click();

    await expect(page.getByText(NOT_SELECTED_MESSAGE)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/shukka/tickets\\?date=${SHIP_DATE}$`));
  });

  test('伝票の行を選んで「納入書」を押すと、プレビュー画面が開き、PDF の表示とダウンロードのリンクが出る', async ({
    page,
  }) => {
    await page.goto(TICKETS_URL);
    await listRows(page).first().click();
    await page.getByRole('button', { name: '納入書', exact: true }).click();

    await expect(page).toHaveURL(new RegExp(`${PREVIEW_PATH}\\?ticket=`));
    await expect(page.getByRole('heading', { level: 1, name: '納入書' })).toBeVisible();
    const frame = page.locator(`iframe[title="${EXPECTED_FILE_NAME}"]`);
    await expect(frame).toBeVisible();
    await expect(frame).toHaveAttribute('src', /^\/api\/report\/nonyusho\?ticket=/);
    const download = page.getByRole('link', { name: 'PDF をダウンロード', exact: true });
    await expect(download).toHaveAttribute('href', /download=1/);
    await expect(page.getByRole('link', { name: '出荷実績に戻る', exact: true })).toBeVisible();
  });

  test('PDF 本体が application/pdf で %PDF から始まり、期待のファイル名が付く', async ({
    page,
    request,
  }) => {
    await page.goto(TICKETS_URL);
    await listRows(page).first().click();
    await page.getByRole('button', { name: '納入書', exact: true }).click();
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
    expect((await inline.body()).subarray(0, 4).toString('latin1')).toBe('%PDF');
    expect(inline.headers()['content-disposition'] ?? '').not.toContain('attachment');
    expect(decodedFileName(inline)).toBe(EXPECTED_FILE_NAME);

    // ダウンロード(download=1)は attachment
    const attachment = await request.get(downloadHref!);
    expect(attachment.status()).toBe(200);
    expect(attachment.headers()['content-type']).toContain('application/pdf');
    expect(attachment.headers()['content-disposition']).toContain('attachment');
    expect(decodedFileName(attachment)).toBe(EXPECTED_FILE_NAME);
    expect((await attachment.body()).subarray(0, 4).toString('latin1')).toBe('%PDF');
  });

  test('キーが不正、または伝票が見つからないとき、メッセージと戻るリンクが出て PDF は出ない', async ({
    page,
  }) => {
    const cases: ReadonlyArray<{ ticket: string; message: string }> = [
      { ticket: 'abc', message: INVALID_KEY_MESSAGE },
      { ticket: '2026-03-08|999|1|1', message: NOT_FOUND_MESSAGE },
    ];
    for (const { ticket, message } of cases) {
      await page.goto(`${PREVIEW_PATH}?ticket=${encodeURIComponent(ticket)}`);

      await expect(page.getByText(message)).toBeVisible();
      await expect(page.locator('iframe')).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'PDF をダウンロード' })).toHaveCount(0);
      await expect(page.getByRole('link', { name: '出荷実績に戻る', exact: true })).toBeVisible();
    }
  });
});
