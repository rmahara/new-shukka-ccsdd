import type { Decimal, DecimalText } from '@/domain/numeric/decimal';
import type { MaterialKind } from '@/domain/settings/keys';

// 単位量計算(tanniryo-calc)の入力・結果・条件・印字行の型。ロジックは持たない。
// 業務数値の入力は DecimalText | null(空欄は null)、計算・丸め済みの結果は Decimal | null で持ち、
// 文字列への整形(桁・書式)は印字行の組み立て(print-rows)が行う。

// ---------------------------------------------------------------------------
// 列の並び
// ---------------------------------------------------------------------------

/** 15 列のインデックス(0 始まり)。 */
export type ColumnIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

/** 列の数。 */
export const COLUMN_COUNT = 15;

/**
 * 列ごとの材料区分。
 * [セメント, 混和材×2, 水, 細骨材×3, 細骨材計, 粗骨材×3, 粗骨材計, 混和剤×3]
 */
export const COLUMN_KINDS: readonly MaterialKind[] = [1, 2, 2, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6];

/** 骨材の区分(4: 細骨材、5: 粗骨材)。 */
export type AggregateKind = 4 | 5;

/** 計の列(細骨材計・粗骨材計)のインデックス。計の列は常に空で、ビンを割り当てない。 */
export const AGGREGATE_COLUMN_INDEX: Readonly<Record<AggregateKind, ColumnIndex>> = {
  4: 7,
  5: 11,
};

// ---------------------------------------------------------------------------
// 入力
// ---------------------------------------------------------------------------

export interface BinInfo {
  readonly binNo: number;
  readonly materialKind: number; // マスタの値。1〜6 以外は「区分不正」として対象外にする
  readonly symbol: string | null;
  readonly decimals: number; // 計量桁(KEIRYO_KETA 相当)
  readonly isActive: boolean;
}

export interface BatchDetailInput {
  readonly binNo: number;
  readonly setValue: DecimalText | null;
  readonly measuredValue: DecimalText | null;
  readonly surfaceWaterRate: DecimalText | null;
}

export interface BatchInput {
  readonly batchNo: number;
  readonly weighTime: string | null;
  readonly volume: DecimalText | null; // 練量 n
  readonly details: readonly BatchDetailInput[];
}

export interface TicketHeader {
  readonly shipDate: string;
  readonly shipNo: number;
  readonly branchNo: number;
  readonly ticketSeq: number; // 画面・帳票の「伝票No」
  readonly contractorName: string;
  readonly siteName: string;
  readonly mixNo: string | null;
  readonly callName: string; // 呼び方
  readonly vehicleNo: string;
  readonly departureTime: string | null;
  readonly producedQuantity: DecimalText | null; // 製造量
  readonly volumeFactor: DecimalText | null; // 容積割増
}

export interface TicketInput {
  readonly header: TicketHeader;
  readonly bins: readonly BinInfo[]; // 全ビン
  readonly plannedAmounts: Readonly<Record<number, DecimalText>>; // 配合計画値(ビン番号 → 値)。空のビンは含めない
  readonly instructedAmounts: Readonly<Record<number, DecimalText>>; // 出荷指示配合値。値のある行だけ
  readonly batches: readonly BatchInput[]; // バッチ番号の昇順
}

/** 差の桁。 */
export type GosaDigits = 0 | 1 | 2;

export interface JudgeSettings {
  readonly kijunByKind: Readonly<Record<MaterialKind, DecimalText>>;
  readonly gosaDigits: GosaDigits;
}

// ---------------------------------------------------------------------------
// 警告・列の割り当て
// ---------------------------------------------------------------------------

export type ExcludedReason = 'inactive' | 'unknown' | 'invalidKind';

export type TicketWarning =
  | { readonly kind: 'excluded'; readonly binNo: number; readonly reason: ExcludedReason }
  | { readonly kind: 'overflow'; readonly binNo: number; readonly materialKind: MaterialKind };

export interface ColumnPlan {
  readonly slots: readonly (BinInfo | null)[]; // 長さ 15。計の列(7、11)は常に null
  readonly warnings: readonly TicketWarning[];
}

// ---------------------------------------------------------------------------
// 順算・逆算・判定の結果
// ---------------------------------------------------------------------------

/** 順算のバッチごとの値(練量が使えないバッチは全項目が null)。 */
export interface ForwardBatchCell {
  readonly e: Decimal | null; // 容積保証
  readonly g: Decimal | null; // 表面水補正(%)= 骨材の表面水率
  readonly h: Decimal | null; // 表面水補正値
  readonly i: Decimal | null; // 表面水補正
  readonly j: Decimal | null; // 容量変更
  readonly k: Decimal | null; // 設定値(計量桁に丸め)
  readonly m: Decimal | null; // 設定値単位量(計量桁+1 桁に丸め)
}

