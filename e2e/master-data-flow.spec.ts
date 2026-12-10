import { expect, test, type Browser, type Page } from '@playwright/test';

// ビン → 配合の登録から削除までの通しの確認(master-data 7.1)。
// 全スペックが 1 つの DB を共有するため、使うデータはビン番号 1〜4 と配合番号 E2E-MIX1 に限る。
// startup.spec.ts が「業務テーブルは空」を確認するため(ファイル名順で後に実行される)、配合もビンも最後に削除する。

const MIX_NO = 'E2E-MIX1';
const PORT = 3120;

interface BinSeed {
  readonly binNo: string;
  readonly kindLabel: string;
  readonly name: string;
  readonly symbol: string;
}

const CEMENT: BinSeed = { binNo: '1', kindLabel: 'セメント', name: '普通セメント', symbol: 'C1' };
const FINE_A: BinSeed = { binNo: '2', kindLabel: '細骨材', name: '細骨材A', symbol: 'S1' };
const FINE_B: BinSeed = { binNo: '3', kindLabel: '細骨材', name: '細骨材B', symbol: 'S2' };
const COARSE: BinSeed = { binNo: '4', kindLabel: '粗骨材', name: '粗骨材A', symbol: 'G1' };
const BINS: readonly BinSeed[] = [CEMENT, FINE_A, FINE_B, COARSE];

const SYMBOL_ERROR = 'ビン記号は半角英数字 1〜5 文字で入力してください。';
const RATIO_TOTAL_ERROR =
  '細骨材の比率の合計が 100 になっていません(合計 90)。比率を直してください。';
const REFLECT_REQUIRED = '配合表単位量に反映してから登録してください。';
const REGISTERED = '登録しました。';
const DELETED = '削除しました。';

/** ビンの入力欄に値を入れる(登録はしない)。 */
async function fillBin(page: Page, bin: BinSeed, symbol: string): Promise<void> {
  await page.getByLabel('ビン番号', { exact: true }).fill(bin.binNo);
  await page.getByLabel('材料区分', { exact: true }).selectOption({ label: bin.kindLabel });
  await page.getByLabel('材料名', { exact: true }).fill(bin.name);
  await page.getByLabel('ビン記号', { exact: true }).fill(symbol);
  await page.getByLabel('計量値の小数桁', { exact: true }).fill('0');
}

/** 「登録」を押し、確認ダイアログに「はい」と答える。 */
async function registerWithYes(page: Page): Promise<void> {
  await page.getByRole('button', { name: '登録', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: '確認' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toBeHidden();
}

/** Server Action 呼び出し(POST + Next-Action ヘッダ)の件数を数える。段階の頭で作る。 */
function trackServerActions(page: Page): { readonly count: () => number } {
  let total = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] !== undefined) total += 1;
  });
  return { count: () => total };
}

/** 登録・削除の完了後に操作ボタンが戻るのを待つ(送信中は無効になる)。 */
async function expectIdle(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: '登録', exact: true })).toBeEnabled();
}

