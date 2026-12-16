import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

// 予定 → 伝票 → バッチの通しの確認(shukka-flow 7.1)。
// 全スペックが 1 つの DB を共有するため、使うデータは契約 FLOWC1/FLOWC2・配合 FLOWMIX1/FLOWMIX2・ビン番号 1〜2 に限り、
// 最後(失敗しても)に バッチ → 伝票 → 予定 → 配合 → ビン → 契約 の順に画面から削除して空に戻す。
// startup.spec.ts が「業務テーブルは空」を確認する(ファイル名順で後に実行される)。

const PORT = 3120;
const SHIP_DATE = '2026-01-15';

const CONTRACT_1 = { code: 'FLOWC1', site: 'フロー現場1' } as const;
const CONTRACT_2 = { code: 'FLOWC2', site: 'フロー現場2' } as const;
const CONTRACTS = [CONTRACT_1, CONTRACT_2] as const;

const MIX_1 = { no: 'FLOWMIX1', callName: 'フロー配合1' } as const;
const MIX_2 = { no: 'FLOWMIX2', callName: 'フロー配合2' } as const;
const MIXES = [MIX_1, MIX_2] as const;

const CEMENT = { binNo: '1', kindLabel: 'セメント', name: 'フローセメント', symbol: 'FC' } as const;
const FINE = { binNo: '2', kindLabel: '細骨材', name: 'フロー細骨材', symbol: 'FS' } as const;
const BINS = [CEMENT, FINE] as const;

const DELETED = '削除しました。';

const confirmDialog = (page: Page): Locator => page.getByRole('alertdialog', { name: '確認' });
const listRows = (page: Page): Locator =>
  page.getByRole('region', { name: '一覧' }).locator('tbody tr');

/** 「登録」を押し、確認ダイアログに「はい」と答える。 */
async function registerWithYes(page: Page): Promise<void> {
  await page.getByRole('button', { name: '登録', exact: true }).click();
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toBeHidden();
}

/** 選択中の行を「削除」し、確認ダイアログに「はい」と答える。 */
async function deleteSelectedWithYes(page: Page): Promise<void> {
  await page.getByRole('button', { name: '削除', exact: true }).click();
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toBeHidden();
}

/** 一覧の先頭行を選んで削除する操作を、条件に合う行が無くなるまで繰り返す(後始末用)。 */
async function deleteAllRows(page: Page, filter?: RegExp): Promise<void> {
  const rows = filter === undefined ? listRows(page) : listRows(page).filter({ hasText: filter });
  for (let remaining = await rows.count(); remaining > 0; remaining = await rows.count()) {
    await rows.first().click();
    await deleteSelectedWithYes(page);
    await expect(rows).toHaveCount(remaining - 1);
  }
}

/** 途中で失敗してもデータを残さないための後始末(バッチ → 伝票 → 予定 → 配合 → ビン → 契約)。 */
async function cleanUp(browser: Browser): Promise<void> {
  const page = await browser.newPage({ baseURL: `http://localhost:${PORT}` });
  try {
    for (const path of ['batches', 'tickets', 'plans']) {
      await page.goto(`/shukka/${path}?date=${SHIP_DATE}`);
      await deleteAllRows(page);
    }
    await page.goto('/master/mixes');
    for (const mix of MIXES) await deleteAllRows(page, new RegExp(mix.no));
    await page.goto('/master/bins');
    for (const bin of BINS) await deleteAllRows(page, new RegExp(bin.name));
    await page.goto('/master/contracts');
    for (const contract of CONTRACTS) await deleteAllRows(page, new RegExp(contract.code));
  } finally {
    await page.close();
  }
}

async function createContract(page: Page, contract: (typeof CONTRACTS)[number]): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await page.getByLabel('契約コード', { exact: true }).fill(contract.code);
  await page.getByLabel('施工者名', { exact: true }).fill('フロー施工');
  await page.getByLabel('現場名', { exact: true }).fill(contract.site);
  await registerWithYes(page);
  await expect(page.getByRole('row', { name: new RegExp(contract.code) })).toBeVisible();
}

async function createBin(page: Page, bin: (typeof BINS)[number]): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await page.getByLabel('ビン番号', { exact: true }).fill(bin.binNo);
  await page.getByLabel('材料区分', { exact: true }).selectOption({ label: bin.kindLabel });
  await page.getByLabel('材料名', { exact: true }).fill(bin.name);
  await page.getByLabel('ビン記号', { exact: true }).fill(bin.symbol);
  await page.getByLabel('計量値の小数桁', { exact: true }).fill('0');
  await registerWithYes(page);
  await expect(page.getByRole('row', { name: new RegExp(bin.name) })).toBeVisible();
}

