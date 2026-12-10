import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { masterMessages } from '../src/domain/master/messages';

// 同じ契約コードの同時登録の実ブラウザ確認(master-data 7.3)。
// 2 つのブラウザコンテキストが同じコードを入力し、ほぼ同時に登録する。成功は 1 件、失敗は 1 件(どちらが先かは不定)。
// 全スペックが 1 つの DB を共有するため、使う契約コードは E2E-C1 に限り、最後に必ず削除する
// (startup.spec.ts が「業務テーブルは空」を確認する)。

const CONTRACT_CODE = 'E2E-C1';
const PORT = 3120;
const BASE_URL = `http://localhost:${PORT}`;
const REGISTERED = '登録しました。';

function dialogOf(page: Page): Locator {
  return page.getByRole('alertdialog', { name: '確認' });
}

/** Server Action 呼び出し(POST + Next-Action ヘッダ)の件数を数える。入力の前に作る。 */
function trackServerActions(page: Page): { readonly count: () => number } {
  let total = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] !== undefined) total += 1;
  });
  return { count: () => total };
}

/** 契約画面を開き、契約コードの入力まで済ませる。 */
async function prepareEntry(page: Page): Promise<void> {
  await page.goto('/master/contracts');
  await page.getByLabel('契約コード', { exact: true }).fill(CONTRACT_CODE);
  await page.getByLabel('施工者名', { exact: true }).fill('E2E 同時登録');
  await page.getByLabel('現場名', { exact: true }).fill('E2E 同時登録現場');
  await expect(page.getByRole('button', { name: '登録', exact: true })).toBeEnabled();
}

/** 登録の結果(成功の通知か、重複のエラーか)が出るのを待ち、成功したかどうかを返す。 */
async function waitForOutcome(page: Page): Promise<'success' | 'duplicate'> {
  const success = page.getByRole('status').filter({ hasText: REGISTERED });
  const duplicate = page.getByRole('alert').filter({ hasText: masterMessages.contractDuplicate });
  await expect(success.or(duplicate)).toBeVisible();
  return (await success.count()) > 0 ? 'success' : 'duplicate';
}

/** 一覧の行を選んで削除する。行が無ければ何もしない(後始末用)。 */
async function deleteRowIfPresent(page: Page, name: RegExp): Promise<void> {
  const row = page.getByRole('row', { name });
  if ((await row.count()) === 0) return;
  await row.click();
  await page.getByRole('button', { name: '削除', exact: true }).click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(row).toHaveCount(0);
}

/** 途中で失敗してもデータを残さない(startup.spec.ts を巻き込まない)ための後始末。 */
async function cleanUp(browser: Browser): Promise<void> {
  const page = await browser.newPage({ baseURL: BASE_URL });
  try {
    await page.goto('/master/contracts');
    await deleteRowIfPresent(page, new RegExp(CONTRACT_CODE));
  } finally {
    await page.close();
  }
}

test.describe('マスタ: 同じ契約コードの同時登録', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser);
  });

  test('2 つの接続から同時に登録すると、成功が 1 件・失敗が 1 件になり、一覧には 1 件だけ載る', async ({
    browser,
  }) => {
    const contexts = [
      await browser.newContext({ baseURL: BASE_URL }),
      await browser.newContext({ baseURL: BASE_URL }),
    ];
    try {
      const pages = await Promise.all(contexts.map((context) => context.newPage()));
      const trackers = pages.map((page) => trackServerActions(page));
      await Promise.all(pages.map((page) => prepareEntry(page)));

      // 両方で確認ダイアログが開いた状態にそろえてから、「はい」を同時に押す
      await Promise.all(
        pages.map((page) => page.getByRole('button', { name: '登録', exact: true }).click()),
      );
      for (const page of pages) await expect(dialogOf(page)).toBeVisible();
      await Promise.all(
        pages.map((page) => dialogOf(page).getByRole('button', { name: 'はい' }).click()),
      );

      const outcomes = await Promise.all(pages.map((page) => waitForOutcome(page)));

      // 実並行: 両方の Server Action が実際に送られた(1 件はサーバーが拒否した)
      expect(trackers.reduce((sum, tracker) => sum + tracker.count(), 0)).toBe(2);
      // 成功 1・失敗 1(どちらのページが成功するかは実行ごとに入れ替わりうる)
      expect([...outcomes].sort()).toEqual(['duplicate', 'success']);

      // 一覧には 1 件だけ載る(再読み込みして確かめる)
      for (const page of pages) {
        await page.reload();
        await expect(page.getByRole('row', { name: new RegExp(CONTRACT_CODE) })).toHaveCount(1);
      }
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
});
