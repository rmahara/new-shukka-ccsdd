import { formatPlanNo, planKeyToString } from '@/domain/shukka/keys';
import { resolveDate, todayText } from '@/domain/shukka/dates';
import type { TicketFormContext } from '@/domain/shukka/ticket';
import { getDb } from '@/server/db/connection';
import { listPlansOfDate } from '@/server/db/plans-repo';
import { latestTicketDate, listTicketsOfDate, nextTicketNumbers } from '@/server/db/tickets-repo';
import type { Db } from '@/server/db/connection';
import { TicketsScreen } from './TicketsScreen';
import { registerTicket, removeTicket } from './actions';

// DB を読むため、ビルド時に静的化しない
export const dynamic = 'force-dynamic';

interface TicketsPageProps {
  readonly searchParams: Promise<{ readonly date?: string | readonly string[] }>;
}

/** その日の予定の選択肢と番号の目安。Map は画面に渡せないので単純なオブジェクトに直す。 */
function buildContext(db: Db, date: string): TicketFormContext {
  const numbers = nextTicketNumbers(db, date);
  return {
    date,
    nextDailyTicketSeq: numbers.dailySeq,
    plans: listPlansOfDate(db, date).map((plan) => {
      const planKey = planKeyToString(plan);
      return {
        planKey,
        planNo: formatPlanNo(plan),
        contractCode: plan.contractCode,
        mixNo: plan.mixNo,
        siteName: plan.siteName,
        callName: plan.callName,
        nextTicketSeq: numbers.byPlan.get(planKey) ?? 1,
      };
    }),
  };
}

export default async function TicketsPage({ searchParams }: TicketsPageProps) {
  const { date } = await searchParams;
  const db = getDb();
  const query = Array.isArray(date) ? date[0] : date;
  // 「今日」はサーバーのタイムゾーン(運用では日本時間)で決まる
  const shipDate = resolveDate(query, latestTicketDate(db) ?? todayText(new Date()));
  return (
    <main>
      <h1>出荷実績</h1>
      <TicketsScreen
        rows={[...listTicketsOfDate(db, shipDate)]}
        context={buildContext(db, shipDate)}
        register={registerTicket}
        remove={removeTicket}
      />
    </main>
  );
}
