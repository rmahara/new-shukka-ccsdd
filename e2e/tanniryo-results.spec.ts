import { expect, test, type Page } from '@playwright/test';
import {
  cleanUp,
  createMasters,
  fillTicket,
  notice,
  registerPlan,
  registerWithYes,
  type Dataset,
} from './shukka-helpers';

// 単位量計算の結果の確認表示(tanniryo-calc 6.3。要件 11.1〜11.3)。
// 合格になる伝票と不合格になる伝票を画面から登録し、出力条件の画面で判定基準を入力欄に入れて(保存しない)結果を表示する。
// 全スペックが 1 つの DB を共有するため、使うデータは契約 TANC1/TANC2・配合 TANMIX1・ビン 1〜2 に限り、
// 最後(失敗しても)に画面から削除して空に戻す(startup.spec.ts が「業務テーブルは空」を確認する)。
// 判定基準は保存しないので、設定値は触らない。保存を確認する 6.4(tanniryo-save.spec.ts)より先に実行される。

const SHIP_DATE = '2026-03-05';
const DATA: Dataset = {
  dates: [SHIP_DATE],
  contracts: [
    { code: 'TANC1', site: '単位量現場1' },
    { code: 'TANC2', site: '単位量現場2' },
  ],
  mixes: [{ no: 'TANMIX1', callName: '単位量配合1' }],
  cement: { binNo: '1', kindLabel: 'セメント', name: '単位量セメント', symbol: 'TC' },
  fine: { binNo: '2', kindLabel: '細骨材', name: '単位量細骨材', symbol: 'TS' },
};
const [CONTRACT_PASS, CONTRACT_FAIL] = DATA.contracts;
const [MIX] = DATA.mixes;

// 配合の単位量(セメント 300、細骨材 800)に合わせた設定値。計量値が設定値と同じなら差は 0%
const CEMENT_SET = '300';
const FINE_SET = '800';
const WEIGH_MATCHED = { cement: '300', fine: '800' } as const;
// セメントだけ設定値から大きくずらす(差は約 +33%)。基準 1% を超えて不合格になる
const WEIGH_SHIFTED = { cement: '400', fine: '800' } as const;
const KIJUN = '1';

const PASS_LABEL = `001-01 ${CONTRACT_PASS?.site} ${MIX?.callName}`;
const FAIL_LABEL = `002-01 ${CONTRACT_FAIL?.site} ${MIX?.callName}`;
const REPORT_PATH = '/report/tanniryo';

const field = (page: Page, label: string) => page.getByLabel(label, { exact: true });

/** 動荷重のバッチ 1 件(セメントと細骨材の設定値・計量値つき)を、伝票の位置を指定して登録する。 */
async function registerBatch(
  page: Page,
  ticketIndex: number,
  weigh: { readonly cement: string; readonly fine: string },
): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await field(page, '伝票').selectOption({ index: ticketIndex });
  await field(page, '計量時刻').fill('09:30');
  await field(page, '練量').fill('1.5');
  const cell = (bin: Dataset['cement'], name: string) =>
    field(page, `ビン${bin.binNo} ${bin.name}の${name}`);
  await cell(DATA.cement, '設定値').fill(CEMENT_SET);
  await cell(DATA.cement, '計量値').fill(weigh.cement);
  await cell(DATA.fine, '設定値').fill(FINE_SET);
  await cell(DATA.fine, '計量値').fill(weigh.fine);
  await registerWithYes(page);
  await expect(notice(page)).toContainText('バッチ数: 1');
}

/** 出荷日・出荷No を登録した伝票だけに絞り、判定基準を入力欄に入れる(保存はしない)。 */
async function fillCondition(page: Page): Promise<void> {
  await field(page, '出荷日(開始)').fill(SHIP_DATE);
  await field(page, '出荷日(終了)').fill(SHIP_DATE);
  await field(page, '出荷No(開始)').fill('001');
  await field(page, '出荷No(終了)').fill('002');
  await field(page, 'セメント(基準)').fill(KIJUN);
  await field(page, '細骨材(基準)').fill(KIJUN);
}

