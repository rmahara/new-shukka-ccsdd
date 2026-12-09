import { expect, test } from '@playwright/test';

test('トップページが表示される', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: '生コン出荷管理' })).toBeVisible();
  for (const name of ['マスタ', '出荷', '帳票']) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  }
});
