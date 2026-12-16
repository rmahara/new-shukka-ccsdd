import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TicketFormContext, TicketRow } from '@/domain/shukka/ticket';
import { openDatabase, registerDb, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { seedContract, seedMix, seedPlan, seedTicket } from '../../../../tests/shukka-fixtures';
import TicketsPage, { dynamic } from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/shukka/tickets',
}));

const MIGRATIONS_DIR = 'migrations';
const TODAY = '2026-12-16';
const LATEST = '2026-12-10';
const OLDER = '2026-12-01';

interface ScreenProps {
  readonly rows: readonly TicketRow[];
  readonly context: TicketFormContext;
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

const mixNoOf = (shipNo: number, branchNo: number) => `H${shipNo}-${branchNo}`;
const search = (date?: string) => Promise.resolve(date === undefined ? {} : { date });
const propsOf = async (date?: string) =>
  findScreenProps(await TicketsPage({ searchParams: search(date) }));

describe('app/shukka/tickets/page', () => {
  let db: Db;

  beforeEach(() => {
    push.mockClear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0));
    db = openDatabase(':memory:');
    applyMigrations(db, MIGRATIONS_DIR);
    registerDb(db);
    seedContract(db, { contractCode: 'K001', siteName: '北工場' });
  });

  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  /** 同じ日・契約・配合の予定は重複できないため、予定ごとに配合を分ける。 */
  const plan = (shipDate: string, shipNo = 1, branchNo = 1) => {
    const mixNo = mixNoOf(shipNo, branchNo);
    seedMix(db, { mixNo, nominalName: '24-18-20N' });
    return seedPlan(db, { shipDate, shipNo, branchNo, contractCode: 'K001', mixNo });
  };
  const ticket = (
    shipDate: string,
    shipNo: number,
    ticketSeq: number,
    extra: { departureTime?: string; dailyTicketSeq?: number; branchNo?: number } = {},
  ) => {
    seedTicket(db, {
      shipDate,
      shipNo,
      branchNo: extra.branchNo ?? 1,
      ticketSeq,
      contractCode: 'K001',
      mixNo: mixNoOf(shipNo, extra.branchNo ?? 1),
      ...extra,
    });
  };

  it('ビルド時に静的化されない(動的描画)', () => {
    expect(dynamic).toBe('force-dynamic');
  });

  it('伝票のある最新の日が初期の日になり、その日の伝票だけを出す', async () => {
    plan(OLDER);
    plan(LATEST, 2);
    ticket(OLDER, 1, 1);
    ticket(LATEST, 2, 1);

    render(await TicketsPage({ searchParams: search() }));
    const props = await propsOf();

    expect(screen.getByRole('heading', { level: 1, name: '出荷実績' })).toBeInTheDocument();
    expect(props?.context.date).toBe(LATEST);
    expect(props?.rows.map((r) => r.shipNo)).toEqual([2]);
  });

  it('伝票が無ければ今日を初期の日にして、空の一覧を出す', async () => {
    plan(LATEST);

    const props = await propsOf();

    expect(props?.context.date).toBe(TODAY);
    expect(props?.rows).toEqual([]);
  });

  it('?date= が正しければその日の伝票を出す', async () => {
    plan(OLDER, 3);
    plan(LATEST, 2);
    ticket(OLDER, 3, 1);
    ticket(LATEST, 2, 1);

    const props = await propsOf(OLDER);

    expect(props?.context.date).toBe(OLDER);
    expect(props?.rows.map((r) => r.shipNo)).toEqual([3]);
  });

  it('不正な ?date= は既定の日に落ちる', async () => {
    plan(LATEST, 2);
    ticket(LATEST, 2, 1);

    const props = await propsOf('2026-13-40');

    expect(props?.context.date).toBe(LATEST);
  });

  it('?date= が配列で渡されたときは先頭を使う', async () => {
    plan(OLDER, 3);
    ticket(OLDER, 3, 1);

    const props = findScreenProps(
      await TicketsPage({ searchParams: Promise.resolve({ date: [OLDER, TODAY] }) }),
    );

    expect(props?.context.date).toBe(OLDER);
  });

  it('一覧は 発時刻 → 出荷No → 枝番 → 伝票No の順で、返ってきた順のまま渡す', async () => {
    plan(LATEST, 1);
    plan(LATEST, 2);
    plan(LATEST, 2, 2);
    ticket(LATEST, 2, 1, { departureTime: '09:00', dailyTicketSeq: 4 });
    ticket(LATEST, 1, 2, { departureTime: '09:00', dailyTicketSeq: 3 });
    ticket(LATEST, 1, 1, { departureTime: '09:00', dailyTicketSeq: 2 });
    ticket(LATEST, 2, 1, { departureTime: '09:00', dailyTicketSeq: 5, branchNo: 2 });
    ticket(LATEST, 2, 3, { departureTime: '08:30', dailyTicketSeq: 1 });

    const props = await propsOf();

    expect(props?.rows.map((r) => [r.departureTime, r.shipNo, r.branchNo, r.ticketSeq])).toEqual([
      ['08:30', 2, 1, 3],
      ['09:00', 1, 1, 1],
      ['09:00', 1, 1, 2],
      ['09:00', 2, 1, 1],
      ['09:00', 2, 2, 1],
    ]);
  });

  it('文脈は単純な JSON で、予定の選択肢・伝票No・当日伝票累計台数の目安が正しい', async () => {
    plan(LATEST, 1);
    plan(LATEST, 12, 3);
    ticket(LATEST, 1, 1, { dailyTicketSeq: 1 });
    ticket(LATEST, 1, 2, { dailyTicketSeq: 2 });

    const props = await propsOf();

    expect(props?.context).toEqual({
      date: LATEST,
      nextDailyTicketSeq: 3,
      plans: [
        {
          planKey: `${LATEST}|1|1`,
          planNo: '001-01',
          contractCode: 'K001',
          mixNo: 'H1-1',
          siteName: '北工場',
          callName: '24-18-20N',
          nextTicketSeq: 3,
        },
        {
          planKey: `${LATEST}|12|3`,
          planNo: '012-03',
          contractCode: 'K001',
          mixNo: 'H12-3',
          siteName: '北工場',
          callName: '24-18-20N',
          nextTicketSeq: 1,
        },
      ],
    });
    expect(JSON.parse(JSON.stringify(props?.context))).toEqual(props?.context);
  });

  it('予定が無い日は選択肢が空で、案内を出す', async () => {
    plan(LATEST);
    ticket(LATEST, 1, 1);

    render(await TicketsPage({ searchParams: search(OLDER) }));
    const props = await propsOf(OLDER);

    expect(props?.context.plans).toEqual([]);
    expect(props?.context.nextDailyTicketSeq).toBe(1);
    expect(
      screen.getByText('先に『出荷予定』の画面で予定を登録してください。'),
    ).toBeInTheDocument();
  });

  it('「閉じる」でメニュー(/)へ戻る', async () => {
    render(await TicketsPage({ searchParams: search() }));

    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(push).toHaveBeenCalledWith('/');
  });
});