export interface ForwardColumn {
  readonly index: ColumnIndex;
  readonly f: Decimal | null; // 丸め(計量桁)
  readonly batches: Readonly<Record<number, ForwardBatchCell>>; // バッチ番号 → 値
}

export interface ForwardResult {
  readonly columns: readonly ForwardColumn[]; // 使われている列だけ(インデックスの昇順)
}

/** 逆算のバッチごとの値(練量が使えないバッチは全項目が null)。 */
export interface BackwardBatchCell {
  readonly q: Decimal | null; // 容量変更
  readonly r: Decimal | null; // 表面水補正値
  readonly s: Decimal | null; // 表面水補正
  readonly t: Decimal | null; // 丸め(計量桁)
  readonly u: Decimal | null; // 容積保証
  readonly v: Decimal | null; // 丸め(計量桁)
}

export interface BackwardColumn {
  readonly index: ColumnIndex;
  readonly w: Decimal | null; // 逆算した配合値(計量桁)
  readonly batches: Readonly<Record<number, BackwardBatchCell>>;
}

export interface BackwardResult {
  readonly columns: readonly BackwardColumn[]; // 使われている列だけ(インデックスの昇順)
}

/** 判定のバッチごとの値。 */
export interface JudgeBatchCell {
  readonly n: Decimal | null; // 計量値
}

export interface JudgeColumn {
  readonly index: ColumnIndex;
  readonly batches: Readonly<Record<number, JudgeBatchCell>>;
  readonly setTotal: Decimal | null; // 設定値計(バッチをまたいだ合計)
  readonly measuredTotal: Decimal | null; // 計量値計 p
  readonly a: Decimal | null; // 〔A〕(計量桁+1 桁)
  readonly b: Decimal | null; // 〔B〕(計量桁+1 桁)
  readonly diff: Decimal | null; // 差(%)。骨材の個別列は null
  readonly pass: boolean | null; // 合否。差が null なら null。骨材の個別列は null
  readonly kijun: DecimalText | null; // 判定基準。判定しない列(骨材の個別列)は null
}

/** 細骨材計・粗骨材計(計の列)。 */
export interface AggregateResult {
  readonly kind: AggregateKind;
  readonly a: Decimal | null;
  readonly b: Decimal | null;
  readonly diff: Decimal | null;
  readonly pass: boolean | null;
  readonly kijun: DecimalText;
  readonly width: number; // 区分内の、結果に出ている個別列の数(結合セルの幅。列が 1 つなら 1)
}

/** 伝票全体の合否。 */
export type TicketVerdict = 'fail' | 'pass' | 'none';

export interface JudgeResult {
  readonly columns: readonly JudgeColumn[]; // 使われている列だけ
  readonly aggregates: readonly AggregateResult[]; // 使われている骨材区分だけ
  readonly verdict: TicketVerdict;
}

export interface ColumnResult {
  readonly index: ColumnIndex;
  readonly kind: MaterialKind;
  readonly binNo: number;
  readonly symbol: string | null;
  readonly keta: number; // 計量桁
  readonly planned: DecimalText | null; // c 配合計画値
  readonly instructed: DecimalText | null; // d 出荷指示配合値
  readonly forward: ForwardColumn;
  readonly backward: BackwardColumn;
  readonly judge: JudgeColumn; // 個別列の〔A〕〔B〕・差・合否(骨材の個別列は差・合否が null)
}

/** バッチごとの見出し情報(印字行のヘッダの計量時刻とバッチごとの行に使う)。 */
export interface TicketBatchInfo {
  readonly batchNo: number;
  readonly weighTime: string | null;
  readonly volume: DecimalText | null;
}

export interface TicketResult {
  readonly columns: readonly ColumnResult[]; // 使われている列だけ(計の列は含まない)
  readonly aggregates: readonly AggregateResult[];
  readonly warnings: readonly TicketWarning[];
  readonly verdict: TicketVerdict;
  readonly gosaDigits: GosaDigits; // 差の書式に使った桁
  readonly batches: readonly TicketBatchInfo[]; // バッチ番号の昇順
}

export type TicketOutcome =
  | { readonly kind: 'calculated'; readonly header: TicketHeader; readonly result: TicketResult }
  | { readonly kind: 'failed'; readonly header: TicketHeader; readonly reason: string };

export type CalculatedOutcome = Extract<TicketOutcome, { kind: 'calculated' }>;

