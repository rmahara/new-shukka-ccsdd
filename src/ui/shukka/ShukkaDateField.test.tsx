import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShukkaDateField } from './ShukkaDateField';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/shukka/plans',
}));

beforeEach(() => push.mockClear());
afterEach(cleanup);

describe('ShukkaDateField(select: 予定のある出荷日)', () => {
  const options = ['2026-12-16', '2026-12-10', '2026-11-30'];

  it('出荷日のラベルで操作でき、options の順に選択肢を並べ、現在の日を選んでいる', () => {
    render(<ShukkaDateField mode="select" value="2026-12-10" options={options} />);

    const select = screen.getByLabelText('出荷日');
    expect(select.tagName).toBe('SELECT');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(options);
    expect(select).toHaveValue('2026-12-10');
  });

  it('日を選ぶと ?date= を更新する', () => {
    render(<ShukkaDateField mode="select" value="2026-12-16" options={options} />);

    fireEvent.change(screen.getByLabelText('出荷日'), { target: { value: '2026-11-30' } });

    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith('/shukka/plans?date=2026-11-30');
  });

  it('予定のある日がなければ、表示中の日だけを選んでいる', () => {
    render(<ShukkaDateField mode="select" value="2026-12-16" options={[]} />);

    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['2026-12-16']);
    expect(screen.getByLabelText('出荷日')).toHaveValue('2026-12-16');
  });

  it('options を省略しても、表示中の日だけを選んでいる', () => {
    render(<ShukkaDateField mode="select" value="2026-12-16" />);

    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['2026-12-16']);
  });

  it('表示中の日が options に無いとき、新しい日順の位置に足して選んでいる', () => {
    render(<ShukkaDateField mode="select" value="2026-12-12" options={options} />);

    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '2026-12-16',
      '2026-12-12',
      '2026-12-10',
      '2026-11-30',
    ]);
    expect(screen.getByLabelText('出荷日')).toHaveValue('2026-12-12');
  });
});
