import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';

// 確認ダイアログの実ブラウザ確認(master-data 7.2)。
// Esc の連打、閉じた後のフォーカス、Tab でダイアログの外へ出ないこと、既定の選択が「いいえ」であることを確かめる。
// 全スペックが 1 つの DB を共有するため、使うデータはビン番号 7 と配合番号 E2E-MIX2 に限り、最後に必ず削除する
// (startup.spec.ts が「業務テーブルは空」を確認する。7.1 のビン 1〜4・E2E-MIX1 とは重ならない)。

const MIX_NO = 'E2E-MIX2';
const PORT = 3120;

interface BinSeed {
  readonly binNo: string;
  readonly name: string;
  readonly symbol: string;
}

// 配合の反映で値が変わるよう、細骨材を 2 件(比率 60/40)使う。桁減らしの確認にはビン 7 を使う。
const BIN_A: BinSeed = { binNo: '7', name: 'ダイアログ確認細骨材A', symbol: 'D1' };
const BIN_B: BinSeed = { binNo: '8', name: 'ダイアログ確認細骨材B', symbol: 'D2' };
const BINS: readonly BinSeed[] = [BIN_A, BIN_B];
const ESC_PRESSES = 3;
const TAB_PRESSES = 4;

const REGISTERED = '登録しました。';
const DECLINED = '小数桁を減らす変更は確認されなかったため、保存していません。';

function dialogOf(page: Page): Locator {
  return page.getByRole('alertdialog', { name: '確認' });
}

/** Server Action 呼び出し(POST + Next-Action ヘッダ)の件数を数える。段階の頭で作る。 */
function trackServerActions(page: Page): { readonly count: () => number } {
  let total = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.headers()['next-action'] !== undefined) total += 1;
  });
  return { count: () => total };
}

/** 「登録」を押し、確認ダイアログに「はい」と答える。 */
async function registerWithYes(page: Page): Promise<void> {
  await page.getByRole('button', { name: '登録', exact: true }).click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toBeHidden();
}

/** Esc を連続で押す。ダイアログが閉じて見えなくなること(確認状態と表示が食い違わないこと)を確かめる。 */
async function pressEscRepeatedly(page: Page, dialog: Locator): Promise<void> {
  for (let i = 0; i < ESC_PRESSES; i += 1) await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

/**
 * Tab / Shift+Tab を何度押しても、ダイアログの外の操作部品にフォーカスが移らない。
 * モーダルの末尾を越えると Chromium はブラウザ側(document.body)へ抜けてから先頭へ戻るため、
 * 「ダイアログの内側か、ページ本体(body)に留まる」ことを確かめる。
 */
async function expectFocusTrapped(page: Page, dialog: Locator): Promise<void> {
  const handle = await dialog.elementHandle();
  if (handle === null) throw new Error('確認ダイアログが見つかりません。');
  let insideCount = 0;
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < TAB_PRESSES; i += 1) {
      await page.keyboard.press(key);
      const position = await handle.evaluate((element) => {
        const active = document.activeElement;
        if (active !== null && element.contains(active)) return 'inside';
        return active === document.body ? 'body' : 'outside';
      });
      expect(position).not.toBe('outside');
      if (position === 'inside') insideCount += 1;
    }
  }
  // 外へ出ずに、ダイアログ内のボタンを巡回している
  expect(insideCount).toBeGreaterThanOrEqual(TAB_PRESSES);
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

/** 途中で失敗してもデータを残さない(startup.spec.ts を巻き込まない)ための後始末。配合 → ビンの順。 */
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

function mixCell(page: Page, bin: BinSeed, field: string): Locator {
  return page.getByLabel(`ビン${bin.binNo} ${bin.name}の${field}`, { exact: true });
}

/** 一覧の行(ビン名・記号・小数桁で特定する)。 */
function binRow(page: Page, bin: BinSeed, decimals: string): Locator {
  return page.getByRole('row', { name: new RegExp(`${bin.name}\\s+${bin.symbol}\\s+${decimals}`) });
}

