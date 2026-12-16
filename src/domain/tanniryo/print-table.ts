import { materialName } from '@/domain/master/material-kind';
import { formatPlanNo } from '@/domain/shukka/keys';
import { formatText } from './print-format';
import { buildPrintBlocks } from './print-rows';
import { tanniryoMessages } from './messages';
import type {
  CalculatedOutcome,
  ColumnResult,
  PrintColumn,
  PrintHeader,
  PrintOptions,
  PrintTable,
  TicketBatchInfo,
  TicketHeader,
} from './types';

// 計算できた 1 伝票を、帳票・画面がそのまま使える印字行の表にする(要件 10.10、11.2)。
// 計算できなかった伝票(failed)は表を作らない(呼び出し側が table: null にする)。

/** 製造量の小数桁。 */
const PRODUCED_QUANTITY_DIGITS = 2;
/** 容積割増の小数桁。 */
const VOLUME_FACTOR_DIGITS = 3;
/** 伝票No の最小桁数(ゼロ埋め)。 */
const TICKET_NO_MIN_DIGITS = 2;

/** 出荷日 yyyy-MM-dd を帳票の yyyy/MM/dd にする(その形でなければそのまま)。 */
function formatShipDate(shipDate: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(shipDate) ? shipDate.replaceAll('-', '/') : shipDate;
}

function buildHeader(header: TicketHeader, batches: readonly TicketBatchInfo[]): PrintHeader {
  return {
    shipDate: formatShipDate(header.shipDate),
    shipNoBranch: formatPlanNo(header),
    ticketNo: String(header.ticketSeq).padStart(TICKET_NO_MIN_DIGITS, '0'),
    contractorName: header.contractorName,
    siteName: header.siteName,
    callName: header.callName,
    vehicleNo: header.vehicleNo,
    producedQuantity: formatText(header.producedQuantity, PRODUCED_QUANTITY_DIGITS),
    volumeFactor: formatText(header.volumeFactor, VOLUME_FACTOR_DIGITS),
    mixNo: header.mixNo ?? '',
    departureTime: header.departureTime ?? '',
    batchTimes: batches.map((b) => ({ batchNo: b.batchNo, weighTime: b.weighTime ?? '' })),
  };
}

function buildColumn(column: ColumnResult): PrintColumn {
  return {
    index: column.index,
    kind: column.kind,
    heading: materialName(column.kind),
    symbol: column.symbol ?? '',
  };
}

/** 1 伝票ぶんの印字行の表を作る。入力は変更しない。 */
export function buildPrintTable(outcome: CalculatedOutcome, options: PrintOptions): PrintTable {
  const { header, result } = outcome;
  return {
    header: buildHeader(header, result.batches),
    columns: result.columns.map(buildColumn),
    blocks: buildPrintBlocks(result, options),
    warnings: result.warnings,
    verdict: result.verdict,
  };
}

/** 警告の文言(messages の warningText)。表示側はこれを並べる。 */
export function warningLines(table: Pick<PrintTable, 'warnings'>): readonly string[] {
  return table.warnings.map((w) => tanniryoMessages.warningText(w));
}
