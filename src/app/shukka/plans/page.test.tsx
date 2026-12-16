import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, registerDb, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { seedContract, seedMix, seedPlan } from '../../../../tests/shukka-fixtures';
import PlansPage, { dynamic } from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/shukka/plans',
}));

const MIGRATIONS_DIR = 'migrations';
const TODAY = '2026-12-16';
const LATEST = '2026-12-10';
const OLDER = '2026-12-01';

/** page の返す要素から、クライアントへ渡す props を取り出す。 */
function findScreenProps(node: ReactNode): Record<string, unknown> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) {
      continue;
    }
    const element = child as ReactElement<Record<string, unknown>>;
    if ('contractOptions' in element.props) {
      return element.props;
    }
    const nested = findScreenProps(element.props.children as ReactNode);
    if (nested !== undefined) {
      return nested;
    }
  }
  return undefined;
}

const search = (date?: string) => Promise.resolve(date === undefined ? {} : { date });
const selectedDate = () =>
  (screen.getByRole('combobox', { name: '出荷日' }) as HTMLSelectElement).value;

describe('app/shukka/plans/page', () => {
  let db: Db;

  beforeEach(() => {
    push.mockClear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0, 0));
    db = openDatabase(':memory:');
    applyMigrations(db, MIGRATIONS_DIR);
    registerDb(db);
    seedContract(db, { contractCode: 'K001', siteName: '北工場' });
    seedMix(db, { mixNo: 'H001', nominalName: '24-18-20N' });
  });

  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  const plan = (shipDate: string, shipNo = 1) =>
    seedPlan(db, { shipDate, shipNo, contractCode: 'K001', mixNo: 'H001' });

  it('ビルド時に静的化されない(動的描画)', () => {
    expect(dynamic).toBe('force-dynamic');
  });

  it('今日の予定があれば今日が初期の日になり、その日の予定だけを出す', async () => {
    plan(TODAY);
    plan(LATEST, 2);

    render(await PlansPage({ searchParams: search() }));

    expect(screen.getByRole('heading', { level: 1, name: '出荷予定' })).toBeInTheDocument();
    expect(selectedDate()).toBe(TODAY);
    const props = findScreenProps(await PlansPage({ searchParams: search() }));
    expect((props?.rows as { shipNo: number }[]).map((r) => r.shipNo)).toEqual([1]);
    expect(props?.shipDate).toBe(TODAY);
  });

  it('今日の予定がなければ、予定のある最新の日が初期の日になる(選択肢は新しい日順)', async () => {
    plan(OLDER);
    plan(LATEST, 2);

    render(await PlansPage({ searchParams: search() }));

    expect(selectedDate()).toBe(LATEST);
    const dateSelect = screen.getByRole('combobox', { name: '出荷日' });
    const options = within(dateSelect)
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value);
    expect(options).toEqual([LATEST, OLDER]);
    const props = findScreenProps(await PlansPage({ searchParams: search() }));
    expect((props?.rows as { shipNo: number }[]).map((r) => r.shipNo)).toEqual([2]);
  });

  it('予定が無ければ今日を初期の日にして、空の一覧を出す', async () => {
    const props = findScreenProps(await PlansPage({ searchParams: search() }));

    expect(props?.shipDate).toBe(TODAY);
    expect(props?.rows).toEqual([]);
  });

  it('?date= が正しければその日の予定を出す', async () => {
    plan(TODAY);
    plan(OLDER, 3);

    const props = findScreenProps(await PlansPage({ searchParams: search(OLDER) }));

    expect(props?.shipDate).toBe(OLDER);
    expect((props?.rows as { shipNo: number }[]).map((r) => r.shipNo)).toEqual([3]);
  });

  it('不正な ?date= は既定の日に落ちる', async () => {
    plan(OLDER);

    const props = findScreenProps(await PlansPage({ searchParams: search('2026-13-40') }));

    expect(props?.shipDate).toBe(OLDER);
  });

  it('?date= が配列で渡されたときは先頭を使う', async () => {
    plan(TODAY);
    plan(OLDER, 3);

    const props = findScreenProps(
      await PlansPage({ searchParams: Promise.resolve({ date: [OLDER, TODAY] }) }),
    );

    expect(props?.shipDate).toBe(OLDER);
  });

  it('契約・配合の選択肢をマスタから渡す', async () => {
    const props = findScreenProps(await PlansPage({ searchParams: search() }));

    expect(props?.contractOptions).toEqual([{ code: 'K001', label: '北工場' }]);
    expect(props?.mixOptions).toEqual([{ code: 'H001', label: '24-18-20N' }]);
  });

  it('「閉じる」でメニュー(/)へ戻る', async () => {
    render(await PlansPage({ searchParams: search() }));

    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(push).toHaveBeenCalledWith('/');
  });
});