async function fillBinForm(page: Page, bin: BinSeed, decimals: string): Promise<void> {
  await page.getByLabel('ビン番号', { exact: true }).fill(bin.binNo);
  await page.getByLabel('材料区分', { exact: true }).selectOption({ label: '細骨材' });
  await page.getByLabel('材料名', { exact: true }).fill(bin.name);
  await page.getByLabel('ビン記号', { exact: true }).fill(bin.symbol);
  await page.getByLabel('計量値の小数桁', { exact: true }).fill(decimals);
}

test.describe.serial('マスタ: 確認ダイアログの実ブラウザ確認', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser);
  });

  test('準備: ビンを小数桁 2 で 2 件登録する', async ({ page }) => {
    await page.goto('/master/bins');
    for (const bin of BINS) {
      await page.getByRole('button', { name: '新規', exact: true }).click();
      await fillBinForm(page, bin, '2');
      await registerWithYes(page);
      await expect(page.getByRole('status')).toHaveText(REGISTERED);
      await expect(binRow(page, bin, '2')).toBeVisible();
    }
  });

  test('登録の確認: Esc の連打で登録されず、閉じた後は「登録」ボタンにフォーカスが戻る', async ({
    page,
  }) => {
    await page.goto('/master/bins');
    await page.getByRole('row', { name: new RegExp(BIN_A.name) }).click();
    await page.getByLabel('計量値の小数桁', { exact: true }).fill('3');
    const actions = trackServerActions(page);
    const registerButton = page.getByRole('button', { name: '登録', exact: true });
    const dialog = dialogOf(page);

    await registerButton.click();
    await expect(dialog).toBeVisible();
    await expectFocusTrapped(page, dialog);
    await pressEscRepeatedly(page, dialog);
    await expect(registerButton).toBeFocused();

    // 表示と確認状態が食い違っていなければ、同じ操作でもう一度開ける
    await registerButton.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'いいえ' }).click();
    await expect(dialog).toBeHidden();
    await expect(registerButton).toBeFocused();

    expect(actions.count()).toBe(0);
    await expect(page.getByText(REGISTERED)).toBeHidden();
    await expect(binRow(page, BIN_A, '2')).toBeVisible();
  });

  test('準備: ビンを使う配合を登録する', async ({ page }) => {
    await page.goto('/master/mixes');
    await page.getByLabel('配合番号', { exact: true }).fill(MIX_NO);
    await page.getByLabel('呼び方', { exact: true }).fill('E2E ダイアログ配合');
    for (const bin of BINS) await mixCell(page, bin, '単位量').fill('400');
    await mixCell(page, BIN_A, '比率(%)').fill('60');
    await mixCell(page, BIN_B, '比率(%)').fill('40');

    // 反映の確認: 既定は「いいえ」。Esc の連打では値が入らず、もう一度開ける
    const actions = trackServerActions(page);
    const reflectButton = page.getByRole('button', { name: '反映', exact: true });
    const dialog = dialogOf(page);
    await reflectButton.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'いいえ' })).toBeFocused();
    await expectFocusTrapped(page, dialog);
    await pressEscRepeatedly(page, dialog);
    await expect(reflectButton).toBeFocused();
    await expect(mixCell(page, BIN_A, '配合表単位量')).toHaveValue('');

    await reflectButton.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'いいえ' })).toBeFocused();
    await dialog.getByRole('button', { name: 'いいえ' }).click();
    await expect(dialog).toBeHidden();
    await expect(reflectButton).toBeFocused();
    await expect(mixCell(page, BIN_A, '配合表単位量')).toHaveValue('');
    expect(actions.count()).toBe(0);

    await reflectButton.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'はい' }).click();
    await expect(dialog).toBeHidden();
    await expect(mixCell(page, BIN_A, '配合表単位量')).toHaveValue('480.00');
    await expect(mixCell(page, BIN_B, '配合表単位量')).toHaveValue('320.00');

    await registerWithYes(page);
    await expect(page.getByRole('status')).toHaveText(REGISTERED);
    await expect(page.getByRole('row', { name: new RegExp(MIX_NO) })).toBeVisible();
  });

  test('桁減らしの確認: 既定は「いいえ」。Esc の連打と Tab を確かめ、同意すると保存される', async ({
    page,
  }) => {
    await page.goto('/master/bins');
    await page.getByRole('row', { name: new RegExp(BIN_A.name) }).click();
    await page.getByLabel('計量値の小数桁', { exact: true }).fill('0');
    const actions = trackServerActions(page);
    const registerButton = page.getByRole('button', { name: '登録', exact: true });
    const dialog = dialogOf(page);
    const noButton = dialog.getByRole('button', { name: 'いいえ' });

    // 閉じた後は、送信が終わって「登録」が有効に戻ったところで「登録」ボタンへフォーカスが戻る(BinEditor が明示的に戻す)。
    // Esc の連打: 保存されず、小数桁は 2 のまま
    await registerWithYesKeepingDialog(page);
    await expect(dialog).toContainText('小数桁を減らしても');
    await expect(noButton).toBeFocused();
    await expectFocusTrapped(page, dialog);
    await pressEscRepeatedly(page, dialog);
    await expect(page.getByText(DECLINED)).toBeVisible();
    await expect(registerButton).toBeFocused();
    await expect(binRow(page, BIN_A, '2')).toBeVisible();
    expect(actions.count()).toBe(1);

    // もう一度開ける。今度は「いいえ」で閉じる
    await expect(registerButton).toBeEnabled();
    await registerWithYesKeepingDialog(page);
    await expect(noButton).toBeFocused();
    await noButton.click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(DECLINED)).toBeVisible();
    await expect(registerButton).toBeFocused();
    expect(actions.count()).toBe(2);

    // 「はい」で保存される
    await expect(registerButton).toBeEnabled();
    await registerWithYesKeepingDialog(page);
    await dialog.getByRole('button', { name: 'はい' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('status')).toHaveText(REGISTERED);
    await expect(binRow(page, BIN_A, '0')).toBeVisible();
    // 保存できたあとも、フォーカスは body に落ちず「登録」ボタンにある
    await expect(registerButton).toBeFocused();
  });

  test('配合の削除の確認: 既定は「いいえ」。Esc の連打で消えず、「削除」ボタンにフォーカスが戻る', async ({
    page,
  }) => {
    await page.goto('/master/mixes');
    await page.getByRole('row', { name: new RegExp(MIX_NO) }).click();
    const actions = trackServerActions(page);
    const deleteButton = page.getByRole('button', { name: '削除', exact: true });
    const dialog = dialogOf(page);

    await deleteButton.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'いいえ' })).toBeFocused();
    await expectFocusTrapped(page, dialog);
    await pressEscRepeatedly(page, dialog);
    await expect(deleteButton).toBeFocused();
    await expect(page.getByRole('row', { name: new RegExp(MIX_NO) })).toBeVisible();

    await deleteButton.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'いいえ' }).click();
    await expect(dialog).toBeHidden();
    await expect(deleteButton).toBeFocused();
    expect(actions.count()).toBe(0);
    await expect(page.getByRole('row', { name: new RegExp(MIX_NO) })).toBeVisible();
  });
});

/** 「登録」→ Editor の確認で「はい」。サーバーが桁減らしの確認を返すので、次のダイアログは開いたままにする。 */
async function registerWithYesKeepingDialog(page: Page): Promise<void> {
  await page.getByRole('button', { name: '登録', exact: true }).click();
  const dialog = dialogOf(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toContainText('小数桁を減らしても');
}