async function createMix(page: Page, mix: (typeof MIXES)[number]): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await page.getByLabel('配合番号', { exact: true }).fill(mix.no);
  await page.getByLabel('呼び方', { exact: true }).fill(mix.callName);
  const cell = (bin: (typeof BINS)[number], field: string) =>
    page.getByLabel(`ビン${bin.binNo} ${bin.name}の${field}`, { exact: true });
  await cell(CEMENT, '単位量').fill('300');
  await cell(FINE, '単位量').fill('800');
  await cell(FINE, '比率(%)').fill('100');
  // 細骨材 1 本・比率 100 なので、配合表単位量は入力した単位量と同じで、反映の確認は出ない
  await page.getByRole('button', { name: '反映', exact: true }).click();
  await expect(cell(FINE, '配合表単位量')).toHaveValue('800');
  await registerWithYes(page);
  await expect(page.getByRole('row', { name: new RegExp(mix.no) })).toBeVisible();
}

/** 予定の入力欄に入れて登録する(出荷日は画面の既定のまま)。 */
async function registerPlan(
  page: Page,
  contract: (typeof CONTRACTS)[number],
  mix: (typeof MIXES)[number],
  quantity: string,
): Promise<void> {
  await page.getByRole('button', { name: '新規', exact: true }).click();
  await page.getByLabel('契約', { exact: true }).fill(contract.code);
  await page.getByLabel('契約', { exact: true }).press('Enter');
  await page.getByLabel('配合', { exact: true }).fill(mix.no);
  await page.getByLabel('配合', { exact: true }).press('Enter');
  await page.getByLabel('予定数量', { exact: true }).fill(quantity);
  await page.getByLabel('開始時刻', { exact: true }).fill('08:30');
  await registerWithYes(page);
}

const notice = (page: Page): Locator => page.getByRole('status');