// ---------------------------------------------------------------------------
// 出力条件
// ---------------------------------------------------------------------------

/** 判定基準 6 区分の項目キー(区分 1〜6 の順)。 */
export const KIJUN_FIELD_KEYS = [
  'kijun1',
  'kijun2',
  'kijun3',
  'kijun4',
  'kijun5',
  'kijun6',
] as const;

/** 項目別エラー(fieldErrors)のキー。 */
export const CONDITION_FIELD_KEYS = [
  'shipDateFrom',
  'shipDateTo',
  'shipNoFrom',
  'shipNoTo',
  ...KIJUN_FIELD_KEYS,
  'gosaDigits',
] as const;

export type ConditionFieldKey = (typeof CONDITION_FIELD_KEYS)[number];

export interface TanniryoCondition {
  readonly shipDateFrom: string; // yyyy-MM-dd
  readonly shipDateTo: string;
  readonly shipNoFrom: string; // '' は指定なし
  readonly shipNoTo: string;
  readonly kijunByKind: Readonly<Record<MaterialKind, DecimalText>>;
  readonly gosaDigits: GosaDigits;
  readonly showKijun: boolean; // 基準を印字する
}

// ---------------------------------------------------------------------------
// 印字行
// ---------------------------------------------------------------------------

export interface PrintOptions {
  readonly showKijun: boolean; // 基準を印字する
}

export interface PrintCell {
  readonly text: string;
  readonly colSpan: number; // 結合セルの先頭だけ 2 以上。通常は 1
  readonly covered: boolean; // 結合された側(text は空)
  readonly failed: boolean; // 「不合格」のセル
}

export type PrintBlockKind = 'forward' | 'judge' | 'backward';

/** 印字行の ID(順算 c〜m、判定 A n p B diff kijun verdict、逆算 q〜w)。 */
export type PrintRowId =
  | 'c'
  | 'd'
  | 'e'
  | 'f'
  | 'g'
  | 'h'
  | 'i'
  | 'j'
  | 'k'
  | 'm'
  | 'A'
  | 'n'
  | 'p'
  | 'B'
  | 'diff'
  | 'kijun'
  | 'verdict'
  | 'q'
  | 'r'
  | 's'
  | 't'
  | 'u'
  | 'v'
  | 'w';

export type PrintUnit = 'kg/m3' | 'kg' | '%' | '';

export interface PrintRow {
  readonly id: PrintRowId;
  readonly title: string;
  readonly unit: PrintUnit;
  readonly batchNo: number | null; // バッチごとの行のみ
  readonly cells: readonly PrintCell[]; // 列(PrintTable.columns)と同じ長さ
}

export interface PrintColumn {
  readonly index: ColumnIndex;
  readonly kind: MaterialKind;
  readonly heading: string; // 材料名
  readonly symbol: string; // ビン記号(なしは '')
}

export interface PrintBatchTime {
  readonly batchNo: number;
  readonly weighTime: string; // なしは ''
}

/** 整形済みの伝票ヘッダ(すべて表示用の文字列。なしは '')。 */
export interface PrintHeader {
  readonly shipDate: string;
  readonly shipNoBranch: string; // 出荷No-枝番
  readonly ticketNo: string;
  readonly contractorName: string;
  readonly siteName: string;
  readonly callName: string;
  readonly vehicleNo: string;
  readonly producedQuantity: string; // 小数 2 桁
  readonly volumeFactor: string; // 小数 3 桁
  readonly mixNo: string;
  readonly departureTime: string;
  readonly batchTimes: readonly PrintBatchTime[];
}

export interface PrintBlock {
  readonly kind: PrintBlockKind;
  readonly rows: readonly PrintRow[];
}

export interface PrintTable {
  readonly header: PrintHeader;
  readonly columns: readonly PrintColumn[]; // 使われている材料の列だけ(計の列は含まない)
  readonly blocks: readonly PrintBlock[];
  readonly warnings: readonly TicketWarning[];
  readonly verdict: TicketVerdict;
}

// ---------------------------------------------------------------------------
// 結果の集合(条件 → 結果。server の build-results が作り、ui の ResultView が使う)
// ---------------------------------------------------------------------------

/** 1 伝票の結果。計算できなかった伝票は table が null。 */
export interface TicketResultEntry {
  readonly outcome: TicketOutcome;
  readonly table: PrintTable | null;
}

/** 条件に合う伝票が無ければ empty、あれば伝票ごとの結果。 */
export type BuildResult =
  | { readonly kind: 'empty' }
  | { readonly kind: 'ok'; readonly tickets: readonly TicketResultEntry[] };
