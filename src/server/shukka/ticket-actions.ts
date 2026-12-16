import { z } from 'zod';
import { parseTicketKey, type TicketKey } from '@/domain/shukka/keys';
import { shukkaMessages } from '@/domain/shukka/messages';
import { ticketSchema, type TicketRegisterOutcome } from '@/domain/shukka/ticket';
import {
  ActionFailure,
  NotFoundError,
  createAction,
  type ActionDeps,
} from '@/server/actions/define-action';
import { getDb, type Db } from '@/server/db/connection';
import {
  NONE,
  countBatchesOfTicket,
  deleteTicket,
  findPlanSource,
  insertTicketFromPlan,
  listTicketsOfDate,
  nextDailyTicketSeq,
  nextTicketSeqOfPlan,
  updateTicket,
} from '@/server/db/tickets-repo';

const REVALIDATE_PATHS = ['/shukka/tickets'] as const;
const TICKET_KEY_ERROR = '削除する伝票を指定してください。';

/** 削除の入力。FormData の `ticketKey`(伝票のキー文字列)。検査後は TicketKey オブジェクト。 */
const removeSchema = z.object({
  ticketKey: z
    .string()
    .trim()
    .transform((text, ctx) => {
      const key = parseTicketKey(text);
      if (key === null) ctx.addIssue({ code: 'custom', message: TICKET_KEY_ERROR });
      return key ?? z.NEVER;
    }),
});

/** 更新した伝票の当日伝票累計台数(更新では変わらない値を、結果として返すために読む)。 */
function dailySeqOf(tx: Db, key: TicketKey): number {
  const row = listTicketsOfDate(tx, key.shipDate).find(
    (t) => t.shipNo === key.shipNo && t.branchNo === key.branchNo && t.ticketSeq === key.ticketSeq,
  );
  return row?.dailyTicketSeq ?? 0;
}

/**
 * 伝票の登録・更新・削除の Server Action 実体を作る(テストは一時 DB を注入する)。
 * 確認・採番・書き込みは同じ BEGIN IMMEDIATE の中(defineAction の handler)で行う。
 */
export function createTicketActions(deps: ActionDeps) {
  const defineAction = createAction(deps);

  const register = defineAction({
    name: 'registerTicket',
    schema: ticketSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): TicketRegisterOutcome => {
      const fields = {
        vehicleNo: input.vehicleNo,
        producedQuantity: input.producedQuantity,
        departureTime: input.departureTime,
      };

      if (input.mode === 'update') {
        const key = input.ticketKey;
        if (key === null) throw new NotFoundError();
        if (updateTicket(tx, key, fields) === 0) throw new NotFoundError();
        const { ticketSeq, ...planKey } = key;
        return { planKey, ticketSeq, dailyTicketSeq: dailySeqOf(tx, key) };
      }

      const planKey = input.planKey;
      if (planKey === null || findPlanSource(tx, planKey) === NONE) {
        throw new ActionFailure({ kind: 'not_found', message: shukkaMessages.ticketPlanMissing });
      }
      // 画面の目安は使わず、保存の中で読み直した番号で採番する(4.5, 4.8)
      const seqs = {
        ticketSeq: nextTicketSeqOfPlan(tx, planKey),
        dailyTicketSeq: nextDailyTicketSeq(tx, planKey.shipDate),
      };
      insertTicketFromPlan(tx, planKey, seqs, fields);
      return { planKey, ...seqs };
    },
  });

  const remove = defineAction({
    name: 'deleteTicket',
    schema: removeSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): null => {
      const key = input.ticketKey;
      // 確認の後に登録されたバッチも、この保存の中で数え直して拒否する(5.5)
      const batches = countBatchesOfTicket(tx, key);
      if (batches > 0) {
        throw new ActionFailure({
          kind: 'reference',
          message: shukkaMessages.ticketDeleteBlocked(batches),
        });
      }
      if (deleteTicket(tx, key) === 0) throw new NotFoundError();
      return null;
    },
  });

  return { register, remove };
}

/** 既定の実体。app 側の 'use server' ファイルがこれを公開する。 */
export const ticketActions = createTicketActions({ getDb });