test.describe.serial('出荷: 予定 → 伝票 → バッチの通し', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser);
  });

  test('マスタ(契約・ビン・配合)を画面から用意する', async ({ page }) => {
    await page.goto('/master/contracts');
    for (const contract of CONTRACTS) await createContract(page, contract);
    await page.goto('/master/bins');
    for (const bin of BINS) await createBin(page, bin);
    await page.goto('/master/mixes');
    for (const mix of MIXES) await createMix(page, mix);
  });

  test('予定を登録すると出荷No-枝番が通知され、一覧は番号順に並ぶ', async ({ page }) => {
    await page.goto(`/shukka/plans?date=${SHIP_DATE}`);
    await expect(page.getByRole('heading', { level: 1, name: '出荷予定' })).toBeVisible();
    await expect(page.locator('#plan-shipDate')).toHaveValue(SHIP_DATE);

    await registerPlan(page, CONTRACT_1, MIX_1, '4.5');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01');

    await registerPlan(page, CONTRACT_2, MIX_1, '3');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 002-01');

    // 同じ契約の 2 件目は同じ出荷No の次の枝番になる
    await registerPlan(page, CONTRACT_1, MIX_2, '2');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-02');

    const rows = listRows(page);
    await expect(rows).toHaveCount(3);
    const cells = (index: number) => rows.nth(index).locator('td');
    await expect(cells(0)).toHaveText([
      SHIP_DATE,
      '001-01',
      CONTRACT_1.site,
      MIX_1.callName,
      '4.5',
      '08:30',
      '',
    ]);
    await expect(cells(1)).toHaveText([
      SHIP_DATE,
      '001-02',
      CONTRACT_1.site,
      MIX_2.callName,
      '2',
      '08:30',
      '',
    ]);
    await expect(cells(2)).toHaveText([
      SHIP_DATE,
      '002-01',
      CONTRACT_2.site,
      MIX_1.callName,
      '3',
      '08:30',
      '',
    ]);
  });

  test('最大番号の予定を削除すると、次の登録で同じ出荷No-枝番が使われる', async ({ page }) => {
    await page.goto(`/shukka/plans?date=${SHIP_DATE}`);
    await listRows(page).filter({ hasText: '002-01' }).click();
    await page.getByRole('button', { name: '削除', exact: true }).click();
    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'いいえ' })).toBeFocused();
    await dialog.getByRole('button', { name: 'いいえ' }).click();
    await expect(dialog).toBeHidden();
    await expect(listRows(page)).toHaveCount(3);

    await deleteSelectedWithYes(page);
    await expect(notice(page)).toHaveText(DELETED);
    await expect(listRows(page)).toHaveCount(2);
    await expect(listRows(page).filter({ hasText: '002-01' })).toHaveCount(0);

    await registerPlan(page, CONTRACT_2, MIX_1, '3');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 002-01');
    await expect(listRows(page)).toHaveCount(3);
  });

  test('伝票を登録すると出荷No-枝番と伝票No が通知され、一覧に出る', async ({ page }) => {
    await page.goto(`/shukka/tickets?date=${SHIP_DATE}`);
    await expect(page.getByRole('heading', { level: 1, name: '出荷実績' })).toBeVisible();

    await page
      .getByLabel('予定', { exact: true })
      .selectOption({ label: `001-01 ${CONTRACT_1.site} ${MIX_1.callName}` });
    await expect(page.getByLabel('契約', { exact: true })).toHaveValue(CONTRACT_1.code);
    await expect(page.getByLabel('次の伝票No(目安)')).toHaveValue('1');
    await page.getByLabel('車番', { exact: true }).fill('1234');
    await page.getByLabel('製造量', { exact: true }).fill('4.5');
    await page.getByLabel('発時刻', { exact: true }).fill('09:00');
    await registerWithYes(page);

    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01 / 伝票No: 1');
    const rows = listRows(page);
    await expect(rows).toHaveCount(1);
    await expect(rows.first().locator('td')).toHaveText([
      '001-01',
      '1',
      CONTRACT_1.site,
      MIX_1.callName,
      '1234',
      '4.5',
      '09:00',
      '1',
    ]);
  });

  test('バッチをビンごとの明細つきで登録でき、一覧に出る', async ({ page }) => {
    await page.goto(`/shukka/batches?date=${SHIP_DATE}`);
    await expect(page.getByRole('heading', { level: 1, name: '動荷重' })).toBeVisible();

    await page.getByLabel('伝票', { exact: true }).selectOption({ index: 1 });
    await expect(page.getByLabel('バッチ数', { exact: true })).toHaveValue('1');
    await expect(page.getByLabel('当日累計バッチ数', { exact: true })).toHaveValue('1');
    await page.getByLabel('計量時刻', { exact: true }).fill('09:30');
    await page.getByLabel('練量', { exact: true }).fill('1.5');

    const cell = (bin: (typeof BINS)[number], field: string) =>
      page.getByLabel(`ビン${bin.binNo} ${bin.name}の${field}`, { exact: true });
    // セメントは表面水率を入力できない(読み取り専用)。細骨材は入力できる
    await expect(cell(CEMENT, '表面水率')).toHaveAttribute('readonly', '');
    await expect(cell(FINE, '表面水率')).not.toHaveAttribute('readonly', '');
    await cell(CEMENT, '設定値').fill('300');
    await cell(CEMENT, '計量値').fill('301');
    await cell(FINE, '設定値').fill('800');
    await cell(FINE, '計量値').fill('805');
    await cell(FINE, '表面水率').fill('3.5');
    await registerWithYes(page);

    await expect(notice(page)).toHaveText(
      '登録しました。出荷No-枝番: 001-01 / 伝票No: 1 / バッチ数: 1',
    );
    const rows = listRows(page);
    await expect(rows).toHaveCount(1);
    await expect(rows.first().locator('td')).toHaveText(['1', '09:30', '001-01', '1', '1', '1.5']);
  });

  test('保存した明細が選び直した行に表示される', async ({ page }) => {
    await page.goto(`/shukka/batches?date=${SHIP_DATE}`);
    await listRows(page).first().click();
    await expect(page.getByLabel('バッチ数', { exact: true })).toHaveValue('1');
    await expect(page.getByLabel(`ビン1 ${CEMENT.name}の計量値`, { exact: true })).toHaveValue(
      '301',
    );
    await expect(page.getByLabel(`ビン2 ${FINE.name}の計量値`, { exact: true })).toHaveValue('805');
    await expect(page.getByLabel(`ビン2 ${FINE.name}の表面水率`, { exact: true })).toHaveValue(
      '3.5',
    );
  });
});
