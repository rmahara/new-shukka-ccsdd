import { materialName } from '@/domain/master/material-kind';
import type { MaterialKind } from '@/domain/master/material-kind';

/** 反映の確認で示す行の最大数。 */
const REFLECT_CONFIRM_MAX_ROWS = 3;

/**
 * 契約・ビン・配合の固定文言。件数・区分名・合計は引数で差し込む。
 * ui / server に文言を複製しない(後続タスクはこのファイルを編集しない)。
 */
export const masterMessages = {
  // 契約
  contractDuplicate: 'すでに登録されています。一覧から選んでください。',
  /** 実績(出荷実績)の件数を優先して示し、なければ予定の件数を示す。 */
  contractDeleteBlocked: (resultCount: number, planCount: number): string =>
    resultCount > 0
      ? `この契約は出荷実績が ${resultCount} 件あるため削除できません。`
      : `この契約は出荷予定が ${planCount} 件あるため削除できません。`,

  // ビン
  binNoDuplicate: 'そのビン番号はすでに登録されています。一覧から選んでください。',
  binSymbolDuplicate:
    'そのビン記号はすでに使われています(大文字・小文字は区別しません)。別のビン記号にしてください。',
  binKindLimitReached: (kind: MaterialKind, max: number): string =>
    `${materialName(kind)}のビンは ${max} 個までしか登録できません。`,
  binDecimalsReduceWarning:
    'このビンは配合表単位量または動荷重で使われています。小数桁を減らしても、既存のデータの桁数は変更されません。変更してよろしいですか。',
  binDecimalsReduceDeclined: '小数桁を減らす変更は確認されなかったため、保存していません。',
  binDeleteBlocked: (
    mixUnitCount: number,
    dynamicLoadCount: number,
    instructedCount: number = 0,
  ): string => {
    const instructed = instructedCount > 0 ? `、出荷指示配合値が ${instructedCount} 件` : '';
    return `このビンは配合表単位量が ${mixUnitCount} 件、動荷重が ${dynamicLoadCount} 件${instructed}で使われているため削除できません。使わなくなったビンは『使用する』を外してください。`;
  },

  // 配合
  mixDuplicate: 'その配合番号はすでに登録されています。一覧から選んでください。',
  ratioTotalInvalid: (kind: MaterialKind, total: string): string =>
    `${materialName(kind)}の比率の合計が 100 になっていません(合計 ${total})。比率を直してください。`,
  reflectRequired: '配合表単位量に反映してから登録してください。',
  /** 配合表単位量が変わる行を最大 3 行示し、超える場合は「など」を付ける。 */
  reflectConfirm: (changedRowNames: readonly string[]): string => {
    const shown = changedRowNames.slice(0, REFLECT_CONFIRM_MAX_ROWS).join('、');
    const suffix = changedRowNames.length > REFLECT_CONFIRM_MAX_ROWS ? ' など' : '';
    return `配合表単位量が変わる行があります(${shown}${suffix})。反映してよろしいですか。`;
  },
  mixDeleteConfirm: (mixUnitCount: number): string =>
    `この配合を削除します。配合表単位量 ${mixUnitCount} 件も削除されます。よろしいですか。`,
  mixDeleteBlocked: (planCount: number, slipCount: number): string =>
    `この配合は出荷予定が ${planCount} 件、伝票が ${slipCount} 件で使われているため削除できません。`,
  /** HG-10: 実績で使われている配合の配合表単位量は、帳票の配合計画値に使うため空欄にできない。 */
  mixBlankBlocked: (rowName: string): string =>
    `${rowName}の配合表単位量は、実績で使われている配合のため空欄にできません。帳票の配合計画値に使われます。` +
    'このビンを使用しない設定にしている場合は、ビンを「使用する」に戻してから登録してください。',
} as const;
