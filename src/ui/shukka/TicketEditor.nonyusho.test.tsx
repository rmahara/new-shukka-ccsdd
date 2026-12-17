import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { reportMessages } from '@/domain/report/messages';
import type { TicketFormContext, TicketRow } from '@/domain/shukka/ticket';
import { TicketEditor } from './TicketEditor';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  usePathname: () => '/shukka/tickets',
}));

beforeEach(() => push.mockClear());

const ROW: TicketRow = {
  shipDate: '2026-12-16',
  shipNo: 1,
  branchNo: 1,
  ticketSeq: 1,
  contractCode: 'C001',
  mixNo: 'M01',
  vehicleNo: '1234',
  producedQuantity: '4.5',
  departureTime: '08:30',
  dailyTicketSeq: 1,
  siteName: '東京現場',
  callName: '24-18-20',
};

const CONTEXT: TicketFormContext = { date: '2026-12-16', nextDailyTicketSeq: 7, plans: [] };

function setup() {
  const user = userEvent.setup();
  render(
    <TicketEditor
      rows={[ROW]}
      context={CONTEXT}
      register={vi.fn()}
      remove={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  return user;
}

describe('TicketEditor の納入書ボタン', () => {
  test('「納入書」ボタンが表示される', () => {
    setup();

    expect(screen.getByRole('button', { name: '納入書' })).toBeInTheDocument();
  });

  test('未選択でクリックすると案内が出て、遷移しない(2.3)', async () => {
    const user = setup();

    await user.click(screen.getByRole('button', { name: '納入書' }));

    expect(screen.getByRole('alert')).toHaveTextContent(reportMessages.nonyushoNotSelected);
    expect(push).not.toHaveBeenCalled();
  });

  test('伝票の行を選んでクリックすると、その伝票キーの納入書へ遷移する(2.1)', async () => {
    const user = setup();
    await user.click(screen.getByRole('row', { name: /東京現場/ }));

    await user.click(screen.getByRole('button', { name: '納入書' }));

    expect(push).toHaveBeenCalledExactlyOnceWith('/report/nonyusho?ticket=2026-12-16%7C1%7C1%7C1');
  });
});
