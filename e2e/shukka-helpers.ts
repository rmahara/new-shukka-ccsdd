import { expect, type Browser, type Locator, type Page } from '@playwright/test';

// 出荷フローの E2E(shukka-flow 7.2 / 7.3)で共有する操作と後始末。
// 全スペックが 1 つの DB を共有するため、使ったデータは afterAll の cleanUp で必ず画面から削除して空に戻す。

export const PORT = 3120;
export const BASE_URL = `http://localhost:${PORT}`;

export interface ContractData {
  readonly code: string;
  readonly site: string;
}
export interface MixData {
  readonly no: string;
  readonly callName: string;
}
export interface BinData {
  readonly binNo: string;
  readonly kindLabel: string;
  readonly name: string;
  readonly symbol: string;
}
export interface Dataset {
  readonly dates: readonly string[];
  readonly contracts: readonly ContractData[];
  readonly mixes: readonly MixData[];
  readonly cement: BinData;
  readonly fine: BinData;
}

export const confirmDialog = (page: Page): Locator =>
  page.getByRole('alertdialog', { name: '確認' });
export const listRows = (page: Page): Locator =>
  page.getByRole('region', { name: '一覧' }).locator('tbody tr');
export const notice = (page: Page): Locator => page.getByRole('status');
export const errorNotice = (page: Page): Locator => page.locator('p[role="alert"]');

/** 「登録」を押し、確認ダイアログに「はい」と答える。 */
export async function registerWithYes(page: Page): Promise<void> {
  await page.getByRole('button', { name: '登録', exact: true }).click();
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toBeHidden();
}

/** 選択中の行を「削除」し、確認ダイアログに「はい」と答える。 */
export async function deleteSelectedWithYes(page: Page): Promise<void> {
  await page.getByRole('button', { name: '削除', exact: true }).click();
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toBeHidden();
}

/** 条件に合う行が無くなるまで、先頭行を選んで削除する(後始末用)。 */
async function deleteAllRows(page: Page, filter?: RegExp): Promise<void> {
  const rows = filter === undefined ? listRows(page) : listRows(page).filter({ hasText: filter });
  for (let remaining = await rows.count(); remaining > 0; remaining = await rows.count()) {
    await rows.first().click();
    await deleteSelectedWithYes(page);
    await expect(rows).toHaveCount(remaining - 1);
  }
}

/** 途中で失敗してもデータを残さない後始末(バッチ → 伝票 → 予定 → 配合 → ビン → 契約)。 */
export async function cleanUp(browser: Browser, data: Dataset): Promise<void> {
  const page = await browser.newPage({ baseURL: BASE_URL });
  try {
    for (const path of ['batches', 'tickets', 'plans']) {
      for (const date of data.dates) {
        await page.goto(`/shukka/${path}?date=${date}`);
        await deleteAllRows(page);
      }
    }
    await page.goto('/master/mixes');
    for (const mix of data.mixes) await deleteAllRows(page, new RegExp(mix.no));
    await page.goto('/master/bins');
    for (const bin of [data.cement, data.fine]) await deleteAllRows(page, new RegExp(bin.name));
    await page.goto('/master/contracts');
    for (const contract of data.contracts) await deleteAllRows(page, new RegExp(contract.code));
  } finally {
    await page.close();
  }
}

export async function createContract(page: Page, contract: ContractData): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await page.getByLabel('契約コード', { exact: true }).fill(contract.code);
  await page.getByLabel('施工者名', { exact: true }).fill('E2E施工');
  await page.getByLabel('現場名', { exact: true }).fill(contract.site);
  await registerWithYes(page);
  await expect(page.getByRole('row', { name: new RegExp(contract.code) })).toBeVisible();
}

