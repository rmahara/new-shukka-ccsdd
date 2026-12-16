import { describe, expect, it } from 'vitest';
import { masterMessages as m } from '@/domain/master/messages';

describe('契約の文言', () => {
  it('重複は一覧から選ぶ案内を含む', () => {
    expect(m.contractDuplicate).toContain('すでに登録されています');
    expect(m.contractDuplicate).toContain('一覧から選んでください');
  });

  it('削除拒否は実績の件数を優先して示す', () => {
    const text = m.contractDeleteBlocked(3, 5);
    expect(text).toContain('3');
    expect(text).not.toContain('5');
  });

  it('実績がなければ予定の件数を示す', () => {
    const text = m.contractDeleteBlocked(0, 5);
    expect(text).toContain('5');
  });
});

describe('ビンの文言', () => {
  it('ビン番号・ビン記号の重複', () => {
    expect(m.binNoDuplicate).toContain('ビン番号');
    expect(m.binSymbolDuplicate).toContain('ビン記号');
  });

  it('区分のビン数上限の拒否に区分名と上限が入る', () => {
    const text = m.binKindLimitReached(4, 3);
    expect(text).toContain('細骨材');
    expect(text).toContain('3');
  });

  it('桁減らしの警告は既存データの桁数が変わらない旨を含む', () => {
    expect(m.binDecimalsReduceWarning).toContain('変更されません');
    expect(m.binDecimalsReduceDeclined).toBe(
      '小数桁を減らす変更は確認されなかったため、保存していません。',
    );
  });

  it('ビン削除拒否は件数と使わなくなった場合の案内を示す', () => {
    const text = m.binDeleteBlocked(2, 7);
    expect(text).toContain('2');
    expect(text).toContain('7');
    expect(text).toContain('使用する');
    expect(text).not.toContain('指示');
  });

  it('ビン削除拒否は出荷指示配合値の件数があれば、その件数も示す', () => {
    const text = m.binDeleteBlocked(0, 0, 4);
    expect(text).toContain('出荷指示配合値が 4 件');
    expect(text).toContain('使用する');
  });
});

describe('配合の文言', () => {
  it('配合番号の重複', () => {
    expect(m.mixDuplicate).toContain('配合番号');
  });

  it('比率合計エラーに区分名と合計が入る', () => {
    expect(m.ratioTotalInvalid(3, '99.5')).toBe(
      '水の比率の合計が 100 になっていません(合計 99.5)。比率を直してください。',
    );
  });

  it('反映してから登録する案内', () => {
    expect(m.reflectRequired).toBe('配合表単位量に反映してから登録してください。');
  });

  it('反映の確認は 3 行以内なら「など」を付けない', () => {
    const text = m.reflectConfirm(['A', 'B', 'C']);
    expect(text).toContain('A、B、C');
    expect(text).not.toContain('など');
  });

  it('反映の確認は 4 行以上なら 3 行だけ示して「など」を付ける', () => {
    const text = m.reflectConfirm(['A', 'B', 'C', 'D']);
    expect(text).toContain('A、B、C など');
    expect(text).not.toContain('D');
  });

  it('配合削除の確認に配合表単位量の件数が入る', () => {
    expect(m.mixDeleteConfirm(12)).toContain('12');
  });

  it('配合削除の拒否に予定・伝票の件数が入る', () => {
    const text = m.mixDeleteBlocked(4, 9);
    expect(text).toContain('4');
    expect(text).toContain('9');
  });

  it('実績で使われている配合の空欄化の拒否に行名が入る', () => {
    const text = m.mixBlankBlocked('セメント');
    expect(text).toContain('セメント');
    expect(text).toContain('帳票');
  });

  it('実績で使われている配合の空欄化の拒否に、ビンを使用に戻す案内が入る', () => {
    expect(m.mixBlankBlocked('セメント')).toContain(
      'ビンを「使用する」に戻してから登録してください',
    );
  });
});
