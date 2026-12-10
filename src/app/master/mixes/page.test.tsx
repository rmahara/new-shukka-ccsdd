import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MixHeaderRow } from '@/domain/master/mix-header';
import type { MixRowStored } from '@/domain/master/mix-rows';
import { openDatabase, registerDb, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { insertBin } from '@/server/db/bins-repo';
import { saveMix } from '@/server/db/mixes-repo';
import MixesPage, { dynamic } from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const MIGRATIONS_DIR = 'migrations';
const SAND_KIND = 4;
const BIN_NO = 3;

const header: MixHeaderRow = {
  mixNo: 'A04163',
  nominalName: '24-18-20N',
  nominalStrength: 24,
  slumpCm: 18,
  maxAggregateMm: 20,
  cementType: 'N',
  volumeFactor: null,
  fineAggregateRatio: null,
  remarks: null,
};

const row: MixRowStored = { binNo: BIN_NO, inputAmount: null, ratio: null, unitAmount: null };

/** page の返す要素から、クライアントへ渡す props を取り出す。 */
function findScreenProps(node: ReactNode): Record<string, unknown> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) {
      continue;
    }
    const element = child as ReactElement<Record<string, unknown>>;
    if ('details' in element.props) {
      return element.props;
    }
    const nested = findScreenProps(element.props.children as ReactNode);
    if (nested !== undefined) {
      return nested;
    }
  }
  return undefined;
}

describe('app/master/mixes/page', () => {
  let db: Db;

  beforeEach(() => {
    push.mockClear();
    db = openDatabase(':memory:');
    applyMigrations(db, MIGRATIONS_DIR);
    registerDb(db);
    insertBin(db, {
      binNo: BIN_NO,
      materialKind: SAND_KIND,
      materialName: '川砂',
      weighDecimals: 1,
      isActive: true,
      binSymbol: 'S3',
    });
    saveMix(db, header, [row], 'new');
  });

  afterEach(() => {
    db.close();
  });

  it('ビルド時に静的化されない(動的描画)', () => {
    expect(dynamic).toBe('force-dynamic');
  });

  it('見出しと、DB の配合一覧を描画する', async () => {
    render(await MixesPage());

    expect(screen.getByRole('heading', { level: 1, name: '配合マスタ' })).toBeInTheDocument();
    expect(screen.getByText('A04163')).toBeInTheDocument();
    expect(screen.getByText('24-18-20N')).toBeInTheDocument();
  });

  it('ビン一覧がビン表に使われる', async () => {
    render(await MixesPage());

    await userEvent.click(screen.getByText('A04163'));

    expect(screen.getByText(/川砂/)).toBeInTheDocument();
  });

  it('ビン行は Map でなく plain object で渡り、直列化できる', async () => {
    const props = findScreenProps(await MixesPage());

    expect(props).toBeDefined();
    const details = props?.details;
    expect(details).not.toBeInstanceOf(Map);
    expect(Object.getPrototypeOf(details)).toBe(Object.prototype);
    expect(JSON.parse(JSON.stringify(details))).toEqual({ A04163: [row] });
  });

  it('「閉じる」でメニュー(/)へ戻る', async () => {
    render(await MixesPage());

    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(push).toHaveBeenCalledWith('/');
  });
});
