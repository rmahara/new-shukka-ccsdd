import { expect, test, type Locator, type Page } from '@playwright/test';
import { shukkaMessages } from '../src/domain/shukka/messages';
import {
  cleanUp,
  confirmDialog,
  createMasters,
  errorNotice,
  fillBatch,
  fillTicket,
  listRows,
  notice,
  registerPlan,
  registerWithYes,
  type Dataset,
} from './shukka-helpers';

// 削除の拒否・確認ダイアログの既定・更新で変えられる項目・当日累計バッチ数の重複の確認(shukka-flow 7.2)。
// 全スペックが 1 つの DB を共有するため、使うデータは契約 GRDC1・配合 GRDMIX1・ビン 1〜2 に限り、
// 最後(失敗しても)に画面から削除して空に戻す(startup.spec.ts が「業務テーブルは空」を確認する)。

const SHIP_DATE = '2026-02-10';
const DATA: Dataset = {
  dates: [SHIP_DATE],
  contracts: [{ code: 'GRDC1', site: 'ガード現場1' }],
  mixes: [{ no: 'GRDMIX1', callName: 'ガード配合1' }],
  cement: { binNo: '1', kindLabel: 'セメント', name: 'ガードセメント', symbol: 'GC' },
  fine: { binNo: '2', kindLabel: '細骨材', name: 'ガード細骨材', symbol: 'GS' },
};
const [CONTRACT] = DATA.contracts;
const [MIX] = DATA.mixes;
const PLAN_LABEL = `001-01 ${CONTRACT?.site} ${MIX?.callName}`;

const labelled = (page: Page, label: string): Locator => page.getByLabel(label, { exact: true });

/**
 * 選択中の行を削除しようとして、確認ダイアログの既定が「いいえ」であること・「いいえ」で取りやめられることを確かめ、
 * 改めて「はい」と答える。
 */
async function deleteWithYesAfterNo(page: Page, row: Locator): Promise<void> {
  await row.click();
  await page.getByRole('button', { name: '削除', exact: true }).click();
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'いいえ' })).toBeFocused();
  await dialog.getByRole('button', { name: 'いいえ' }).click();
  await expect(dialog).toBeHidden();
  await expect(errorNotice(page)).toHaveCount(0);

  await page.getByRole('button', { name: '削除', exact: true }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toBeHidden();
}

