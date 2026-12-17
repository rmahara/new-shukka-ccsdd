import { tanniryoFileName } from '@/domain/report/file-names';
import { layoutTanniryoDocument } from '@/domain/report/tanniryo-document';
import { formatPlanNo } from '@/domain/shukka/keys';
import {
  parseCondition,
  type ConditionErrors,
  type SearchParamsInput,
} from '@/domain/tanniryo/condition';
import { FORMULA_LINES } from '@/domain/tanniryo/formulas';
import { warningLines } from '@/domain/tanniryo/print-table';
import type {
  PrintTable,
  TanniryoCondition,
  TicketHeader,
  TicketResultEntry,
} from '@/domain/tanniryo/types';
import type { Db } from '@/server/db/connection';
import { readCompanyName } from '@/server/db/settings-repo';
import { buildResults } from '@/server/tanniryo/build-results';
import { renderPdf } from './pdf-renderer';
import { readReportDefaults } from './report-defaults';

// 単位量計量印字記録の帳票の準備(検証 → 計算 → 載せる伝票の選別)と PDF 化。
// 読み取りのみ。設定は保存しない。トランザクションは取らない。

/** 載せない伝票(計算できなかった伝票)と、その理由。 */
export interface SkippedTicket {
  readonly label: string; // 出荷日 出荷No-枝番 伝票No
  readonly reason: string;
}

/** 警告のある伝票の位置と、警告の文言。 */
export interface TicketWarnings {
  readonly label: string;
  readonly lines: readonly string[];
}

export type PrepareTanniryoOutcome =
  | { readonly kind: 'invalid'; readonly errors: ConditionErrors }
  | { readonly kind: 'empty' }
  | { readonly kind: 'noPrintable'; readonly skipped: readonly SkippedTicket[] }
  | {
      readonly kind: 'ok';
      readonly condition: TanniryoCondition;
      readonly tables: readonly PrintTable[];
      readonly skipped: readonly SkippedTicket[];
      readonly warnings: readonly TicketWarnings[];
      readonly fileName: string;
    };

type PrepareOk = Extract<PrepareTanniryoOutcome, { kind: 'ok' }>;

const TICKET_SEQ_DIGITS = 2;
const PDF_EXTENSION_PATTERN = /\.pdf$/i;

/** 伝票の位置の文言(画面の見出しと同じ書き方。現場名は含めない)。 */
function ticketLabel(header: TicketHeader): string {
  const ticketNo = String(header.ticketSeq).padStart(TICKET_SEQ_DIGITS, '0');
  return `${header.shipDate.replaceAll('-', '/')} 出荷No-枝番 ${formatPlanNo(header)} 伝票No ${ticketNo}`;
}

function skippedOf(entry: TicketResultEntry): SkippedTicket | null {
  if (entry.table !== null) return null;
  const { outcome } = entry;
  // table === null になるのは failed のときだけ。'' は型を満たすための分岐
  const reason = outcome.kind === 'failed' ? outcome.reason : '';
  return { label: ticketLabel(outcome.header), reason };
}

function warningsOf(entry: TicketResultEntry): TicketWarnings | null {
  if (entry.table === null || entry.table.warnings.length === 0) return null;
  return { label: ticketLabel(entry.outcome.header), lines: warningLines(entry.table) };
}

function notNull<T>(value: T | null): value is T {
  return value !== null;
}

function sortOut(
  condition: TanniryoCondition,
  entries: readonly TicketResultEntry[],
): PrepareTanniryoOutcome {
  const tables = entries.flatMap((entry) => (entry.table === null ? [] : [entry.table]));
  const skipped = entries.map(skippedOf).filter(notNull);
  if (tables.length === 0) return { kind: 'noPrintable', skipped };
  return {
    kind: 'ok',
    condition,
    tables,
    skipped,
    warnings: entries.map(warningsOf).filter(notNull),
    fileName: tanniryoFileName(condition.shipDateFrom, condition.shipDateTo),
  };
}

/**
 * 条件の検証(tanniryo-calc の parseCondition)→ 計算(buildResults)→ 載せる伝票の選別。
 * DB の例外は握りつぶさず呼び出し側へ伝える。
 */
export function prepareTanniryoReport(db: Db, params: SearchParamsInput): PrepareTanniryoOutcome {
  const parsed = parseCondition(params, readReportDefaults(db));
  if (!parsed.ok) return { kind: 'invalid', errors: parsed.errors };
  const result = buildResults(db, parsed.value);
  if (result.kind === 'empty') return { kind: 'empty' };
  return sortOut(parsed.value, result.tickets);
}

/** 載せる伝票をレイアウトして PDF にする。フォントや描画の例外はそのまま伝える。 */
export async function renderTanniryoPdf(db: Db, ok: PrepareOk): Promise<Buffer> {
  const pages = layoutTanniryoDocument({
    tables: ok.tables,
    companyName: readCompanyName(db),
    formulaLines: FORMULA_LINES,
  });
  return renderPdf(pages, { title: ok.fileName.replace(PDF_EXTENSION_PATTERN, '') });
}
