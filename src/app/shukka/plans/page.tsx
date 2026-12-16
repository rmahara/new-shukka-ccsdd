import { todayText, resolveDate } from '@/domain/shukka/dates';
import { getDb } from '@/server/db/connection';
import { listContractOptions } from '@/server/db/contracts-repo';
import { listMixOptions } from '@/server/db/mixes-repo';
import { listPlanDates, listPlansOfDate } from '@/server/db/plans-repo';
import { ShukkaDateField } from '@/ui/shukka/ShukkaDateField';
import { PlansScreen } from './PlansScreen';
import { registerPlan, removePlan } from './actions';

// DB を読むため、ビルド時に静的化しない
export const dynamic = 'force-dynamic';

interface PlansPageProps {
  readonly searchParams: Promise<{ readonly date?: string | readonly string[] }>;
}

/** 既定の日: 今日の予定があれば今日、なければ予定のある最新の日、予定が無ければ今日。 */
function defaultDate(planDates: readonly string[], today: string): string {
  if (planDates.includes(today)) return today;
  return planDates[0] ?? today;
}

export default async function PlansPage({ searchParams }: PlansPageProps) {
  const { date } = await searchParams;
  const db = getDb();
  const planDates = listPlanDates(db); // 新しい日順
  const query = Array.isArray(date) ? date[0] : date;
  // 「今日」はサーバーのタイムゾーン(運用では日本時間)で決まる
  const shipDate = resolveDate(query, defaultDate(planDates, todayText(new Date())));
  return (
    <main>
      <h1>出荷予定</h1>
      <ShukkaDateField mode="select" value={shipDate} options={planDates} />
      <PlansScreen
        rows={[...listPlansOfDate(db, shipDate)]}
        shipDate={shipDate}
        contractOptions={listContractOptions(db)}
        mixOptions={listMixOptions(db)}
        register={registerPlan}
        remove={removePlan}
      />
    </main>
  );
}
