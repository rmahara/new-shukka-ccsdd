import { tanniryoMessages } from '@/domain/tanniryo/messages';

/**
 * 帳票出力の画面・ルートの固定文言。
 * `'use client'` のファイルから値を export しない規約のため、別ファイルにしている。
 */
export const reportMessages = {
  // 納入書
  nonyushoNotSelected: '納入書を出す伝票を一覧から選んでください。',
  nonyushoNotFound: '選んだ伝票が見つかりません。',
  invalidTicketKey: '伝票の指定が正しくありません。',

  // 単位量計量印字記録
  invalidCondition: '出力条件に誤りがあります。',
  noTickets: tanniryoMessages.noTickets,
  noPrintable: 'どの伝票も計算できないため、PDF を作成できません。',
  skippedHeading: 'PDF に載せなかった伝票',
  warningHeading: '警告',

  // 共通
  generationFailed: '帳票の作成に失敗しました。',
  backToCondition: '出力条件に戻る',
  backToTickets: '出荷実績に戻る',
  downloadLink: 'PDF をダウンロード',
} as const;