export async function createBin(page: Page, bin: BinData): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await page.getByLabel('ビン番号', { exact: true }).fill(bin.binNo);
  await page.getByLabel('材料区分', { exact: true }).selectOption({ label: bin.kindLabel });
  await page.getByLabel('材料名', { exact: true }).fill(bin.name);
  await page.getByLabel('ビン記号', { exact: true }).fill(bin.symbol);
  await page.getByLabel('計量値の小数桁', { exact: true }).fill('0');
  await registerWithYes(page);
  await expect(page.getByRole('row', { name: new RegExp(bin.name) })).toBeVisible();
}

export async function createMix(page: Page, mix: MixData, data: Dataset): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await page.getByLabel('配合番号', { exact: true }).fill(mix.no);
  await page.getByLabel('呼び方', { exact: true }).fill(mix.callName);
  const cell = (bin: BinData, field: string) =>
    page.getByLabel(`ビン${bin.binNo} ${bin.name}の${field}`, { exact: true });
  await cell(data.cement, '単位量').fill('300');
  await cell(data.fine, '単位量').fill('800');
  await cell(data.fine, '比率(%)').fill('100');
  await page.getByRole('button', { name: '反映', exact: true }).click();
  await expect(cell(data.fine, '配合表単位量')).toHaveValue('800');
  await registerWithYes(page);
  await expect(page.getByRole('row', { name: new RegExp(mix.no) })).toBeVisible();
}

/** 契約 → ビン → 配合の順に、マスタを画面から用意する。 */
export async function createMasters(page: Page, data: Dataset): Promise<void> {
  await page.goto('/master/contracts');
  for (const contract of data.contracts) await createContract(page, contract);
  await page.goto('/master/bins');
  for (const bin of [data.cement, data.fine]) await createBin(page, bin);
  await page.goto('/master/mixes');
  for (const mix of data.mixes) await createMix(page, mix, data);
}

/** 予定の入力欄に入れる(登録は押さない。出荷日は画面の既定のまま)。 */
export async function fillPlan(
  page: Page,
  contract: ContractData,
  mix: MixData,
  quantity: string,
): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await page.getByLabel('契約', { exact: true }).fill(contract.code);
  await page.getByLabel('契約', { exact: true }).press('Enter');
  await page.getByLabel('配合', { exact: true }).fill(mix.no);
  await page.getByLabel('配合', { exact: true }).press('Enter');
  await page.getByLabel('予定数量', { exact: true }).fill(quantity);
  await page.getByLabel('開始時刻', { exact: true }).fill('08:30');
}

export async function registerPlan(
  page: Page,
  contract: ContractData,
  mix: MixData,
  quantity: string,
): Promise<void> {
  await fillPlan(page, contract, mix, quantity);
  await registerWithYes(page);
}

/** 伝票の入力欄に入れる(登録は押さない)。 */
export async function fillTicket(
  page: Page,
  planLabel: string,
  vehicleNo: string,
  departureTime: string,
): Promise<void> {
  await page.getByLabel('予定', { exact: true }).selectOption({ label: planLabel });
  await page.getByLabel('車番', { exact: true }).fill(vehicleNo);
  await page.getByLabel('製造量', { exact: true }).fill('1.5');
  await page.getByLabel('発時刻', { exact: true }).fill(departureTime);
}

/** バッチの入力欄に入れる(登録は押さない)。dailyBatchSeq を省くと画面の初期値のまま。 */
export async function fillBatch(
  page: Page,
  data: Dataset,
  weighTime: string,
  dailyBatchSeq?: string,
): Promise<void> {
  if (dailyBatchSeq !== undefined) {
    await page.getByLabel('当日累計バッチ数', { exact: true }).fill(dailyBatchSeq);
  }
  await page.getByLabel('計量時刻', { exact: true }).fill(weighTime);
  await page.getByLabel('練量', { exact: true }).fill('1.5');
  const cell = (field: string) =>
    page.getByLabel(`ビン${data.cement.binNo} ${data.cement.name}の${field}`, { exact: true });
  await cell('設定値').fill('300');
  await cell('計量値').fill('301');
}
