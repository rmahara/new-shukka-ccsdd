import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BatchFormContext, BatchRow } from '@/domain/shukka/batch';
import type { BatchDetailBin, BatchDetailStored } from '@/domain/shukka/batch-details';
import { batchKeyToString } from '@/domain/shukka/keys';
import { openDatabase, registerDb, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import {
  seedBatchRow,
  seedBin,
  seedContract,
  seedMix,
  seedPlan,
  seedTicket,
} from '../../../../tests/shukka-fixtures';
import BatchesPage, { dynamic } from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/shukka/batches',
}));

const MIGRATIONS_DIR = 'migrations';
const TODAY = '2026-12-16';
const LATEST = '2026-12-10';
const OLDER = '2026-12-01';

interface ScreenProps {
  readonly rows: readonly BatchRow[];
  readonly context: BatchFormContext;
  readonly detailsByBatch: Record<string, readonly BatchDetailStored[]>;
  readonly binsByBatch: Record<string, readonly BatchDetailBin[]>;
}

/** page の返す要素から、クライアントへ渡す props を取り出す。 */
function findScreenProps(node: ReactNode): ScreenProps | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) {
      continue;
    }
    const element = child as ReactElement<Record<string, unknown>>;
    if ('context' in element.props) {
      return element.props as unknown as ScreenProps;
    }
    const nested = findScreenProps(element.props.children as ReactNode);
    if (nested !== undefined) {
      return nested;
    }
  }
  return undefined;
}

const search = (date?: string) => Promise.resolve(date === undefined ? {} : { date });
const propsOf = async (date?: string) =>
  findScreenProps(await BatchesPage({ searchParams: search(date) }));

