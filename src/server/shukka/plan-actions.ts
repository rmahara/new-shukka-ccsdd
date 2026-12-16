import { z } from 'zod';
import { checkCodeSelection } from '@/domain/code-match';
import type { AppError } from '@/domain/result';
import { planSchema, toPlanRow, type PlanRegisterOutcome } from '@/domain/shukka/plan';
import { parsePlanKey } from '@/domain/shukka/keys';
import { nextPlanNumber } from '@/domain/shukka/numbering';
import { shukkaMessages } from '@/domain/shukka/messages';
import {
  ActionFailure,
  NotFoundError,
  createAction,
  type ActionDeps,
} from '@/server/actions/define-action';
import { getDb, type Db } from '@/server/db/connection';
import { listContractOptions } from '@/server/db/contracts-repo';
import { listMixOptions } from '@/server/db/mixes-repo';
import {
  countTicketsOfPlan,
  deletePlan,
  findPlanByTriple,
  insertPlan,
  listDayPlanNumbers,
  updatePlan,
} from '@/server/db/plans-repo';

const REVALIDATE_PATHS = ['/shukka/plans'] as const;
const CONTRACT_LABEL = '契約';
const MIX_LABEL = '配合';
const PLAN_KEY_ERROR = '削除する予定を指定してください。';

/** 削除の入力。FormData の `planKey`(予定のキー文字列)。検査後は PlanKey オブジェクト。 */
const removeSchema = z.object({
  planKey: z
    .string()
    .trim()
    .transform((text, ctx) => {
      const key = parsePlanKey(text);
      if (key === null) ctx.addIssue({ code: 'custom', message: PLAN_KEY_ERROR });
      return key ?? z.NEVER;
    }),
});

interface MasterCodes {
  readonly contractCode: string;
  readonly mixNo: string;
}

/** checkCodeSelection の検証エラー(ラベルがキー)を、入力の項目名がキーの文言にする。 */
function messageOf(error: AppError, label: string): string {
  return error.kind === 'validation' ? (error.fieldErrors[label] ?? '') : '';
}

/**
 * 契約・配合のコードをマスタと照合する(10.2)。保存の中で行うので、直前に削除されたマスタも拒否できる。
 * 戻り値はマスタの表記(大文字小文字を直したコード)。未登録は項目別の検証エラーで投げる。
 */
function resolveMasterCodes(tx: Db, input: MasterCodes): MasterCodes {
  const contract = checkCodeSelection(input.contractCode, listContractOptions(tx), CONTRACT_LABEL);
  const mix = checkCodeSelection(input.mixNo, listMixOptions(tx), MIX_LABEL);
  if (contract.ok && mix.ok) {
    return { contractCode: contract.value.code, mixNo: mix.value.code };
  }
  const fieldErrors: Record<string, string> = {};
  if (!contract.ok) fieldErrors['contractCode'] = messageOf(contract.error, CONTRACT_LABEL);
  if (!mix.ok) fieldErrors['mixNo'] = messageOf(mix.error, MIX_LABEL);
  throw new ActionFailure({ kind: 'validation', fieldErrors });
}

/**
 * 予定の登録・更新の Server Action 実体を作る(テストは一時 DB を注入する)。
 * 確認・採番・書き込みは同じ BEGIN IMMEDIATE の中(defineAction の handler)で行う。
 */
export function createPlanActions(deps: ActionDeps) {
  const defineAction = createAction(deps);

  const register = defineAction({
    name: 'registerPlan',
    schema: planSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): PlanRegisterOutcome => {
      if (input.mode === 'update') {
        const { shipNo, branchNo } = input;
        if (shipNo === null || branchNo === null) throw new NotFoundError();
        const key = { shipDate: input.shipDate, shipNo, branchNo };
        const changes = updatePlan(tx, key, {
          plannedQuantity: input.plannedQuantity,
          startTime: input.startTime,
          remarks: input.remarks,
        });
        if (changes === 0) throw new NotFoundError();
        return key;
      }

      const { contractCode, mixNo } = resolveMasterCodes(tx, input);
      const duplicate = findPlanByTriple(tx, input.shipDate, contractCode, mixNo);
      if (duplicate !== undefined) {
        throw new ActionFailure({
          kind: 'conflict',
          message: shukkaMessages.planDuplicate(input.shipDate, duplicate),
        });
      }

      const numbering = nextPlanNumber(listDayPlanNumbers(tx, input.shipDate), contractCode);
      if (!numbering.ok) {
        throw new ActionFailure({
          kind: 'conflict',
          message:
            numbering.error.reason === 'ship_no_exhausted'
              ? shukkaMessages.shipNoLimitReached(input.shipDate)
              : shukkaMessages.branchNoLimitReached(
                  input.shipDate,
                  firstShipNoOfContract(tx, input.shipDate, contractCode),
                ),
        });
      }

      const key = { shipDate: input.shipDate, ...numbering.value };
      const row = toPlanRow(input, numbering.value, { siteName: null, callName: null });
      insertPlan(tx, key, { ...row, contractCode, mixNo });
      return key;
    },
  });

  const remove = defineAction({
    name: 'deletePlan',
    schema: removeSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): null => {
      const key = input.planKey;
      // 確認の後に登録された伝票も、この保存の中で数え直して拒否する(2.6)
      const tickets = countTicketsOfPlan(tx, key);
      if (tickets > 0) {
        throw new ActionFailure({
          kind: 'reference',
          message: shukkaMessages.planDeleteBlocked(tickets),
        });
      }
      if (deletePlan(tx, key) === 0) throw new NotFoundError();
      return null;
    },
  });

  return { register, remove };
}

/** 枝番が尽きた契約の出荷No(同日・同契約の最小の出荷No。採番と同じ決め方)。 */
function firstShipNoOfContract(tx: Db, shipDate: string, contractCode: string): number {
  const numbers = listDayPlanNumbers(tx, shipDate)
    .filter((p) => p.contractCode === contractCode)
    .map((p) => p.shipNo);
  return Math.min(...numbers);
}

/** 既定の実体。app 側の 'use server' ファイルがこれを公開する。 */
export const planActions = createPlanActions({ getDb });
