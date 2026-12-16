import { z } from 'zod';
import {
  binSchema,
  checkKindLimit,
  isDecimalsReduction,
  toBinRow,
  type BinRegisterOutcome,
  type BinRow,
} from '@/domain/master/bin';
import { masterMessages } from '@/domain/master/messages';
import {
  ActionFailure,
  NotFoundError,
  createAction,
  type ActionDeps,
} from '@/server/actions/define-action';
import {
  countBinsOfKind,
  deleteBin,
  findBin,
  findBinSymbolOwner,
  findBinUsage,
  insertBin,
  updateBin,
} from '@/server/db/bins-repo';
import { getDb } from '@/server/db/connection';

const REVALIDATE_PATHS = ['/master/bins'] as const;

/** 登録の入力。ビンの項目に加え、新規か更新かを FormData の `mode` で受ける。 */
const registerSchema = binSchema.extend({ mode: z.enum(['new', 'update']) });
type RegisterInput = z.output<typeof registerSchema>;

/** 削除の入力。FormData の `binNo`。 */
const removeSchema = z.object({ binNo: binSchema.shape.binNo });

/** handler の中の接続(トランザクション内)。 */
type Tx = Parameters<typeof findBin>[0];

/** ビン番号の存在検査(3.8, 11.3)。新規は重複を conflict、更新は対象なしを not_found にする。 */
function checkBinNo(tx: Tx, input: RegisterInput): BinRow | undefined {
  const current = findBin(tx, input.binNo);
  if (input.mode === 'new') {
    if (current !== undefined) {
      throw new ActionFailure({ kind: 'conflict', message: masterMessages.binNoDuplicate });
    }
    return undefined;
  }
  if (current === undefined) throw new NotFoundError();
  return current;
}

/** 自分以外のビンとのビン記号の重複検査(3.4)。大文字小文字は区別しない。 */
function checkSymbol(tx: Tx, input: RegisterInput): void {
  const except = input.mode === 'update' ? input.binNo : null;
  if (findBinSymbolOwner(tx, input.binSymbol, except) !== null) {
    throw new ActionFailure({ kind: 'conflict', message: masterMessages.binSymbolDuplicate });
  }
}

/** 区分内のビン数の上限検査(3.5, 3.6)。自分自身と使用の有無は問わず数える。 */
function checkKindCount(tx: Tx, input: RegisterInput): void {
  const except = input.mode === 'update' ? input.binNo : null;
  const check = checkKindLimit(input.materialKind, countBinsOfKind(tx, input.materialKind, except));
  if (!check.ok) {
    throw new ActionFailure({
      kind: 'validation',
      fieldErrors: { materialKind: check.message },
    });
  }
}

/**
 * 使用中のビンの小数桁を減らす変更で、確認済みの印がなく確認が要るか(4.1〜4.3)。
 * 使用状況は保存と同じトランザクション内で数える。印があれば同意済みなので、
 * 使用状況が 0 に変わっていても、まだ使われていても保存してよい(結果は同じ)。
 */
function needsDecimalsConfirmation(tx: Tx, input: RegisterInput, current: BinRow): boolean {
  if (input.confirmedDecimalsReduction) return false;
  const { mixRows, batchRows } = findBinUsage(tx, input.binNo);
  return isDecimalsReduction(current.weighDecimals, input.weighDecimals, mixRows + batchRows);
}

/**
 * ビンの登録・削除の Server Action 実体を作る(テストは一時 DB を注入する)。
 * 検査はすべて書き込み前に、同じ BEGIN IMMEDIATE の中で行う。
 */
export function createBinActions(deps: ActionDeps) {
  const defineAction = createAction(deps);

  const register = defineAction({
    name: 'registerBin',
    schema: registerSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): BinRegisterOutcome => {
      const current = checkBinNo(tx, input);
      checkSymbol(tx, input);
      checkKindCount(tx, input);
      if (current !== undefined && needsDecimalsConfirmation(tx, input, current)) {
        return { status: 'needs_confirmation', message: masterMessages.binDecimalsReduceWarning };
      }
      const row = toBinRow(input);
      if (current === undefined) insertBin(tx, row);
      else updateBin(tx, row);
      return { status: 'saved', row };
    },
  });

  const remove = defineAction({
    name: 'deleteBin',
    schema: removeSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): null => {
      const { mixRows, batchRows, instructedRows } = findBinUsage(tx, input.binNo);
      if (mixRows > 0 || batchRows > 0 || instructedRows > 0) {
        throw new ActionFailure({
          kind: 'reference',
          message: masterMessages.binDeleteBlocked(mixRows, batchRows, instructedRows),
        });
      }
      if (deleteBin(tx, input.binNo) === 0) throw new NotFoundError();
      return null;
    },
  });

  return { register, remove };
}

/** 既定の実体。app 側の 'use server' ファイルがこれを公開する。 */
export const binActions = createBinActions({ getDb });
