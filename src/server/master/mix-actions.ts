import { z } from 'zod';
import { masterMessages } from '@/domain/master/messages';
import {
  mixHeaderSchema,
  toMixHeaderRow,
  type MixRegisterOutcome,
} from '@/domain/master/mix-header';
import { checkReflected } from '@/domain/master/mix-reflect-check';
import {
  validateMixRows,
  type MixBinInfo,
  type MixRowInput,
  type MixRowStored,
  type ValidMixRow,
} from '@/domain/master/mix-rows';
import type { FieldErrors } from '@/domain/result';
import {
  ActionFailure,
  NotFoundError,
  createAction,
  type ActionDeps,
} from '@/server/actions/define-action';
import { listBins } from '@/server/db/bins-repo';
import { getDb } from '@/server/db/connection';
import {
  countMixUsage,
  deleteMix,
  hasMixUsageByTickets,
  loadMixDetail,
  saveMix,
} from '@/server/db/mixes-repo';

const REVALIDATE_PATHS = ['/master/mixes'] as const;
const ROWS_INVALID_MESSAGE = '配合表の行の形式が正しくありません。';

/** rows の 1 要素。値はすべて文字列で、空欄は ''。 */
const mixRowInputSchema = z.object({
  binNo: z.number().int(),
  inputAmount: z.string(),
  ratio: z.string(),
  unitAmount: z.string(),
});

/** FormData の `rows`(JSON 文字列)を行の配列にする。不正なら例外を投げず rows の検証エラーにする。 */
const rowsJsonSchema = z.string().transform((text, ctx): readonly MixRowInput[] => {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    ctx.addIssue({ code: 'custom', message: ROWS_INVALID_MESSAGE });
    return z.NEVER;
  }
  const parsed = z.array(mixRowInputSchema).safeParse(json);
  if (!parsed.success) {
    ctx.addIssue({ code: 'custom', message: ROWS_INVALID_MESSAGE });
    return z.NEVER;
  }
  return parsed.data;
});

/** 登録の入力。配合ヘッダに加え、新規か更新かを `mode`、ビン行を `rows` で受ける。 */
const registerSchema = mixHeaderSchema.extend({
  mode: z.enum(['new', 'update']),
  rows: rowsJsonSchema,
});
type RegisterInput = z.output<typeof registerSchema>;

/** handler の中の接続(トランザクション内)。 */
type Tx = Parameters<typeof listBins>[0];

/** 配合番号の存在検査(6.5, 11.3)。保存済みの行を返す(新規は空)。 */
function loadStoredRows(tx: Tx, input: RegisterInput): readonly MixRowStored[] {
  const current = loadMixDetail(tx, input.mixNo);
  if (input.mode === 'new') {
    if (current !== undefined) {
      throw new ActionFailure({ kind: 'conflict', message: masterMessages.mixDuplicate });
    }
    return [];
  }
  if (current === undefined) throw new NotFoundError();
  return current.rows;
}

/** 行の検証の失敗を ActionFailure(validation)として投げる。 */
function failValidation(fieldErrors: FieldErrors): never {
  throw new ActionFailure({ kind: 'validation', fieldErrors });
}

/** 行の検証(7.3〜7.5)と反映済みの確認(9.4〜9.6)。通った検証済みの行を返す。 */
function validateAndCheckReflected(
  bins: readonly MixBinInfo[],
  stored: readonly MixRowStored[],
  rows: readonly MixRowInput[],
): readonly ValidMixRow[] {
  const validated = validateMixRows(bins, stored, rows);
  if (!validated.ok) {
    return validated.error.kind === 'validation'
      ? failValidation(validated.error.fieldErrors)
      : failValidation({ rows: ROWS_INVALID_MESSAGE });
  }
  const reflected = checkReflected(bins, stored, validated.value);
  if (!reflected.ok) {
    if (reflected.error.kind === 'validation') failValidation(reflected.error.fieldErrors);
    throw new ActionFailure(reflected.error);
  }
  return validated.value;
}

/**
 * HG-10(9.7): 伝票で使われている配合では、保存済みの配合表単位量が非 null のビンについて、
 * 新しい行(検証後)で値が null または行なしになるものがあれば拒否する。
 * 未使用ビンの保存済みの行も対象にする(登録で黙って消えると帳票の配合計画値が失われるため)。
 */
function checkBlankingByUsage(
  tx: Tx,
  mixNo: string,
  stored: readonly MixRowStored[],
  rows: readonly ValidMixRow[],
): void {
  const unitByNo = new Map(rows.map((row) => [row.binNo, row.unitAmount]));
  const blanked = stored.filter(
    (row) => row.unitAmount !== null && (unitByNo.get(row.binNo) ?? null) === null,
  );
  if (blanked.length === 0 || !hasMixUsageByTickets(tx, mixNo)) return;
  const fieldErrors: Record<string, string> = {};
  for (const row of blanked) {
    fieldErrors[`${row.binNo}.unitAmount`] = masterMessages.mixBlankBlocked(`ビン${row.binNo}`);
  }
  failValidation(fieldErrors);
}

/** 保存する行。全空欄の行を取り除く(9.2)。未使用ビンの行は検証結果に含まれない(9.3)。 */
function toRowsToSave(rows: readonly ValidMixRow[]): readonly ValidMixRow[] {
  return rows.filter(
    (row) => row.inputAmount !== null || row.ratio !== null || row.unitAmount !== null,
  );
}

/** 検査をすべて通してから保存する(検査は書き込み前に、同じトランザクションの中で行う)。 */
function registerMixHandler(input: RegisterInput, tx: Tx): MixRegisterOutcome {
  const stored = loadStoredRows(tx, input);
  const bins: readonly MixBinInfo[] = listBins(tx);
  const validRows = validateAndCheckReflected(bins, stored, input.rows);
  checkBlankingByUsage(tx, input.mixNo, stored, validRows);
  const header = toMixHeaderRow(input);
  // 保存の途中の失敗は例外のまま伝え、トランザクションが全体を取り消す(9.8, 9.9)
  saveMix(tx, header, toRowsToSave(validRows), input.mode);
  return { status: 'saved', header };
}

/** 削除の入力。FormData の `mixNo`。 */
const removeSchema = mixHeaderSchema.pick({ mixNo: true });

/** 削除の処理(10.2, 10.3, 11.3)。存在確認と使用中の確認を通ったときだけ、ビン行 → ヘッダの順に削除する。 */
function removeMixHandler(input: { readonly mixNo: string }, tx: Tx): null {
  if (loadMixDetail(tx, input.mixNo) === undefined) throw new NotFoundError();
  const { tickets, plans } = countMixUsage(tx, input.mixNo);
  if (tickets > 0 || plans > 0) {
    throw new ActionFailure({
      kind: 'reference',
      message: masterMessages.mixDeleteBlocked(plans, tickets),
    });
  }
  deleteMix(tx, input.mixNo);
  return null;
}

/** 配合の登録・削除の Server Action 実体を作る(テストは一時 DB を注入する)。 */
export function createMixActions(deps: ActionDeps) {
  const defineAction = createAction(deps);

  const register = defineAction({
    name: 'registerMix',
    schema: registerSchema,
    revalidate: REVALIDATE_PATHS,
    handler: registerMixHandler,
  });

  const remove = defineAction({
    name: 'deleteMix',
    schema: removeSchema,
    revalidate: REVALIDATE_PATHS,
    handler: removeMixHandler,
  });

  return { register, remove };
}

/** 既定の実体。app 側の 'use server' ファイルがこれを公開する。 */
export const mixActions = createMixActions({ getDb });
