import { describe, expect, it } from 'vitest';
import { tanniryoMessages } from '@/domain/tanniryo/messages';
import { reportMessages } from './messages';

describe('reportMessages', () => {
  it('納入書の伝票未選択は現行どおりの文言にする', () => {
    expect(reportMessages.nonyushoNotSelected).toBe('納入書を出す伝票を一覧から選んでください。');
  });

  it('選んだ伝票が見つからない文言を持つ', () => {
    expect(reportMessages.nonyushoNotFound).toBe('選んだ伝票が見つかりません。');
  });

  it('帳票の作成に失敗した文言は設計どおり(詳細を含めない)', () => {
    expect(reportMessages.generationFailed).toBe('帳票の作成に失敗しました。');
  });

  it('条件に合う出荷実績がない文言は tanniryo-calc の文言を再利用する', () => {
    expect(reportMessages.noTickets).toBe(tanniryoMessages.noTickets);
    expect(reportMessages.noTickets).toBe('条件に合う出荷実績がありません。');
  });

  it('画面の見出し・リンク文言が空でない', () => {
    const texts = [
      reportMessages.invalidCondition,
      reportMessages.noPrintable,
      reportMessages.skippedHeading,
      reportMessages.warningHeading,
      reportMessages.backToCondition,
      reportMessages.backToTickets,
      reportMessages.downloadLink,
      reportMessages.invalidTicketKey,
    ];
    for (const text of texts) {
      expect(text.length).toBeGreaterThan(0);
    }
    expect(reportMessages.skippedHeading).toContain('PDF に載せなかった伝票');
  });

  it('文言は重複しない', () => {
    const values = Object.values<string>(reportMessages);
    expect(new Set(values).size).toBe(values.length);
  });
});
