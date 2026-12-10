import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, registerDb, type Db } from '@/server/db/connection';
import { applyMigrations } from '@/server/db/migrate';
import { insertContract } from '@/server/db/contracts-repo';
import ContractsPage, { dynamic } from './page';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const MIGRATIONS_DIR = 'migrations';

describe('app/master/contracts/page', () => {
  let db: Db;

  beforeEach(() => {
    push.mockClear();
    db = openDatabase(':memory:');
    applyMigrations(db, MIGRATIONS_DIR);
    registerDb(db);
    insertContract(db, {
      contractCode: 'K-001',
      contractorName: '山田建設',
      siteName: '北工場',
      siteAddress: null,
      phone: null,
      remarks: null,
    });
  });

  afterEach(() => {
    db.close();
  });

  it('ビルド時に静的化されない(動的描画)', () => {
    expect(dynamic).toBe('force-dynamic');
  });

  it('見出しと、DB の契約一覧を描画する', async () => {
    render(await ContractsPage());

    expect(screen.getByRole('heading', { level: 1, name: '契約マスタ' })).toBeInTheDocument();
    expect(screen.getByText('K-001')).toBeInTheDocument();
    expect(screen.getByText('山田建設')).toBeInTheDocument();
    expect(screen.getByText('北工場')).toBeInTheDocument();
  });

  it('「閉じる」でメニュー(/)へ戻る', async () => {
    render(await ContractsPage());

    await userEvent.click(screen.getByRole('button', { name: '閉じる' }));

    expect(push).toHaveBeenCalledWith('/');
  });
});
