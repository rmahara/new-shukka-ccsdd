import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { shukkaMessages } from '../src/domain/shukka/messages';
import {
  BASE_URL,
  cleanUp,
  confirmDialog,
  createMasters,
  deleteSelectedWithYes,
  errorNotice,
  fillBatch,
  fillPlan,
  fillTicket,
  listRows,
  notice,
  registerPlan,
  registerWithYes,
  type Dataset,
} from './shukka-helpers';

// 2 つのブラウザからの同時登録の確認(shukka-flow 7.3 / 7.9)。
// 両方の確認ダイアログを開いた状態にそろえてから「はい」を同時に押し、結果は一覧の最終状態で確かめる。
// 全スペックが 1 つの DB を共有するため、使うデータは契約 CONC1/CONC2・配合 CONCMIX1・ビン 1〜2 に限り、
// 最後(失敗しても)に画面から削除して空に戻す(startup.spec.ts が「業務テーブルは空」を確認する)。

const DATE_DIFFERENT = '2026-03-10';
const DATE_SAME = '2026-03-11';
const DATE_TICKETS = '2026-03-12';
const DATE_BATCHES = '2026-03-13';
const DATA: Dataset = {
  dates: [DATE_DIFFERENT, DATE_SAME, DATE_TICKETS, DATE_BATCHES],
  contracts: [
    { code: 'CONC1', site: '同時現場1' },
    { code: 'CONC2', site: '同時現場2' },
  ],
  mixes: [{ no: 'CONCMIX1', callName: '同時配合1' }],
  cement: { binNo: '1', kindLabel: 'セメント', name: '同時セメント', symbol: 'CC' },
  fine: { binNo: '2', kindLabel: '細骨材', name: '同時細骨材', symbol: 'CS' },
};
const [CONTRACT_1, CONTRACT_2] = DATA.contracts as [
  (typeof DATA.contracts)[number],
  (typeof DATA.contracts)[number],
];
const [MIX] = DATA.mixes as [(typeof DATA.mixes)[number]];

interface Pair {
  readonly pages: readonly [Page, Page];
  readonly close: () => Promise<void>;
}

async function openPair(browser: Browser, path: string): Promise<Pair> {
  const contexts: BrowserContext[] = [
    await browser.newContext({ baseURL: BASE_URL }),
    await browser.newContext({ baseURL: BASE_URL }),
  ];
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  await Promise.all(pages.map((page) => page.goto(path)));
  return {
    pages: [pages[0] as Page, pages[1] as Page],
    close: async () => {
      await Promise.all(contexts.map((context) => context.close()));
    },
  };
}

/** 両方の「登録」を同時に押して確認ダイアログを開き、続けて両方の「はい」を同時に押す。 */
async function submitTogether(pages: readonly Page[]): Promise<void> {
  await Promise.all(
    pages.map((page) => page.getByRole('button', { name: '登録', exact: true }).click()),
  );
  for (const page of pages) await expect(confirmDialog(page)).toBeVisible();
  await Promise.all(
    pages.map((page) => confirmDialog(page).getByRole('button', { name: 'はい' }).click()),
  );
}

/** 成功の通知か、エラーのどちらかが出るのを待ち、成功なら通知の文言を返す(エラーなら null)。 */
async function waitForOutcome(page: Page): Promise<string | null> {
  const success = notice(page).filter({ hasText: '登録しました' });
  await expect(success.or(errorNotice(page))).toBeVisible();
  return (await success.count()) > 0 ? await success.innerText() : null;
}

/** 一覧を読み直し、各行の指定した列(0 始まり)の文字列を並べ替えて返す。 */
async function columnOf(page: Page, index: number): Promise<string[]> {
  await page.reload();
  const cells = await listRows(page)
    .locator(`td:nth-child(${index + 1})`)
    .allInnerTexts();
  return [...cells].sort();
}

