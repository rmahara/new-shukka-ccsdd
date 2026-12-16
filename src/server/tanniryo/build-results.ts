import { calculateTicket } from '@/domain/tanniryo/calculate';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { buildPrintTable } from '@/domain/tanniryo/print-table';
import { filterTicketsByShipNo, ticketKeyText } from '@/domain/tanniryo/ticket-filter';
import type {
  BuildResult,
  JudgeSettings,
  TanniryoCondition,
  TicketInput,
  TicketResultEntry,
} from '@/domain/tanniryo/types';
import type { Db } from '@/server/db/connection';
import { loadTanniryoInputs } from '@/server/db/tanniryo-repo';
import { getLogger } from '@/server/logging/logger';

// 条件 → 読み込み → 出荷No の絞り込み → 伝票ごとの計算 → 印字行の表(要件 3.1, 3.2, 3.4, 4.6, 11.8)。
// 読み取りだけを行う。書き込み関数は import しない。

export type { BuildResult, TicketResultEntry };

const OPERATION = 'buildTanniryoResults';

/** 想定外の失敗の記録先。伝票キーと原因だけを渡す(業務データは渡さない)。 */
export interface BuildResultsDeps {
  readonly logTicketFailure?: (ticketKey: string, error: unknown) => void;
}

/** 既定の記録。記録の失敗で結果の組み立てを止めない。 */
function logTicketFailure(ticketKey: string, error: unknown): void {
  try {
    getLogger().error({ operation: OPERATION, ticketKey, err: error }, 'ticket calculation failed');
  } catch (loggingError) {
    const reason = loggingError instanceof Error ? loggingError.name : 'unknown';
    process.stderr.write(`ログの出力に失敗しました: ${reason} (operation=${OPERATION})\n`);
  }
}

function toEntry(
  input: TicketInput,
  settings: JudgeSettings,
  showKijun: boolean,
  log: (ticketKey: string, error: unknown) => void,
): TicketResultEntry {
  try {
    const outcome = calculateTicket(input, settings);
    if (outcome.kind === 'failed') return { outcome, table: null };
    return { outcome, table: buildPrintTable(outcome, { showKijun }) };
  } catch (error: unknown) {
    log(ticketKeyText(input.header), error);
    return {
      outcome: {
        kind: 'failed',
        header: input.header,
        reason: tanniryoMessages.failedUnreadable,
      },
      table: null,
    };
  }
}

/**
 * 検証済みの条件から、伝票ごとの結果を作る。判定基準・差の桁は条件の値を使い、設定値は読まない。
 * 想定外の失敗はその伝票だけを「計算できない」にして記録し、他の伝票は続ける。
 */
export function buildResults(
  db: Db,
  condition: TanniryoCondition,
  deps: BuildResultsDeps = {},
): BuildResult {
  const log = deps.logTicketFailure ?? logTicketFailure;
  const settings: JudgeSettings = {
    kijunByKind: condition.kijunByKind,
    gosaDigits: condition.gosaDigits,
  };
  const loaded = loadTanniryoInputs(db, condition.shipDateFrom, condition.shipDateTo);
  const targets = filterTicketsByShipNo(loaded, condition.shipNoFrom, condition.shipNoTo);
  if (targets.length === 0) return { kind: 'empty' };
  return {
    kind: 'ok',
    tickets: targets.map((input) => toEntry(input, settings, condition.showKijun, log)),
  };
}
