import type { BatchFormContext } from '@/domain/shukka/batch';
import type { BatchDetailBin, BatchDetailStored } from '@/domain/shukka/batch-details';
import { resolveDate, todayText } from '@/domain/shukka/dates';
import { formatPlanNo, ticketKeyToString } from '@/domain/shukka/keys';
import type { Db } from '@/server/db/connection';
import { getDb } from '@/server/db/connection';
import {
  listBatchesOfDate,
  listDetailBins,
  loadBatchDetailsOfDate,
  nextBatchNumbers,
} from '@/server/db/batches-repo';
import { latestTicketDate, listTicketsOfDate } from '@/server/db/tickets-repo';
import { NEW_BATCH_BINS_KEY } from '@/ui/shukka/batch-bins-key';
import { BatchesScreen } from './BatchesScreen';
import { registerBatch, removeBatch } from './actions';

// DB を読むため、ビルド時に静的化しない
export const dynamic = 'force-dynamic';

interface BatchesPageProps {
  readonly searchParams: Promise<{ readonly date?: string | readonly string[] }>;
}

/** その日の伝票の選択肢と番号の目安。Map は画面に渡せないので単純なオブジェクトに直す。 */
function buildContext(db: Db, date: string): BatchFormContext {
  const numbers = nextBatchNumbers(db, date);
  return {
    date,
    nextDailyBatchSeq: numbers.dailySeq,
    tickets: listTicketsOfDate(db, date).map((ticket) => {
      const ticketKey = ticketKeyToString(ticket);
      return {
        ticketKey,
        planNo: formatPlanNo(ticket),
        ticketSeq: ticket.ticketSeq,
        contractCode: ticket.contractCode,
        mixNo: ticket.mixNo,
        vehicleNo: ticket.vehicleNo,
        siteName: ticket.siteName,
        callName: ticket.callName,
        nextBatchNo: numbers.byTicket.get(ticketKey) ?? 1,
      };
    }),
  };
}

/** バッチごとの保存済み明細と表示ビン。新規用(使用中のみ)は NEW_BATCH_BINS_KEY に入れる。 */
function buildDetails(db: Db, date: string) {
  const stored = loadBatchDetailsOfDate(db, date);
  const detailsByBatch: Record<string, BatchDetailStored[]> = {};
  const binsByBatch: Record<string, BatchDetailBin[]> = {
    [NEW_BATCH_BINS_KEY]: [...listDetailBins(db, [])],
  };
  for (const [batchKey, details] of stored) {
    detailsByBatch[batchKey] = [...details];
    binsByBatch[batchKey] = [...listDetailBins(db, details)];
  }
  return { detailsByBatch, binsByBatch };
}

export default async function BatchesPage({ searchParams }: BatchesPageProps) {
  const { date } = await searchParams;
  const db = getDb();
  const query = Array.isArray(date) ? date[0] : date;
  // 「今日」はサーバーのタイムゾーン(運用では日本時間)で決まる
  const shipDate = resolveDate(query, latestTicketDate(db) ?? todayText(new Date()));
  const rows = [...listBatchesOfDate(db, shipDate)];
  const { detailsByBatch, binsByBatch } = buildDetails(db, shipDate);
  return (
    <main>
      <h1>動荷重</h1>
      <BatchesScreen
        rows={rows}
        context={buildContext(db, shipDate)}
        detailsByBatch={detailsByBatch}
        binsByBatch={binsByBatch}
        register={registerBatch}
        remove={removeBatch}
      />
    </main>
  );
}
