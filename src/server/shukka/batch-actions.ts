import { z } from 'zod';
import {
  batchHeaderSchema,
  shouldCheckDailySeq,
  type BatchRegisterOutcome,
} from '@/domain/shukka/batch';
import { validateBatchDetails, type BatchDetailInput } from '@/domain/shukka/batch-details';
import {
  batchKeyToString,
  ticketKeyToString,
  type BatchKey,
  type TicketKey,
} from '@/domain/shukka/keys';
import { shukkaMessages } from '@/domain/shukka/messages';
import { ActionFailure, createAction, type ActionDeps } from '@/server/actions/define-action';
import {
  batchExists,
  findDailySeqOwner,
  listBatchesOfDate,
  listDetailBins,
  loadBatchDetailsOfDate,
  nextBatchNumbers,
  replaceBatch,
} from '@/server/db/batches-repo';
import { getDb, type Db } from '@/server/db/connection';
import { NONE, findTicket } from '@/server/db/tickets-repo';

const REVALIDATE_PATHS = ['/shukka/batches'] as const;
const ROWS_FORMAT_ERROR = '明細の形式が正しくありません。';
const FIRST_BATCH_NO = 1;

const detailRowSchema = z.object({
  binNo: z.number().int(),
  setValue: z.string(),
  measuredValue: z.string(),
  surfaceWaterRate: z.string(),
});

/** `rows`: ビンごとの入力行の JSON 文字列。形式不正は項目 `rows` のエラー。 */
const rowsSchema = z.object({
  rows: z.string().transform((text, ctx): readonly BatchDetailInput[] => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      ctx.addIssue({ code: 'custom', message: ROWS_FORMAT_ERROR });
      return z.NEVER;
    }
    const rows = z.array(detailRowSchema).safeParse(parsed);
    if (!rows.success) {
      ctx.addIssue({ code: 'custom', message: ROWS_FORMAT_ERROR });
      return z.NEVER;
    }
    return rows.data;
  }),
});

const registerSchema = z.intersection(batchHeaderSchema, rowsSchema);

const ticketOf = (key: BatchKey): TicketKey => ({
  shipDate: key.shipDate,
  shipNo: key.shipNo,
  branchNo: key.branchNo,
  ticketSeq: key.ticketSeq,
});

const isSameBatch = (a: BatchKey, b: BatchKey): boolean =>
  batchKeyToString(a) === batchKeyToString(b);

/** 更新で保存済みのヘッダの当日累計バッチ数(無ければ null)。 */
function storedDailySeq(tx: Db, key: BatchKey): number | null {
  const header = listBatchesOfDate(tx, key.shipDate).find((row) => isSameBatch(row, key));
  return header === undefined ? null : header.dailyBatchSeq;
}

/**
 * バッチの登録・更新(・削除)の Server Action 実体を作る(テストは一時 DB を注入する)。
 * 確認・検査・書き込みは同じ BEGIN IMMEDIATE の中(defineAction の handler)で行う。
 */
export function createBatchActions(deps: ActionDeps) {
  const defineAction = createAction(deps);

  const register = defineAction({
    name: 'registerBatch',
    schema: registerSchema,
    revalidate: REVALIDATE_PATHS,
    handler: (input, tx): BatchRegisterOutcome => {
      const isUpdate = input.mode === 'update';
      // 更新のバッチ数は batchKey からだけ取る(input.batchNo は画面の読み取り専用の値で使わない)
      const key: BatchKey | null = isUpdate
        ? input.batchKey
        : input.ticketKey === null
          ? null
          : { ...input.ticketKey, batchNo: input.batchNo };
      if (key === null)
        throw new ActionFailure({ kind: 'not_found', message: shukkaMessages.batchTicketMissing });
      const ticketKey = ticketOf(key);

      if (findTicket(tx, ticketKey) === NONE) {
        throw new ActionFailure({ kind: 'not_found', message: shukkaMessages.batchTicketMissing });
      }
      const exists = batchExists(tx, key);
      if (isUpdate && !exists) {
        throw new ActionFailure({ kind: 'not_found', message: shukkaMessages.batchNotFound });
      }
      if (!isUpdate && exists) {
        const next =
          nextBatchNumbers(tx, key.shipDate).byTicket.get(ticketKeyToString(ticketKey)) ??
          FIRST_BATCH_NO;
        throw new ActionFailure({
          kind: 'conflict',
          message: shukkaMessages.batchNoDuplicate(key.batchNo, next),
        });
      }

      const stored = isUpdate
        ? (loadBatchDetailsOfDate(tx, key.shipDate).get(batchKeyToString(key)) ?? [])
        : [];
      const bins = listDetailBins(tx, stored);
      const details = validateBatchDetails(bins, stored, input.rows);
      if (!details.ok) throw new ActionFailure(details.error);

      const seqChanged = shouldCheckDailySeq(
        input.mode,
        isUpdate ? storedDailySeq(tx, key) : null,
        input.dailyBatchSeq,
      );
      if (seqChanged) {
        const owner = findDailySeqOwner(
          tx,
          key.shipDate,
          input.dailyBatchSeq,
          isUpdate ? key : null,
        );
        if (owner !== undefined) {
          throw new ActionFailure({
            kind: 'conflict',
            message: shukkaMessages.dailyBatchSeqDuplicate(input.dailyBatchSeq, owner),
          });
        }
      }

      replaceBatch(
        tx,
        key,
        {
          dailyBatchSeq: input.dailyBatchSeq,
          weighTime: input.weighTime,
          batchVolume: input.batchVolume,
        },
        details.value,
      );
      return { ticketKey, batchNo: key.batchNo };
    },
  });

  return { register };
}

/** 既定の実体。app 側の 'use server' ファイルがこれを公開する。 */
export const batchActions = createBatchActions({ getDb });
