import { z } from 'zod';
import { contractSchema, toContractRow, type ContractRow } from '@/domain/master/contract';
import { masterMessages } from '@/domain/master/messages';
import { fields } from '@/domain/validation';
import {
  ActionFailure,
  NotFoundError,
  createAction,
  type ActionDeps,
} from '@/server/actions/define-action';
import { getDb } from '@/server/db/connection';
import {
  countContractUsage,
  deleteContract,
  findContractIgnoreCase,
  insertContract,
  updateContract,
} from '@/server/db/contracts-repo';

const CONTRACT_CODE_MAX = 10;
const REVALIDATE_PATHS = ['/master/contracts'] as const;

/** 登録の入力。契約の項目に加え、新規か更新かを FormData の `mode` で受ける(Editor の onRegister の mode)。 */
const registerSchema = contractSchema.extend({ mode: z.enum(['new', 'update']) });

/** 削除の入力。FormData の `contractCode`。 */
const removeSchema = z.object({
  contractCode: fields.codeText('契約コード', { max: CONTRACT_CODE_MAX }),
});

/**
 * 契約の登録・削除の Server Action 実体を作る(テストは一時 DB を注入する)。
 * 確認と書き込みは同じ BEGIN IMMEDIATE の中(defineAction の handler)で行う。
 */
export function createContractActions(deps: ActionDeps) {
  const defineAction = createAction(deps);

  const register = defineAction({
    name: 'registerContract',
    schema: registerSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): ContractRow => {
      const row = toContractRow(input);
      if (input.mode === 'new') {
        if (findContractIgnoreCase(tx, row.contractCode) !== undefined) {
          throw new ActionFailure({ kind: 'conflict', message: masterMessages.contractDuplicate });
        }
        insertContract(tx, row);
        return row;
      }
      if (updateContract(tx, row) === 0) throw new NotFoundError();
      return row;
    },
  });

  const remove = defineAction({
    name: 'deleteContract',
    schema: removeSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): null => {
      const { tickets, plans } = countContractUsage(tx, input.contractCode);
      if (tickets > 0 || plans > 0) {
        throw new ActionFailure({
          kind: 'reference',
          message: masterMessages.contractDeleteBlocked(tickets, plans),
        });
      }
      if (deleteContract(tx, input.contractCode) === 0) throw new NotFoundError();
      return null;
    },
  });

  return { register, remove };
}

/** 既定の実体。app 側の 'use server' ファイルがこれを公開する。 */
export const contractActions = createContractActions({ getDb });