test.describe.serial('出荷: 削除の拒否と更新の制限', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser, DATA);
  });

  test('マスタ・予定・伝票・バッチ 1 件を用意する', async ({ page }) => {
    await createMasters(page, DATA);

    await page.goto(`/shukka/plans?date=${SHIP_DATE}`);
    await registerPlan(page, CONTRACT!, MIX!, '4.5');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01');

    await page.goto(`/shukka/tickets?date=${SHIP_DATE}`);
    await fillTicket(page, PLAN_LABEL, '1234', '09:00');
    await registerWithYes(page);
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01 / 伝票No: 1');

    await page.goto(`/shukka/batches?date=${SHIP_DATE}`);
    await labelled(page, '伝票').selectOption({ index: 1 });
    await fillBatch(page, DATA, '09:30');
    await registerWithYes(page);
    await expect(notice(page)).toContainText('バッチ数: 1');
  });

  test('伝票のある予定の削除は、件数つきで拒否され、確認の既定は「いいえ」', async ({ page }) => {
    await page.goto(`/shukka/plans?date=${SHIP_DATE}`);
    await listRows(page).first().click();
    await page.getByRole('button', { name: '削除', exact: true }).click();
    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'いいえ' })).toBeFocused();
    await dialog.getByRole('button', { name: 'いいえ' }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole('button', { name: '削除', exact: true }).click();
    await dialog.getByRole('button', { name: 'はい' }).click();
    await expect(dialog).toBeHidden();
    await expect(errorNotice(page)).toHaveText(shukkaMessages.planDeleteBlocked(1));
    await expect(listRows(page)).toHaveCount(1);
  });

  test('バッチのある伝票の削除は、件数つきで拒否される', async ({ page }) => {
    await page.goto(`/shukka/tickets?date=${SHIP_DATE}`);
    await listRows(page).first().click();
    await page.getByRole('button', { name: '削除', exact: true }).click();
    const dialog = confirmDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'いいえ' })).toBeFocused();
    await dialog.getByRole('button', { name: 'はい' }).click();
    await expect(dialog).toBeHidden();
    await expect(errorNotice(page)).toHaveText(shukkaMessages.ticketDeleteBlocked(1));
    await expect(listRows(page)).toHaveCount(1);
  });

  test('更新の状態で変えられるのは、予定は数量・開始時刻・備考だけ', async ({ page }) => {
    await page.goto(`/shukka/plans?date=${SHIP_DATE}`);
    await listRows(page).first().click();
    // 「出荷日」は上の日付選択も同じラベルなので、入力欄は id で指す
    await expect(page.locator('#plan-shipDate')).not.toBeEditable();
    for (const label of ['契約', '配合']) {
      await expect(labelled(page, label)).not.toBeEditable();
    }
    for (const label of ['予定数量', '開始時刻', '備考']) {
      await expect(labelled(page, label)).toBeEditable();
    }
  });

  test('更新の状態で変えられるのは、伝票は車番・製造量・発時刻だけ', async ({ page }) => {
    await page.goto(`/shukka/tickets?date=${SHIP_DATE}`);
    await listRows(page).first().click();
    for (const label of ['予定', '契約', '配合']) {
      await expect(labelled(page, label)).not.toBeEditable();
    }
    for (const label of ['車番', '製造量', '発時刻']) {
      await expect(labelled(page, label)).toBeEditable();
    }
  });

  test('更新の状態で変えられるのは、バッチは当日累計バッチ数・計量時刻・練量・明細だけ', async ({
    page,
  }) => {
    await page.goto(`/shukka/batches?date=${SHIP_DATE}`);
    await listRows(page).first().click();
    for (const label of ['伝票', 'バッチ数']) {
      await expect(labelled(page, label)).not.toBeEditable();
    }
    for (const label of ['当日累計バッチ数', '計量時刻', '練量']) {
      await expect(labelled(page, label)).toBeEditable();
    }
  });

  test('同じ日の当日累計バッチ数の重複は、新規でも更新でも拒否される', async ({ page }) => {
    await page.goto(`/shukka/batches?date=${SHIP_DATE}`);
    const usedBy = { shipDate: SHIP_DATE, shipNo: 1, branchNo: 1, ticketSeq: 1, batchNo: 1 };

    // 2 件目(バッチ数 2・当日累計バッチ数 2)は登録できる
    await page.getByRole('button', { name: '新規', exact: true }).click();
    await labelled(page, '伝票').selectOption({ index: 1 });
    await expect(labelled(page, 'バッチ数')).toHaveValue('2');
    await expect(labelled(page, '当日累計バッチ数')).toHaveValue('2');
    await fillBatch(page, DATA, '09:40');
    await registerWithYes(page);
    await expect(listRows(page)).toHaveCount(2);

    // 新規: 当日累計バッチ数 1 は 1 件目が使っている
    await page.getByRole('button', { name: '新規', exact: true }).click();
    await labelled(page, '伝票').selectOption({ index: 1 });
    await fillBatch(page, DATA, '09:50', '1');
    await registerWithYes(page);
    await expect(errorNotice(page)).toContainText(shukkaMessages.dailyBatchSeqDuplicate(1, usedBy));
    await expect(listRows(page)).toHaveCount(2);

    // 更新: 2 件目の当日累計バッチ数を 1 に変える
    await listRows(page).filter({ hasText: '09:40' }).click();
    await labelled(page, '当日累計バッチ数').fill('1');
    await registerWithYes(page);
    await expect(errorNotice(page)).toContainText(shukkaMessages.dailyBatchSeqDuplicate(1, usedBy));
    await listRows(page).filter({ hasText: '09:40' }).click();
    await expect(labelled(page, '当日累計バッチ数')).toHaveValue('2');
  });

  test('バッチ → 伝票 → 予定の順なら削除でき、削除の確認の既定は「いいえ」', async ({ page }) => {
    for (const path of ['batches', 'tickets', 'plans']) {
      await page.goto(`/shukka/${path}?date=${SHIP_DATE}`);
      for (let remaining = await listRows(page).count(); remaining > 0; remaining -= 1) {
        await deleteWithYesAfterNo(page, listRows(page).first());
        await expect(listRows(page)).toHaveCount(remaining - 1);
      }
    }
  });
});
