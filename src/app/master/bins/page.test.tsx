import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, registerDb, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { insertBin } from '@/server/db/bins-repo';
import BinsPage, { dynamic } from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const MIGRATIONS_DIR = 'migrations';
const SAND_KIND = 4;

describe('app/master/bins/page', () => {
  let db: Db;

  beforeEach(() => {
    push.mockClear();
    db = openDatabase(':memory:');
    applyMigrations(db, MIGRATIONS_DIR);
    registerDb(db);
    insertBin(db, {
      binNo: 3,
      materialKind: SAND_KIND,
      materialName: '川砂',
      weighDecimals: 1,
      isActive: true,
      binSymbol: 'S3',
    });
  });

  afterEach(() => {
    db.close();
  });

  it('ビルド時に静的化されない(動的描画)', () => {
    expect(dynamic).toBe('force-dynamic');
  });

  it('見出しと、DB のビン一覧を描画する', async () => {
    render(await BinsPage());

    expect(screen.getByRole('heading', { level: 1, name: 'ビンマスタ' })).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('川砂')).toBeInTheDocument();
    expect(screen.getByText('S3')).toBeInTheDocument();
  });

  it('「閉じる」でメニュー(/)へ戻る', async () => {
    render(await BinsPage());

    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(push).toHaveBeenCalledWith('/');
  });
});