test.describe.serial('単位量計算: 結果の確認表示', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser, DATA);
  });

  test('マスタ・予定・伝票・動荷重(合格 1 件・不合格 1 件)を画面から用意する', async ({ page }) => {
    await createMasters(page, DATA);

    await page.goto(`/shukka/plans?date=${SHIP_DATE}`);
    await registerPlan(page, CONTRACT_PASS!, MIX!, '1.5');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01');
    await registerPlan(page, CONTRACT_FAIL!, MIX!, '1.5');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 002-01');

    await page.goto(`/shukka/tickets?date=${SHIP_DATE}`);
    await fillTicket(page, PASS_LABEL, '1111', '09:00');
    await registerWithYes(page);
    await expect(notice(page)).toContainText('出荷No-枝番: 001-01');
    // 登録後は登録した行が選ばれた状態なので、「新規」で入力欄を空にしてから 2 件目を入れる
    await page.getByRole('button', { name: '新規', exact: true }).click();
    await fillTicket(page, FAIL_LABEL, '2222', '09:10');
    await registerWithYes(page);
    await expect(notice(page)).toContainText('出荷No-枝番: 002-01');

    await page.goto(`/shukka/batches?date=${SHIP_DATE}`);
    await registerBatch(page, 1, WEIGH_MATCHED);
    await registerBatch(page, 2, WEIGH_SHIFTED);
  });

  test('トップの帳票から開き、基準を入力して結果を表示すると、合格と不合格が文字で分かる', async ({
    page,
  }) => {
    await page.goto('/');
    await page
      .getByRole('region', { name: '帳票' })
      .getByRole('link', { name: '単位量計算' })
      .click();
    await expect(page).toHaveURL(new RegExp(`${REPORT_PATH}$`));
    await expect(page.getByRole('heading', { level: 1, name: '単位量計算' })).toBeVisible();
    // 結果はまだ出ていない
    await expect(page.getByRole('heading', { level: 2, name: '結果' })).toHaveCount(0);

    await fillCondition(page);
    await page.getByRole('button', { name: '結果を表示', exact: true }).click();

    await expect(page.getByRole('heading', { level: 2, name: '結果' })).toBeVisible();
    await expect(page.getByText('対象の伝票数: 2 件')).toBeVisible();

    const tickets = page.getByRole('heading', { level: 3 });
    await expect(tickets).toHaveCount(2);
    await expect(tickets.nth(0)).toContainText('出荷No-枝番 001-01');
    await expect(tickets.nth(0)).toContainText('すべて合格');
    await expect(tickets.nth(0)).not.toContainText('不合格');
    await expect(tickets.nth(1)).toContainText('出荷No-枝番 002-01');
    await expect(tickets.nth(1)).toContainText('不合格あり');

    // 伝票ごとに、順算・判定・逆算の表が出る
    await expect(page.locator('table')).toHaveCount(2);
    // 不合格の列は色だけでなく「不合格」の文字で示される
    await expect(page.locator('table').getByText('不合格').first()).toBeVisible();
  });

  test('結果を表示しても判定基準は保存されず、開き直すと未登録の 0 に戻る', async ({ page }) => {
    await page.goto(REPORT_PATH);
    await expect(field(page, 'セメント(基準)')).toHaveValue('0');
    await expect(field(page, '細骨材(基準)')).toHaveValue('0');

    // トップから入り直しても同じ
    await page.goto('/');
    await page
      .getByRole('region', { name: '帳票' })
      .getByRole('link', { name: '単位量計算' })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: '単位量計算' })).toBeVisible();
    await expect(field(page, 'セメント(基準)')).toHaveValue('0');
    await expect(field(page, '細骨材(基準)')).toHaveValue('0');
  });
});
