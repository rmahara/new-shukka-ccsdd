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

  it('予定のある日がなければ空の選択になる', () => {
    render(<ShukkaDateField mode="select" value="2026-12-16" options={[]} />);

    expect(screen.getByLabelText('出荷日')).toBeInTheDocument();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });

  it('options を省略しても空の選択になる', () => {
    render(<ShukkaDateField mode="select" value="2026-12-16" />);

    expect(screen.queryAllByRole('option')).toHaveLength(0);
  });
});

describe('ShukkaDateField(input: 日付入力)', () => {
  it('日付入力で、2000-01-01〜2099-12-31 に制限され、現在の日が入る', () => {
    render(<ShukkaDateField mode="input" value="2026-12-16" />);

    const input = screen.getByLabelText('出荷日');
    expect(input).toHaveAttribute('type', 'date');
    expect(input).toHaveAttribute('min', '2000-01-01');
    expect(input).toHaveAttribute('max', '2099-12-31');
    expect(input).toHaveValue('2026-12-16');
  });

  it('正しい日付に変えると ?date= を更新する', () => {
    render(<ShukkaDateField mode="input" value="2026-12-16" />);

    fireEvent.change(screen.getByLabelText('出荷日'), { target: { value: '2026-12-01' } });

    expect(push).toHaveBeenCalledWith('/shukka/plans?date=2026-12-01');
  });

  it.each([['2099-12-31'], ['2000-01-01']])('範囲の端 %s は受け付ける', (date) => {
    render(<ShukkaDateField mode="input" value="2026-12-16" />);

    fireEvent.change(screen.getByLabelText('出荷日'), { target: { value: date } });

    expect(push).toHaveBeenCalledWith(`/shukka/plans?date=${date}`);
  });

  it.each([['2100-01-01'], ['1999-12-31'], ['2026-02-30'], ['']])(
    '範囲外・不正な入力 "%s" では移動しない',
    (bad) => {
      render(<ShukkaDateField mode="input" value="2026-12-16" />);

      fireEvent.change(screen.getByLabelText('出荷日'), { target: { value: bad } });

      expect(push).not.toHaveBeenCalled();
    },
  );

  it('不正な入力のあと、props の日が変わると表示も追従する', () => {
    const { rerender } = render(<ShukkaDateField mode="input" value="2026-12-16" />);
    fireEvent.change(screen.getByLabelText('出荷日'), { target: { value: '2100-01-01' } });

    rerender(<ShukkaDateField mode="input" value="2026-12-20" />);

    expect(screen.getByLabelText('出荷日')).toHaveValue('2026-12-20');
  });
});
