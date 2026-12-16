import type { MaterialKind } from '@/domain/settings/keys';
import { calculateBackward } from './backward';
import { assignColumns } from './columns';
import { calculateForward } from './forward';
import { calculateJudge } from './judge';
import { tanniryoMessages } from './messages';
import {
  COLUMN_KINDS,
  type BackwardColumn,
  type ColumnPlan,
  type ColumnResult,
  type ForwardColumn,
  type JudgeColumn,
  type JudgeResult,
  type JudgeSettings,
  type TicketBatchInfo,
  type TicketInput,
  type TicketOutcome,
  type TicketResult,
} from './types';

// 1 伝票の計算の入口(要件 4.6、12.3)。列の割り当て → 順算・逆算 → 判定を組み合わせる。
// 「計算できない」にするのは、配合が見つからない伝票とビンが 1 件も無い伝票だけ。
// 数値として読めない保存値などの想定外は例外のまま投げる(呼び出し側 3.3 が伝票単位で捕まえる)。

/** 計算できない理由。計算できるときは null。 */
function failureReason(input: TicketInput): string | null {
  const mixNo = input.header.mixNo;
  if (mixNo === null || mixNo.trim() === '') return tanniryoMessages.failedMixNotFound;
  if (input.bins.length === 0) return tanniryoMessages.failedNoBins;
  return null;
}

function columnOf<T extends { readonly index: number }>(columns: readonly T[], index: number): T {
  const found = columns.find((c) => c.index === index);
  if (found === undefined) {
    throw new Error(`列 ${index} の計算結果がありません。`);
  }
  return found;
}

function buildColumnResults(
  input: TicketInput,
  plan: ColumnPlan,
  forward: readonly ForwardColumn[],
  backward: readonly BackwardColumn[],
  judge: readonly JudgeColumn[],
): readonly ColumnResult[] {
  return plan.slots.flatMap((bin, index): ColumnResult[] => {
    if (bin === null) return [];
    return [
      {
        index: judgeIndex(index),
        kind: COLUMN_KINDS[index] as MaterialKind,
        binNo: bin.binNo,
        symbol: bin.symbol,
        keta: bin.decimals,
        planned: input.plannedAmounts[bin.binNo] ?? null,
        instructed: input.instructedAmounts[bin.binNo] ?? null,
        forward: columnOf(forward, index),
        backward: columnOf(backward, index),
        judge: columnOf(judge, index),
      },
    ];
  });
}

function judgeIndex(index: number): ColumnResult['index'] {
  return index as ColumnResult['index'];
}

function buildBatchInfos(input: TicketInput): readonly TicketBatchInfo[] {
  return input.batches.map((b) => ({
    batchNo: b.batchNo,
    weighTime: b.weighTime,
    volume: b.volume,
  }));
}

function buildResult(input: TicketInput, plan: ColumnPlan, settings: JudgeSettings): TicketResult {
  const forward = calculateForward(input, plan);
  const backward = calculateBackward(input, plan);
  const judge: JudgeResult = calculateJudge(input, plan, settings);
  return {
    columns: buildColumnResults(input, plan, forward.columns, backward.columns, judge.columns),
    aggregates: judge.aggregates,
    warnings: plan.warnings,
    verdict: judge.verdict,
    gosaDigits: settings.gosaDigits,
    batches: buildBatchInfos(input),
  };
}

/**
 * 伝票 1 件を計算する。入力は変更せず、同じ入力から同じ結果を返す。
 * 数値として読めない保存値があるときは例外を投げる。
 */
export function calculateTicket(input: TicketInput, settings: JudgeSettings): TicketOutcome {
  const reason = failureReason(input);
  if (reason !== null) return { kind: 'failed', header: input.header, reason };
  const plan = assignColumns(input);
  return { kind: 'calculated', header: input.header, result: buildResult(input, plan, settings) };
}
