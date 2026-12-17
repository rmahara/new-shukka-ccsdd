import { add, div, mul, toDecimal, type Decimal, type DecimalText } from '@/domain/numeric/decimal';
import { toDecimalText } from '@/domain/numeric/decimal-text';
import { columnHeading, MIX_TABLE_COLUMN_INDEXES } from '@/domain/report/nonyusho-columns';
import type {
  NonyushoData,
  NonyushoInput,
  NonyushoMixColumn,
  NonyushoNominal,
  NonyushoPlanTicket,
} from '@/domain/report/nonyusho-types';
import { assignColumns } from '@/domain/tanniryo/columns';
import type { TicketInput } from '@/domain/tanniryo/types';

// 納入書の項目の組み立て(純粋関数)。基本項目(3.2)、配合表 13 列と水セメント比・水結合材比(3.3)。
// 現行 NonyushoData.Kumitate と同じ規則。値は表示用の文字列で、空欄は ''。

/** 備考の 1 行目(配合の種別)の固定文言。 */
export const NONYUSHO_REMARK_MIX_KIND = '配合の種別: 標準配合';

const ADDRESSEE_HONORIFIC = '殿';
const FULL_WIDTH_SPACE = '　';
const VOLUME_UNIT = ' m³';
const VOLUME_DIGITS = 2;
const RATIO_DIGITS = 1;
/** セメントの種類による記号を含むとみなす呼び方の語の最小数(例: 普通 21-15-20 N)。 */
const MIN_WORDS_WITH_CEMENT_SYMBOL = 3;
const NOMINAL_SEPARATORS = /[ \u3000\t]+/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 納入書の基本項目(配合表 13 列と水セメント比・水結合材比を除く)。 */
export type NonyushoBasic = Omit<
  NonyushoData,
  'mixColumns' | 'waterCementRatio' | 'waterBinderRatio'
>;

/** yyyy-MM-dd を yyyy年M月d日 にする。日付でなければそのまま返す(現行どおり)。 */
export function formatDeliveryDate(dateText: string): string {
  const parts = DATE_PATTERN.exec(dateText);
  if (parts === null) return dateText;
  const [year, month, day] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const isRealDate =
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return isRealDate ? `${year}年${month}月${day}日` : dateText;
}

/** 会社名と工場名を全角空白でつなぐ。どちらかが空ならもう一方だけ、両方空なら ''。 */
export function joinCompanyFactory(companyName: string, factoryName: string): string {
  return [companyName, factoryName].filter((name) => name !== '').join(FULL_WIDTH_SPACE);
}

/** 納入容積。小数 2 桁 + ' m³'。値が無ければ ''。 */
export function formatVolume(quantity: DecimalText | null): string {
  if (quantity === null) return '';
  return toDecimalText(toDecimal(quantity), VOLUME_DIGITS) + VOLUME_UNIT;
}

function comparePlanTickets(a: NonyushoPlanTicket, b: NonyushoPlanTicket): number {
  if (a.departureTime !== b.departureTime) return a.departureTime < b.departureTime ? -1 : 1;
  return a.ticketSeq - b.ticketSeq;
}

/**
 * 累計。同じ予定の伝票を発時刻(文字列の序数比較)→ 伝票No の順に並べ、
 * 先頭から当該伝票までの製造量(null は 0)の合計を小数 2 桁で返す。当該伝票が無ければ ''。
 */
export function cumulativeVolume(
  planTickets: readonly NonyushoPlanTicket[],
  ticketSeq: number,
): string {
  const ordered = [...planTickets].sort(comparePlanTickets);
  let total: Decimal = toDecimal('0' as DecimalText);
  for (const ticket of ordered) {
    if (ticket.producedQuantity !== null) total = add(total, toDecimal(ticket.producedQuantity));
    if (ticket.ticketSeq === ticketSeq) return toDecimalText(total, VOLUME_DIGITS);
  }
  return '';
}

/**
 * 呼び方を半角空白・全角空白・タブで語に分ける(空の語は作らない)。
 * 記号 = 最初の語、セメント記号 = 語が 3 つ以上のときの最後の語。
 */
export function splitNominalName(nominalName: string): {
  readonly symbol: string;
  readonly cementSymbol: string;
} {
  const words = nominalName.split(NOMINAL_SEPARATORS).filter((word) => word !== '');
  const symbol = words[0] ?? '';
  const cementSymbol =
    words.length >= MIN_WORDS_WITH_CEMENT_SYMBOL ? (words[words.length - 1] ?? '') : '';
  return { symbol, cementSymbol };
}

const integerText = (value: number | null): string => (value === null ? '' : String(value));

function buildNominal(input: NonyushoInput): NonyushoNominal {
  const { symbol, cementSymbol } = splitNominalName(input.nominalName);
  return {
    symbol,
    strength: integerText(input.nominalStrength),
    slump: integerText(input.slumpCm),
    maxAggregate: integerText(input.maxAggregateMm),
    cementSymbol,
  };
}