test.describe.serial('出荷: 同時登録', () => {
  test.afterAll(async ({ browser }) => {
    await cleanUp(browser, DATA);
  });

  test('マスタを画面から用意する', async ({ page }) => {
    await createMasters(page, DATA);
  });

  test('異なる契約の予定を同時に登録すると、出荷No-枝番は重複も欠番もなく振られる', async ({
    browser,
  }) => {
    const pair = await openPair(browser, `/shukka/plans?date=${DATE_DIFFERENT}`);
    try {
      const [first, second] = pair.pages;
      await fillPlan(first, CONTRACT_1, MIX, '2');
      await fillPlan(second, CONTRACT_2, MIX, '3');
      await submitTogether(pair.pages);

      const outcomes = await Promise.all(pair.pages.map((page) => waitForOutcome(page)));
      expect(outcomes.every((outcome) => outcome !== null)).toBe(true);
      const numbers = outcomes.map((outcome) => /出荷No-枝番: (\S+)/.exec(outcome ?? '')?.[1]);
      expect([...numbers].sort()).toEqual(['001-01', '002-01']);

      for (const page of pair.pages) {
        expect(await columnOf(page, 1)).toEqual(['001-01', '002-01']);
      }
    } finally {
      await pair.close();
    }
  });

  test('同じ内容の予定を同時に登録すると、1 件だけが成功し、もう一方は重複のエラーになる', async ({
    browser,
  }) => {
    const pair = await openPair(browser, `/shukka/plans?date=${DATE_SAME}`);
    try {
      for (const page of pair.pages) await fillPlan(page, CONTRACT_1, MIX, '2');
      await submitTogether(pair.pages);

      const outcomes = await Promise.all(pair.pages.map((page) => waitForOutcome(page)));
      expect(outcomes.filter((outcome) => outcome !== null)).toEqual([
        '登録しました。出荷No-枝番: 001-01',
      ]);
      const loser = pair.pages[outcomes.indexOf(null)] as Page;
      await expect(errorNotice(loser)).toHaveText(
        shukkaMessages.planDuplicate(DATE_SAME, { shipNo: 1, branchNo: 1 }),
      );

      for (const page of pair.pages) {
        expect(await columnOf(page, 1)).toEqual(['001-01']);
      }
    } finally {
      await pair.close();
    }
  });

  test('同じ予定の伝票を同時に登録すると、伝票No・当日伝票累計台数は重複しない', async ({
    browser,
    page,
  }) => {
    await page.goto(`/shukka/plans?date=${DATE_TICKETS}`);
    await registerPlan(page, CONTRACT_1, MIX, '5');
    await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01');

    const pair = await openPair(browser, `/shukka/tickets?date=${DATE_TICKETS}`);
    try {
      const planLabel = `001-01 ${CONTRACT_1.site} ${MIX.callName}`;
      const [first, second] = pair.pages;
      await fillTicket(first, planLabel, '1111', '09:00');
      await fillTicket(second, planLabel, '2222', '09:10');
      // 両方とも「次の伝票No(目安)」は 1(同じ番号を見ている状態で競合させる)
      for (const p of pair.pages) {
        await expect(p.getByLabel('次の伝票No(目安)')).toHaveValue('1');
      }
      await submitTogether(pair.pages);

      const outcomes = await Promise.all(pair.pages.map((p) => waitForOutcome(p)));
      expect(outcomes.every((outcome) => outcome !== null)).toBe(true);
      const ticketNos = outcomes.map((outcome) => /伝票No: (\d+)/.exec(outcome ?? '')?.[1]);
      expect([...ticketNos].sort()).toEqual(['1', '2']);

      for (const p of pair.pages) {
        expect(await columnOf(p, 1)).toEqual(['1', '2']); // 伝票No
        expect(await columnOf(p, 7)).toEqual(['1', '2']); // 当日伝票累計台数
      }
    } finally {
      await pair.close();
    }
  });

  test('同じ伝票のバッチを同時に登録すると、1 件だけが成功し、もう一方はバッチ数の重複のエラーになる', async ({
    browser,
    page,
  }) => {
    await prepareTickets(page, 2);

    const pair = await openPair(browser, `/shukka/batches?date=${DATE_BATCHES}`);
    try {
      for (const p of pair.pages) {
        await p.getByRole('button', { name: '新規', exact: true }).click();
        await p.getByLabel('伝票', { exact: true }).selectOption({ index: 1 });
        // 両方とも初期値は バッチ数 1・当日累計バッチ数 1(同じ番号を見ている状態で競合させる)
        await expect(p.getByLabel('バッチ数', { exact: true })).toHaveValue('1');
        await expect(p.getByLabel('当日累計バッチ数', { exact: true })).toHaveValue('1');
        await fillBatch(p, DATA, '09:30');
      }
      await submitTogether(pair.pages);

      const outcomes = await Promise.all(pair.pages.map((p) => waitForOutcome(p)));
      expect(outcomes.filter((outcome) => outcome !== null)).toHaveLength(1);
      const loser = pair.pages[outcomes.indexOf(null)] as Page;
      await expect(errorNotice(loser)).toHaveText(shukkaMessages.batchNoDuplicate(1, 2));

      for (const p of pair.pages) {
        await p.reload();
        await expect(listRows(p)).toHaveCount(1);
      }
    } finally {
      await pair.close();
      await clearBatches(browser, DATE_BATCHES);
    }
  });

  test('別の伝票のバッチを同じ当日累計バッチ数で同時に登録すると、1 件だけが成功し、もう一方は重複のエラーになる', async ({
    browser,
  }) => {
    const pair = await openPair(browser, `/shukka/batches?date=${DATE_BATCHES}`);
    try {
      const [first, second] = pair.pages;
      for (const [p, ticketIndex] of [
        [first, 1],
        [second, 2],
      ] as const) {
        await p.getByRole('button', { name: '新規', exact: true }).click();
        await p.getByLabel('伝票', { exact: true }).selectOption({ index: ticketIndex });
        // 両方とも初期値は バッチ数 1・当日累計バッチ数 1
        await expect(p.getByLabel('バッチ数', { exact: true })).toHaveValue('1');
        await expect(p.getByLabel('当日累計バッチ数', { exact: true })).toHaveValue('1');
        await fillBatch(p, DATA, '09:40');
      }
      await submitTogether(pair.pages);

      const outcomes = await Promise.all(pair.pages.map((p) => waitForOutcome(p)));
      expect(outcomes.filter((outcome) => outcome !== null)).toHaveLength(1);
      const winnerIndex = outcomes.indexOf(null) === 0 ? 1 : 0;
      const loser = pair.pages[1 - winnerIndex] as Page;
      await expect(errorNotice(loser)).toHaveText(
        shukkaMessages.dailyBatchSeqDuplicate(1, {
          shipDate: DATE_BATCHES,
          shipNo: 1,
          branchNo: 1,
          ticketSeq: winnerIndex + 1,
          batchNo: 1,
        }),
      );

      for (const p of pair.pages) {
        await p.reload();
        await expect(listRows(p)).toHaveCount(1);
      }
    } finally {
      await pair.close();
    }
  });
});