/** 一覧の行を選んで削除する。行が無ければ何もしない(後始末用)。 */
async function deleteRowIfPresent(page: Page, name: RegExp): Promise<void> {
  const row = page.getByRole('row', { name });
  if ((await row.count()) === 0) return;
  await row.click();
  await page.getByRole('button', { name: '削除', exact: true }).click();
  const dialog = page.getByRole('alertdialog', { name: '確認' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(row).toHaveCount(0);
}

/** 途中で失敗してもデータを残さない(startup.spec.ts を巻き込まない)ための後始末。 */
async function cleanUp(browser: Browser): Promise<void> {
  const page = await browser.newPage({ baseURL: `http://localhost:${PORT}` });
  try {
    await page.goto('/master/mixes');
    await deleteRowIfPresent(page, new RegExp(MIX_NO));
    await page.goto('/master/bins');
    for (const bin of BINS) await deleteRowIfPresent(page, new RegExp(bin.name));
  } finally {
    await page.close();
  }
}

/** 配合の表の入力欄(ビン番号と名前、項目名で特定する)。 */
function mixCell(page: Page, bin: BinSeed, field: string) {
  return page.getByLabel(`ビン${bin.binNo} ${bin.name}の${field}`, { exact: true });
}

async function fillMixAmounts(
  page: Page,
  amounts: readonly { bin: BinSeed; input: string; ratio: string }[],
): Promise<void> {
  for (const { bin, input, ratio } of amounts) {
    await mixCell(page, bin, '単位量').fill(input);
    await mixCell(page, bin, '比率(%)').fill(ratio);
  }
}

test.describe.serial('マスタ: ビン → 配合の通し', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser);
  });

  test('メニューからビンマスタへ遷移できる', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'ビンマスタ' }).click();
    await expect(page).toHaveURL(/\/master\/bins$/);
    await expect(page.getByRole('heading', { level: 1, name: 'ビンマスタ' })).toBeVisible();
  });

  test('ビン記号が不正だと、サーバーを呼ばずに項目別エラーが表示される', async ({ page }) => {
    await page.goto('/master/bins');
    const actions = trackServerActions(page);
    await fillBin(page, CEMENT, '');
    await registerWithYes(page);
    await expect(page.getByText(SYMBOL_ERROR)).toBeVisible();
    await expectIdle(page);
    expect(actions.count()).toBe(0);
    await expect(page.getByText(REGISTERED)).toBeHidden();
    await expect(page.getByRole('row', { name: /普通セメント/ })).toHaveCount(0);
  });

  test('ビンを 4 件登録すると、保存のたびに一覧へ反映される', async ({ page }) => {
    await page.goto('/master/bins');
    for (const bin of BINS) {
      await page.getByRole('button', { name: '新規', exact: true }).click();
      await fillBin(page, bin, bin.symbol);
      await registerWithYes(page);
      await expect(
        page.getByRole('row', { name: new RegExp(`${bin.name}\\s+${bin.symbol}`) }),
      ).toBeVisible();
    }
    await expect(page.getByRole('status')).toHaveText(REGISTERED);
    await expect(page.getByRole('row')).toHaveCount(BINS.length + 1);
  });

  test('配合を反映なしで登録すると拒否され、保存されない', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: '配合マスタ' }).click();
    await expect(page).toHaveURL(/\/master\/mixes$/);
    await expect(page.getByLabel('容積割増', { exact: true })).toHaveValue('1.015');

    await page.getByLabel('配合番号', { exact: true }).fill(MIX_NO);
    await page.getByLabel('呼び方', { exact: true }).fill('E2E 配合');
    await fillMixAmounts(page, [
      { bin: CEMENT, input: '300', ratio: '' },
      { bin: FINE_A, input: '400', ratio: '60' },
      { bin: FINE_B, input: '400', ratio: '40' },
      { bin: COARSE, input: '1000', ratio: '100' },
    ]);
    const actions = trackServerActions(page);
    await registerWithYes(page);
    await expect(page.getByText(REFLECT_REQUIRED)).toBeVisible();
    // 画面側では検出できず、サーバーが呼ばれて拒否した
    expect(actions.count()).toBeGreaterThanOrEqual(1);
    await expect(page.getByRole('row', { name: new RegExp(MIX_NO) })).toHaveCount(0);
  });

  test('区分別の比率合計エラーを直し、反映してから登録すると一覧に出る', async ({ page }) => {
    await page.goto('/master/mixes');
    await page.getByLabel('配合番号', { exact: true }).fill(MIX_NO);
    await page.getByLabel('呼び方', { exact: true }).fill('E2E 配合');
    await fillMixAmounts(page, [
      { bin: CEMENT, input: '300', ratio: '' },
      { bin: FINE_A, input: '400', ratio: '60' },
      { bin: FINE_B, input: '400', ratio: '30' },
      { bin: COARSE, input: '1000', ratio: '100' },
    ]);

    // 比率の合計が 100 でない: 反映ボタンでも登録でも、画面側の検証で区分別のエラーが出る(サーバーは呼ばない)
    const actions = trackServerActions(page);
    await page.getByRole('button', { name: '反映', exact: true }).click();
    await expect(page.getByText(RATIO_TOTAL_ERROR)).toBeVisible();
    expect(actions.count()).toBe(0);
    await registerWithYes(page);
    await expect(page.getByText(RATIO_TOTAL_ERROR)).toBeVisible();
    await expectIdle(page);
    expect(actions.count()).toBe(0);
    await expect(page.getByRole('row', { name: new RegExp(MIX_NO) })).toHaveCount(0);

    // 直して反映する(確認は既定「いいえ」。一度「いいえ」では値が入らないことも確認)
    await mixCell(page, FINE_B, '比率(%)').fill('40');
    await page.getByRole('button', { name: '反映', exact: true }).click();
    const reflectDialog = page.getByRole('alertdialog', { name: '確認' });
    await expect(reflectDialog).toBeVisible();
    await expect(reflectDialog).toContainText('配合表単位量が変わる行があります');
    await expect(reflectDialog.getByRole('button', { name: 'いいえ' })).toBeFocused();
    await reflectDialog.getByRole('button', { name: 'いいえ' }).click();
    await expect(reflectDialog).toBeHidden();
    await expect(mixCell(page, FINE_A, '配合表単位量')).toHaveValue('');

    await page.getByRole('button', { name: '反映', exact: true }).click();
    await expect(reflectDialog).toBeVisible();
    await reflectDialog.getByRole('button', { name: 'はい' }).click();
    await expect(reflectDialog).toBeHidden();
    await expect(mixCell(page, CEMENT, '配合表単位量')).toHaveValue('300');
    await expect(mixCell(page, FINE_A, '配合表単位量')).toHaveValue('480');
    await expect(mixCell(page, FINE_B, '配合表単位量')).toHaveValue('320');
    await expect(mixCell(page, COARSE, '配合表単位量')).toHaveValue('1000');

    await registerWithYes(page);
    await expect(page.getByRole('status')).toHaveText(REGISTERED);
    await expect(
      page.getByRole('row', { name: new RegExp(`${MIX_NO}\\s+E2E 配合`) }),
    ).toBeVisible();
  });

  test('保存済みの配合を何も変更せずに登録できる', async ({ page }) => {
    await page.goto('/master/mixes');
    await page.getByRole('row', { name: new RegExp(MIX_NO) }).click();
    await expect(page.getByLabel('配合番号', { exact: true })).toHaveValue(MIX_NO);
    await expect(mixCell(page, FINE_A, '配合表単位量')).toHaveValue('480');
    await registerWithYes(page);
    await expect(page.getByRole('status')).toHaveText(REGISTERED);
    await expect(page.getByText(REFLECT_REQUIRED)).toBeHidden();
  });

  test('配合を削除すると確認に件数が出て、一覧から消える', async ({ page }) => {
    await page.goto('/master/mixes');
    await page.getByRole('row', { name: new RegExp(MIX_NO) }).click();
    await page.getByRole('button', { name: '削除', exact: true }).click();
    const dialog = page.getByRole('alertdialog', { name: '確認' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('配合表単位量 4 件も削除されます');
    await expect(dialog.getByRole('button', { name: 'いいえ' })).toBeFocused();

    // 「いいえ」では削除されない
    await dialog.getByRole('button', { name: 'いいえ' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('row', { name: new RegExp(MIX_NO) })).toBeVisible();

    await page.getByRole('button', { name: '削除', exact: true }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'はい' }).click();
    await expect(page.getByRole('status')).toHaveText(DELETED);
    await expect(page.getByRole('row', { name: new RegExp(MIX_NO) })).toHaveCount(0);
  });

  test('後始末としてビンを削除すると、一覧から消える', async ({ page }) => {
    await page.goto('/master/bins');
    for (const bin of BINS) {
      await page.getByRole('row', { name: new RegExp(`${bin.name}\\s+${bin.symbol}`) }).click();
      await page.getByRole('button', { name: '削除', exact: true }).click();
      const dialog = page.getByRole('alertdialog', { name: '確認' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'はい' }).click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('status')).toHaveText(DELETED);
      await expect(page.getByRole('row', { name: new RegExp(bin.name) })).toHaveCount(0);
    }
    await expect(page.getByRole('row')).toHaveCount(1);
  });
});
