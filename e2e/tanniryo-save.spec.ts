import { expect, test, type Browser, type Page } from '@playwright/test';
import { BASE_URL } from './shukka-helpers';

// 単位量計算の判定基準・差の桁の保存と、該当なしの表示(tanniryo-calc 6.4。要件 2.1・2.3・2.4・3.4)。
// 業務データは使わない(伝票が無い範囲を指定するので、他のスペックが残した実績にも依存しない)。
// 判定基準と差の桁は共有 DB の設定値に保存されるため、最後(失敗しても)に画面から未登録と同じ 0 に戻して保存する。
// 設定値の行は 0 のまま残るが、startup.spec.ts の「業務テーブルは空」確認はこのファイルより先に実行される。
// 6.3(tanniryo-results.spec.ts)は基準を保存せず 0 を前提にするので、ファイル名の順でその後に実行される。

const REPORT_PATH = '/report/tanniryo';
const KIND_NAMES = ['セメント', '混和材', '水', '細骨材', '粗骨材', '混和剤'] as const;
const SAVED_KIJUN = ['1.5', '2', '3', '4.5', '5', '6'] as const;
const SAVED_GOSA_DIGITS = '2';
const UNSAVED_KIJUN = '9';
const UNSAVED_GOSA_DIGITS = '1';
const RESET_KIJUN = '0';
const RESET_GOSA_DIGITS = '0';
// 出荷実績が無いはずの遠い過去(出荷日は年 2000〜2099 だけ受け付ける)
const EMPTY_DATE = '2000-01-01';

const SAVED_NOTICE = '判定基準と差の桁を保存しました。';
const NO_TICKETS_NOTICE = '条件に合う出荷実績がありません。';

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });
const kijun = (page: Page, kindName: string) => field(page, `${kindName}(基準)`);
const gosaDigits = (page: Page) => field(page, '差の桁');
const saveButton = (page: Page) => page.getByRole('button', { name: '保存', exact: true });
const showButton = (page: Page) => page.getByRole('button', { name: '結果を表示', exact: true });

/** 判定基準 6 区分と差の桁を入力欄に入れる(保存は押さない)。 */
async function fillJudge(page: Page, values: readonly string[], digits: string): Promise<void> {
  for (const [index, kindName] of KIND_NAMES.entries()) {
    await kijun(page, kindName).fill(values[index] ?? '');
  }
  await gosaDigits(page).selectOption(digits);
}

/** 入力欄の判定基準 6 区分と差の桁が、指定した値になっていることを確認する。 */
async function expectJudge(page: Page, values: readonly string[], digits: string): Promise<void> {
  for (const [index, kindName] of KIND_NAMES.entries()) {
    await expect(kijun(page, kindName)).toHaveValue(values[index] ?? '');
  }
  await expect(gosaDigits(page)).toHaveValue(digits);
}

/** 出力条件の画面を、検索条件なしの URL で開く。 */
async function openCondition(page: Page): Promise<void> {
  await page.goto(REPORT_PATH);
  await expect(page.getByRole('heading', { level: 1, name: '単位量計算' })).toBeVisible();
}

/** 設定値を未登録と同じ 0 に戻して保存する(後始末用。失敗しても他の後始末を止めない)。 */
async function resetJudge(browser: Browser): Promise<void> {
  const page = await browser.newPage({ baseURL: BASE_URL });
  try {
    await openCondition(page);
    await fillJudge(
      page,
      KIND_NAMES.map(() => RESET_KIJUN),
      RESET_GOSA_DIGITS,
    );
    await saveButton(page).click();
    await expect(page.getByRole('status')).toHaveText(SAVED_NOTICE);
  } finally {
    await page.close();
  }
}

test.describe.serial('単位量計算: 保存と該当なし', () => {
  test.afterAll(async ({ browser }) => {
    await resetJudge(browser);
  });

  test('基準と差の桁を変えて保存すると保存の通知が出て、開き直すと保存した値が出る', async ({
    page,
  }) => {
    await openCondition(page);
    // 保存済みの値が無いときは未登録の 0 から始まる
    await expectJudge(
      page,
      KIND_NAMES.map(() => RESET_KIJUN),
      RESET_GOSA_DIGITS,
    );

    await fillJudge(page, SAVED_KIJUN, SAVED_GOSA_DIGITS);
    await saveButton(page).click();
    await expect(page.getByRole('status')).toHaveText(SAVED_NOTICE);

    // 再読み込み
    await page.reload();
    await expectJudge(page, SAVED_KIJUN, SAVED_GOSA_DIGITS);

    // 別のページ(トップ)へ移ってから、帳票のリンクで戻る
    await page.goto('/');
    await page
      .getByRole('region', { name: '帳票' })
      .getByRole('link', { name: '単位量計算' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: '単位量計算' })).toBeVisible();
    await expectJudge(page, SAVED_KIJUN, SAVED_GOSA_DIGITS);
  });

  test('結果を表示だけでは基準が保存されず、開き直すと保存済みの値に戻る', async ({ page }) => {
    await openCondition(page);
    await expectJudge(page, SAVED_KIJUN, SAVED_GOSA_DIGITS);

    // 保存していない別の値を入れて、結果の表示だけを押す(伝票が無い範囲にして、他の実績に依存しない)
    await fillJudge(
      page,
      KIND_NAMES.map(() => UNSAVED_KIJUN),
      UNSAVED_GOSA_DIGITS,
    );
    await field(page, '出荷日(開始)').fill(EMPTY_DATE);
    await field(page, '出荷日(終了)').fill(EMPTY_DATE);
    await showButton(page).click();

    // 結果表示後の URL には入力値が載り、入力欄にも入力した値が残る
    await expect(page).toHaveURL(/\?.+/);
    await expect(page.getByText(NO_TICKETS_NOTICE)).toBeVisible();
    await expectJudge(
      page,
      KIND_NAMES.map(() => UNSAVED_KIJUN),
      UNSAVED_GOSA_DIGITS,
    );

    // 検索条件なしで開き直すと、保存済みの値に戻る
    await openCondition(page);
    await expectJudge(page, SAVED_KIJUN, SAVED_GOSA_DIGITS);
  });

  test('条件に合う伝票が無い範囲では、該当なしの案内が出て結果は出ない', async ({ page }) => {
    await openCondition(page);
    await field(page, '出荷日(開始)').fill(EMPTY_DATE);
    await field(page, '出荷日(終了)').fill(EMPTY_DATE);
    await showButton(page).click();

    await expect(page.getByText(NO_TICKETS_NOTICE)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '結果' })).toHaveCount(0);
    await expect(page.locator('table')).toHaveCount(0);

    // 出荷No の範囲が実績に無い場合も同じ(出荷日は広く取る)
    await openCondition(page);
    await field(page, '出荷日(開始)').fill(EMPTY_DATE);
    await field(page, '出荷日(終了)').fill('2099-12-31');
    await field(page, '出荷No(開始)').fill('999');
    await field(page, '出荷No(終了)').fill('999');
    await showButton(page).click();

    await expect(page.getByText(NO_TICKETS_NOTICE)).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '結果' })).toHaveCount(0);
  });
});