/** バッチ用の予定 1 件と、その伝票 count 件を用意する(画面から)。 */
async function prepareTickets(page: Page, count: number): Promise<void> {
  await page.goto(`/shukka/plans?date=${DATE_BATCHES}`);
  await registerPlan(page, CONTRACT_1, MIX, '5');
  await expect(notice(page)).toHaveText('登録しました。出荷No-枝番: 001-01');
  const planLabel = `001-01 ${CONTRACT_1.site} ${MIX.callName}`;
  for (let seq = 1; seq <= count; seq += 1) {
    await page.goto(`/shukka/tickets?date=${DATE_BATCHES}`);
    await fillTicket(page, planLabel, `${seq}${seq}${seq}${seq}`, `09:0${seq}`);
    await registerWithYes(page);
    await expect(notice(page)).toContainText(`伝票No: ${seq}`);
  }
}

/** 途中で失敗してもバッチを残さない(伝票の削除が拒否されないように、テストの終わりに消す)。 */
async function clearBatches(browser: Browser, date: string): Promise<void> {
  const page = await browser.newPage({ baseURL: BASE_URL });
  try {
    await page.goto(`/shukka/batches?date=${date}`);
    const rows = listRows(page);
    for (let remaining = await rows.count(); remaining > 0; remaining = await rows.count()) {
      await rows.first().click();
      await deleteSelectedWithYes(page);
      await expect(rows).toHaveCount(remaining - 1);
    }
  } finally {
    await page.close();
  }
}
