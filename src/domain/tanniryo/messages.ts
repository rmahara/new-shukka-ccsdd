import { materialName } from '@/domain/master/material-kind';
import type { MaterialKind } from '@/domain/settings/keys';
import type { ExcludedReason, TicketWarning } from './types';

/** 対象外のビンの理由の表示。 */
const EXCLUDED_REASON_TEXT: Readonly<Record<ExcludedReason, string>> = {
  inactive: '使用外',
  unknown: 'マスタに無い',
  invalidKind: '区分不正',
};

/**
 * 単位量計算の固定文言。区分名・ビン番号は引数で差し込む。
 * ui / server に文言を複製しない(後続タスクはこのファイルを編集しない)。
 */
export const tanniryoMessages = {
  // 出力条件の項目別エラー
  shipDateFormat: '出荷日は yyyy-MM-dd の形式で入力してください。',
  shipDateRange: '出荷日の開始は、終了以前の日付にしてください。',
  shipNoFormat:
    '出荷No の形式が正しくありません。入力例: 002 / 002-01 / 002-01-003(3 桁の数字に、-と 2〜3 桁の数字を続けます)',
  shipNoRange: '出荷No の開始は、終了以下の値にしてください。',
  kijunInvalid: (kind: MaterialKind): string =>
    `合否判定基準(${materialName(kind)})は 0 以上の数値を入力してください。`,
  gosaDigitsInvalid: '差の桁は 0、1、2 のいずれかを選んでください。',

  // 結果・注意・通知
  noTickets: '条件に合う出荷実績がありません。',
  zeroKijunNotice:
    '基準が 0 の区分があります。基準 0 では差がほぼ必ず基準を超えるため、不合格になりやすくなります。',
  saved: '判定基準と差の桁を保存しました。',

  // 警告(エラーではない)
  warningText: (warning: TicketWarning): string =>
    warning.kind === 'excluded'
      ? `ビン ${warning.binNo} は対象外にしました(${EXCLUDED_REASON_TEXT[warning.reason]})。`
      : `ビン ${warning.binNo} は${materialName(warning.materialKind)}の列数を超えたため、計算に含めていません。`,

  // 計算できない理由
  failedMixNotFound: '配合が見つかりません。',
  failedNoBins: 'ビンが 1 件も登録されていません。',
  failedUnreadable: 'データを読み取れません。',
} as const;
