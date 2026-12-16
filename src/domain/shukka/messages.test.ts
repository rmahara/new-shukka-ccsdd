import { describe, expect, it } from 'vitest';
import { shukkaMessages as m } from '@/domain/shukka/messages';

describe('予定の文言', () => {
  it('重複に出荷日と出荷No-枝番(ゼロ埋め)が入る', () => {
    const text = m.planDuplicate('2026-12-01', { shipNo: 1, branchNo: 2 });
    expect(text).toContain('2026-12-01');
    expect(text).toContain('001-02');
    expect(text).toContain('すでにあります');
  });

  it('出荷No の上限超過に上限と出荷日が入り、予定を追加できない旨を示す', () => {
    const text = m.shipNoLimitReached('2026-12-01');
    expect(text).toContain('999');
    expect(text).toContain('2026-12-01');
    expect(text).toContain('追加できません');
  });

  it('枝番の上限超過に上限と出荷No が入る', () => {
    const text = m.branchNoLimitReached('2026-12-01', 7);
    expect(text).toContain('99');
    expect(text).toContain('007');
    expect(text).toContain('追加できません');
  });

  it('削除拒否に伝票の件数が入る', () => {
    const text = m.planDeleteBlocked(4);
    expect(text).toContain('4 件');
    expect(text).toContain('削除できません');
  });

  it('存在しない予定は、ほかの利用者が削除した可能性を示す', () => {
    expect(m.planNotFound).toContain('予定がありません');
    expect(m.planNotFound).toContain('ほかの利用者が削除した可能性があります');
  });

  it('予定のない日は、予定の画面で登録する案内を示す', () => {
    expect(m.noPlansOnDay).toBe('先に『出荷予定』の画面で予定を登録してください。');
  });
});

describe('伝票の文言', () => {
  it('削除拒否にバッチ数が入り、先にバッチを削除する案内を含む', () => {
    const text = m.ticketDeleteBlocked(3);
    expect(text).toContain('3 バッチ');
    expect(text).toContain('先に');
    expect(text).toContain('バッチを削除してください');
  });

  it('存在しない伝票は、ほかの利用者が削除した可能性を示す', () => {
    expect(m.ticketNotFound).toContain('伝票がありません');
    expect(m.ticketNotFound).toContain('ほかの利用者が削除した可能性があります');
  });

  it('保存時に予定がないことを示す', () => {
    expect(m.ticketPlanMissing).toContain('予定がありません');
  });

  it('伝票のない日は、出荷実績の画面で登録する案内を示す', () => {
    expect(m.noTicketsOnDay).toContain('この出荷日の出荷実績がありません');
    expect(m.noTicketsOnDay).toContain('『出荷実績』の画面で伝票を登録してください');
  });
});

describe('バッチの文言', () => {
  it('バッチ数の重複に使っている番号と次の番号が入る', () => {
    const text = m.batchNoDuplicate(2, 5);
    expect(text).toContain('バッチ数 2');
    expect(text).toContain('すでに使っています');
    expect(text).toContain('次の番号は 5');
  });

  it('当日累計バッチ数の重複に番号と、使っているバッチが入る', () => {
    const text = m.dailyBatchSeqDuplicate(12, {
      shipDate: '2026-12-01',
      shipNo: 1,
      branchNo: 2,
      ticketSeq: 3,
      batchNo: 4,
    });
    expect(text).toContain('当日累計バッチ数 12');
    expect(text).toContain('001-02');
    expect(text).toContain('伝票No 3');
    expect(text).toContain('バッチ数 4');
  });

  it('保存時に伝票がないことを示す', () => {
    expect(m.batchTicketMissing).toContain('伝票がありません');
  });

  it('存在しないバッチは、ほかの利用者が削除した可能性を示す', () => {
    expect(m.batchNotFound).toContain('バッチがありません');
    expect(m.batchNotFound).toContain('ほかの利用者が削除した可能性があります');
  });
});

describe('明細の文言', () => {
  it('全ビン空欄は 1 ビン以上の入力を求める', () => {
    expect(m.allBinsBlank).toBe('設定値と計量値を 1 ビン以上入力してください。');
  });

  it('設定値だけ・計量値だけの場合は、入力されていない側が必須と示す', () => {
    expect(m.weighRequired).toContain('計量値');
    expect(m.weighRequired).toContain('入力してください');
    expect(m.settingRequired).toContain('設定値');
    expect(m.settingRequired).toContain('入力してください');
  });

  it('表面水率だけの入力は、設定値と計量値の入力を求める', () => {
    expect(m.surfaceWaterOnly).toContain('表面水率');
    expect(m.surfaceWaterOnly).toContain('設定値と計量値');
  });

  it('骨材以外の表面水率は入力できない旨を示す', () => {
    expect(m.surfaceWaterNotAggregate).toContain('骨材');
    expect(m.surfaceWaterNotAggregate).toContain('入力できません');
  });
});