describe('app/shukka/batches/page', () => {
  let db: Db;

  beforeEach(() => {
    push.mockClear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0));
    db = openDatabase(':memory:');
    applyMigrations(db, MIGRATIONS_DIR);
    registerDb(db);
    seedContract(db, { contractCode: 'K001', siteName: '北工場' });
    seedBin(db, { binNo: 1 });
    seedBin(db, { binNo: 2 });
  });

  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  const ticket = (shipDate: string, shipNo = 1, ticketSeq = 1, branchNo = 1) => {
    const mixNo = `H${String(shipNo)}-${String(branchNo)}`;
    if (ticketSeq === 1) {
      seedMix(db, { mixNo, nominalName: '24-18-20N' });
      seedPlan(db, { shipDate, shipNo, branchNo, contractCode: 'K001', mixNo });
    }
    return seedTicket(db, {
      shipDate,
      shipNo,
      branchNo,
      ticketSeq,
      contractCode: 'K001',
      mixNo,
      dailyTicketSeq: ticketSeq,
    });
  };
  const batch = (
    key: ReturnType<typeof ticket>,
    batchNo: number,
    extra: {
      dailyBatchSeq?: number;
      weighTime?: string | null;
      binNos?: readonly number[];
    } = {},
  ) => {
    for (const binNo of extra.binNos ?? [1]) {
      seedBatchRow(db, {
        ...key,
        batchNo,
        binNo,
        dailyBatchSeq: extra.dailyBatchSeq ?? batchNo,
        weighTime: extra.weighTime === undefined ? '09:00' : extra.weighTime,
      });
    }
  };

  it('ビルド時に静的化されない(動的描画)', () => {
    expect(dynamic).toBe('force-dynamic');
  });

  it('伝票のある最新の日が初期の日になり、その日のバッチだけを出す', async () => {
    batch(ticket(OLDER, 1), 1);
    batch(ticket(LATEST, 2), 1);

    render(await BatchesPage({ searchParams: search() }));
    const props = await propsOf();

    expect(screen.getByRole('heading', { level: 1, name: '動荷重' })).toBeInTheDocument();
    expect(props?.context.date).toBe(LATEST);
    expect(props?.rows.map((r) => r.shipNo)).toEqual([2]);
  });

  it('伝票が無ければ今日を初期の日にして、空の一覧を出す', async () => {
    const props = await propsOf();

    expect(props?.context.date).toBe(TODAY);
    expect(props?.rows).toEqual([]);
  });

  it('?date= が正しければその日を出し、不正なら既定の日に落ちる', async () => {
    batch(ticket(OLDER, 3), 1);
    batch(ticket(LATEST, 2), 1);

    expect((await propsOf(OLDER))?.context.date).toBe(OLDER);
    expect((await propsOf('2026-13-40'))?.context.date).toBe(LATEST);
  });

  it('?date= が配列で渡されたときは先頭を使う', async () => {
    batch(ticket(OLDER, 3), 1);

    const props = findScreenProps(
      await BatchesPage({ searchParams: Promise.resolve({ date: [OLDER, TODAY] }) }),
    );

    expect(props?.context.date).toBe(OLDER);
  });

  it('一覧は 計量時刻 → 当日累計バッチ数 → 出荷No → 枝番 → 伝票No → バッチ数 の順で、バッチごとに 1 行', async () => {
    const t11 = ticket(LATEST, 1, 1);
    const t12 = ticket(LATEST, 1, 2);
    const t21 = ticket(LATEST, 2, 1);
    batch(t21, 1, { dailyBatchSeq: 5, weighTime: '09:00', binNos: [1, 2] });
    batch(t12, 1, { dailyBatchSeq: 4, weighTime: '09:00' });
    batch(t11, 2, { dailyBatchSeq: 3, weighTime: '09:00' });
    batch(t11, 1, { dailyBatchSeq: 3, weighTime: '09:00' });
    batch(t11, 3, { dailyBatchSeq: 9, weighTime: '08:30', binNos: [1, 2] });

    const props = await propsOf();

    expect(
      props?.rows.map((r) => [r.weighTime, r.dailyBatchSeq, r.shipNo, r.ticketSeq, r.batchNo]),
    ).toEqual([
      ['08:30', 9, 1, 1, 3],
      ['09:00', 3, 1, 1, 1],
      ['09:00', 3, 1, 1, 2],
      ['09:00', 4, 1, 2, 1],
      ['09:00', 5, 2, 1, 1],
    ]);
  });

  it('文脈は単純な JSON で、伝票の選択肢・次のバッチ数・次の当日累計バッチ数が正しい', async () => {
    const t1 = ticket(LATEST, 1, 1);
    ticket(LATEST, 1, 2);
    batch(t1, 1, { dailyBatchSeq: 1 });
    batch(t1, 2, { dailyBatchSeq: 2 });

    const props = await propsOf();

    expect(props?.context.date).toBe(LATEST);
    expect(props?.context.nextDailyBatchSeq).toBe(3);
    expect(props?.context.tickets).toEqual([
      {
        ticketKey: `${LATEST}|1|1|1`,
        planNo: '001-01',
        ticketSeq: 1,
        contractCode: 'K001',
        mixNo: 'H1-1',
        vehicleNo: '1234',
        siteName: '北工場',
        callName: '24-18-20N',
        nextBatchNo: 3,
      },
      {
        ticketKey: `${LATEST}|1|1|2`,
        planNo: '001-01',
        ticketSeq: 2,
        contractCode: 'K001',
        mixNo: 'H1-1',
        vehicleNo: '1234',
        siteName: '北工場',
        callName: '24-18-20N',
        nextBatchNo: 1,
      },
    ]);
  });

  it('画面へ渡す props は JSON で往復でき、明細と表示ビンのキーが正しい', async () => {
    seedBin(db, { binNo: 3, isActive: false });
    const t1 = ticket(LATEST, 1, 1);
    batch(t1, 1, { binNos: [1, 3] });
    batch(t1, 2, { binNos: [1] });
    const key1 = batchKeyToString({ ...t1, batchNo: 1 });
    const key2 = batchKeyToString({ ...t1, batchNo: 2 });

    const props = await propsOf();

    const data = {
      rows: props?.rows,
      context: props?.context,
      detailsByBatch: props?.detailsByBatch,
      binsByBatch: props?.binsByBatch,
    };
    expect(JSON.parse(JSON.stringify(data))).toEqual(data);
    expect(Object.keys(props?.detailsByBatch ?? {}).sort()).toEqual([key1, key2].sort());
    expect(props?.detailsByBatch[key1]?.map((d) => d.binNo)).toEqual([1, 3]);
    expect(props?.binsByBatch.new?.map((b) => b.binNo)).toEqual([1, 2]);
    expect(props?.binsByBatch[key1]?.map((b) => b.binNo)).toEqual([1, 2, 3]);
    expect(props?.binsByBatch[key2]?.map((b) => b.binNo)).toEqual([1, 2]);
  });

  it('伝票が無い日は案内を出す', async () => {
    batch(ticket(LATEST, 1), 1);

    render(await BatchesPage({ searchParams: search(OLDER) }));
    const props = await propsOf(OLDER);

    expect(props?.context.tickets).toEqual([]);
    expect(props?.context.nextDailyBatchSeq).toBe(1);
    expect(screen.getByText(/この出荷日の出荷実績がありません/)).toBeInTheDocument();
  });

  it('「閉じる」でメニュー(/)へ戻る', async () => {
    render(await BatchesPage({ searchParams: search() }));

    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(push).toHaveBeenCalledWith('/');
  });
});
