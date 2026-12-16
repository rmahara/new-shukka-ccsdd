import { BATCH_NO_MAX, BRANCH_NO_MAX, SHIP_NO_MAX, formatPlanNo } from './keys';
import type { BatchKey, PlanKey } from './keys';

/** 出荷No の表示桁数(keys.ts の formatPlanNo と同じ 3 桁)。 */
const SHIP_NO_DIGITS = 3;
const OTHER_USER_DELETED = 'ほかの利用者が削除した可能性があります';

/**
 * 出荷予定・出荷実績(伝票)・動荷重(バッチ)の固定文言。番号・件数・次の番号は引数で差し込む。
 * ui / server に文言を複製しない(後続タスクはこのファイルを編集しない)。
 */
export const shukkaMessages = {
  // 予定
  planDuplicate: (shipDate: string, key: Pick<PlanKey, 'shipNo' | 'branchNo'>): string =>
    `出荷日 ${shipDate} に、同じ契約・配合の出荷予定(出荷No ${formatPlanNo(key)})がすでにあります。` +
    '一覧から選んでください。',
  shipNoLimitReached: (shipDate: string): string =>
    `出荷日 ${shipDate} は出荷No が ${SHIP_NO_MAX} まで使っているため、出荷予定を追加できません。`,
  branchNoLimitReached: (shipDate: string, shipNo: number): string =>
    `出荷日 ${shipDate} の出荷No ${String(shipNo).padStart(SHIP_NO_DIGITS, '0')} は枝番が ${BRANCH_NO_MAX} まで使っているため、出荷予定を追加できません。`,
  planDeleteBlocked: (ticketCount: number): string =>
    `この予定には出荷実績(${ticketCount} 件)があるため、削除できません。`,
  planNotFound: `予定がありません(${OTHER_USER_DELETED})。一覧を開き直してください。`,
  noPlansOnDay: '先に『出荷予定』の画面で予定を登録してください。',

  // 伝票
  ticketDeleteBlocked: (batchCount: number): string =>
    `この出荷実績には動荷重(${batchCount} バッチ)が登録されているため、削除できません。` +
    '先にバッチを削除してください。',
  ticketNotFound: `伝票がありません(${OTHER_USER_DELETED})。一覧を開き直してください。`,
  /** 伝票の保存時に、選んだ予定がすでに消えていた場合。 */
  ticketPlanMissing: `予定がありません(${OTHER_USER_DELETED})。予定を選び直してください。`,
  noTicketsOnDay:
    'この出荷日の出荷実績がありません。先に『出荷実績』の画面で伝票を登録してください。',

  // バッチ
  batchNoDuplicate: (batchNo: number, nextBatchNo: number): string =>
    `バッチ数 ${batchNo} は、この伝票ですでに使っています。次の番号は ${nextBatchNo} です(最大 ${BATCH_NO_MAX})。`,
  dailyBatchSeqDuplicate: (dailyBatchSeq: number, usedBy: BatchKey): string =>
    `当日累計バッチ数 ${dailyBatchSeq} は、この出荷日に出荷No ${formatPlanNo(usedBy)}・伝票No ${usedBy.ticketSeq}・バッチ数 ${usedBy.batchNo} で使っています。別の番号にしてください。`,
  /** バッチの保存時に、選んだ伝票がすでに消えていた場合。 */
  batchTicketMissing: `伝票がありません(${OTHER_USER_DELETED})。伝票を選び直してください。`,
  batchNotFound: `バッチがありません(${OTHER_USER_DELETED})。一覧を開き直してください。`,

  // 明細
  allBinsBlank: '設定値と計量値を 1 ビン以上入力してください。',
  weighRequired: '設定値を入力した場合は、計量値も入力してください。',
  settingRequired: '計量値を入力した場合は、設定値も入力してください。',
  surfaceWaterOnly: '表面水率だけは登録できません。設定値と計量値も入力してください。',
  surfaceWaterNotAggregate: '骨材(細骨材・粗骨材)以外のビンには、表面水率を入力できません。',
} as const;