/** 納入書の基本項目を組み立てる。 */
export function buildNonyushoBasic(input: NonyushoInput): NonyushoBasic {
  return {
    no: String(input.ticketSeq),
    deliveryDate: formatDeliveryDate(input.shipDate),
    addressee: `${input.contractorName} ${ADDRESSEE_HONORIFIC}`,
    makerName: joinCompanyFactory(input.companyName, input.factoryName),
    place: input.siteName,
    vehicleNo: input.vehicleNo,
    departureTime: input.departureTime,
    arrivalTime: '',
    volume: formatVolume(input.producedQuantity),
    cumulative: cumulativeVolume(input.planTickets, input.ticketSeq),
    nominal: buildNominal(input),
    fineAggregateRatio:
      input.fineAggregateRatio === null
        ? ''
        : toDecimalText(toDecimal(input.fineAggregateRatio), RATIO_DIGITS),
    sludgeRatio: '',
    remarks: [NONYUSHO_REMARK_MIX_KIND, input.mixRemarks],
  };
}

// ---------------------------------------------------------------------------
// 配合表 13 列と比(3.3)
// ---------------------------------------------------------------------------

/** 15 列中の位置(現行 TanniryoRetsu)。 */
const COLUMN_CEMENT = 0;
const COLUMN_ADMIXTURE_1 = 1;
const COLUMN_ADMIXTURE_2 = 2;
const COLUMN_WATER = 3;
const PERCENT = toDecimal('100' as DecimalText);
const ZERO = toDecimal('0' as DecimalText);

/** 納入書の入力から、列の割り当て(assignColumns)に要る分だけの TicketInput を作る。 */
function toTicketInput(input: NonyushoInput): TicketInput {
  const plannedAmounts: Record<number, DecimalText> = {};
  for (const { binNo, unitAmount } of input.mixUnitAmounts) plannedAmounts[binNo] = unitAmount;
  return {
    // assignColumns は header・動荷重を見ない。型を満たすための最小値
    header: {
      shipDate: input.shipDate,
      shipNo: 0,
      branchNo: 0,
      ticketSeq: input.ticketSeq,
      contractorName: input.contractorName,
      siteName: input.siteName,
      mixNo: null,
      callName: input.nominalName,
      vehicleNo: input.vehicleNo,
      departureTime: input.departureTime,
      producedQuantity: input.producedQuantity,
      volumeFactor: null,
    },
    bins: input.bins,
    plannedAmounts,
    instructedAmounts: {},
    batches: [],
  };
}

/** 15 列それぞれの単位量(Decimal)と整形後の文字列。ビンの無い列は null。 */
interface MixSlot {
  readonly amount: Decimal;
  readonly text: string;
}

function mixSlots(input: NonyushoInput): readonly (MixSlot | null)[] {
  const { slots } = assignColumns(toTicketInput(input));
  const amountByBin = new Map(input.mixUnitAmounts.map((a) => [a.binNo, a.unitAmount]));
  return slots.map((bin) => {
    const text = bin === null ? undefined : amountByBin.get(bin.binNo);
    if (bin === null || text === undefined) return null;
    const amount = toDecimal(text);
    return { amount, text: toDecimalText(amount, bin.decimals) };
  });
}

function formatRatio(ratio: Decimal | null): string {
  return ratio === null ? '' : toDecimalText(ratio, RATIO_DIGITS);
}

/** 水セメント比(%)= 水 ÷ セメント × 100。水が無い、セメントが無いか 0 なら null。 */
function waterCementRatio(water: Decimal | null, cement: Decimal | null): Decimal | null {
  if (water === null || cement === null || cement.isZero()) return null;
  return mul(div(water, cement), PERCENT);
}

/** 水結合材比(%)= 水 ÷(セメント + 混和材の合計)× 100。水が無い、混和材の合計が 0、割る数が 0 なら null。 */
function waterBinderRatio(
  water: Decimal | null,
  cement: Decimal | null,
  admixtures: readonly (Decimal | null)[],
): Decimal | null {
  const admixtureTotal = admixtures.reduce<Decimal>(
    (sum, a) => (a === null ? sum : add(sum, a)),
    ZERO,
  );
  if (water === null || admixtureTotal.isZero()) return null;
  const divisor = add(cement ?? ZERO, admixtureTotal);
  if (divisor.isZero()) return null;
  return mul(div(water, divisor), PERCENT);
}

/** 配合表 13 列(見出しは列名、値はビンの計量桁で整形。ビンの無い列は '')と、2 つの比。 */
export function buildNonyushoMix(
  input: NonyushoInput,
): Pick<NonyushoData, 'mixColumns' | 'waterCementRatio' | 'waterBinderRatio'> {
  const slots = mixSlots(input);
  const amountAt = (index: number): Decimal | null => slots[index]?.amount ?? null;
  const water = amountAt(COLUMN_WATER);
  const cement = amountAt(COLUMN_CEMENT);
  const mixColumns: readonly NonyushoMixColumn[] = MIX_TABLE_COLUMN_INDEXES.map((index) => ({
    heading: columnHeading(index),
    value: slots[index]?.text ?? '',
  }));
  return {
    mixColumns,
    waterCementRatio: formatRatio(waterCementRatio(water, cement)),
    waterBinderRatio: formatRatio(
      waterBinderRatio(water, cement, [amountAt(COLUMN_ADMIXTURE_1), amountAt(COLUMN_ADMIXTURE_2)]),
    ),
  };
}

/** 納入書の全項目(基本項目 + 配合表 + 比)を 1 つにまとめる。 */
export function buildNonyushoData(input: NonyushoInput): NonyushoData {
  return { ...buildNonyushoBasic(input), ...buildNonyushoMix(input) };
}
