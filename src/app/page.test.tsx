import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import TopPage from './page';

const MASTER_LINKS = [
  { name: '契約マスタ', href: '/master/contracts' },
  { name: 'ビンマスタ', href: '/master/bins' },
  { name: '配合マスタ', href: '/master/mixes' },
] as const;

const SHUKKA_LINKS = [
  { name: '出荷予定', href: '/shukka/plans' },
  { name: '出荷実績', href: '/shukka/tickets' },
  { name: '動荷重', href: '/shukka/batches' },
] as const;

// 名称は単位量計算の画面の h1 と同じ
const REPORT_LINKS = [{ name: '単位量計算', href: '/report/tanniryo' }] as const;

describe('app/page.tsx (メニュー)', () => {
  it('h1 の下に「マスタ」「出荷」「帳票」の h2 が並ぶ', () => {
    render(<TopPage />);

    expect(screen.getByRole('heading', { level: 1, name: '生コン出荷管理' })).toBeTruthy();
    const names = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    expect(names).toEqual(['マスタ', '出荷', '帳票']);
  });

  it('マスタの枠に 3 画面へのリンクがリスト構造で並び、名前と href が一致する', () => {
    render(<TopPage />);

    const group = screen.getByRole('region', { name: 'マスタ' });
    const items = within(group).getAllByRole('listitem');
    expect(items).toHaveLength(MASTER_LINKS.length);
    const links = within(group).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      MASTER_LINKS.map(({ name, href }) => [name, href]),
    );
    for (const { name, href } of MASTER_LINKS) {
      expect(within(group).getByRole('link', { name }).getAttribute('href')).toBe(href);
    }
    expect(within(group).queryByText('(準備中)')).toBeNull();
  });

  it('出荷の枠に 3 画面へのリンクが並び、名前と href が一致する', () => {
    render(<TopPage />);

    const group = screen.getByRole('region', { name: '出荷' });
    const links = within(group).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      SHUKKA_LINKS.map(({ name, href }) => [name, href]),
    );
    expect(within(group).queryByText('(準備中)')).toBeNull();
  });

  it('帳票の枠に単位量計算の画面へのリンクがあり、「(準備中)」は出ない', () => {
    render(<TopPage />);

    const group = screen.getByRole('region', { name: '帳票' });
    const links = within(group).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      REPORT_LINKS.map(({ name, href }) => [name, href]),
    );
    expect(within(group).queryByText('(準備中)')).toBeNull();
  });

  it('どの枠にも「(準備中)」は残らない', () => {
    render(<TopPage />);

    expect(screen.queryByText('(準備中)')).toBeNull();
  });
});
