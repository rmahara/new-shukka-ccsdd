import { describe, expect, it } from 'vitest';
import { materialName } from '@/domain/master/material-kind';
import type { MaterialKind } from '@/domain/settings/keys';
import { tanniryoMessages as m } from './messages';

const ALL_KINDS: readonly MaterialKind[] = [1, 2, 3, 4, 5, 6];

describe('出力条件の項目別エラー', () => {
  it.each(ALL_KINDS)('判定基準の文言に区分名が入る(区分 %i)', (kind) => {
    expect(m.kijunInvalid(kind)).toBe(
      `合否判定基準(${materialName(kind)})は 0 以上の数値を入力してください。`,
    );
  });

  it('判定基準の文言は要件 1.10 の文面と一致する', () => {
    expect(m.kijunInvalid(1)).toBe('合否判定基準(セメント)は 0 以上の数値を入力してください。');
    expect(m.kijunInvalid(6)).toBe('合否判定基準(混和剤)は 0 以上の数値を入力してください。');
  });

  it('出荷No の形式の誤りに入力例が入る', () => {
    expect(m.shipNoFormat).toContain('形式が正しくありません');
    expect(m.shipNoFormat).toContain('002');
    expect(m.shipNoFormat).toContain('002-01');
    expect(m.shipNoFormat).toContain('002-01-003');
  });

  it('出荷日・出荷No の範囲の誤り', () => {
    expect(m.shipDateRange).toBe('出荷日の開始は、終了以前の日付にしてください。');
    expect(m.shipNoRange).toBe('出荷No の開始は、終了以下の値にしてください。');
  });

  it('出荷日の形式の誤り', () => {
    expect(m.shipDateFormat).toBe('出荷日は yyyy-MM-dd の形式で入力してください。');
  });

  it('差の桁は 0・1・2', () => {
    expect(m.gosaDigitsInvalid).toBe('差の桁は 0、1、2 のいずれかを選んでください。');
  });
});

describe('結果・注意・通知', () => {
  it('該当なし', () => {
    expect(m.noTickets).toBe('条件に合う出荷実績がありません。');
  });

  it('基準 0 の注意', () => {
    expect(m.zeroKijunNotice).toBe(
      '基準が 0 の区分があります。基準 0 では差がほぼ必ず基準を超えるため、不合格になりやすくなります。',
    );
  });

  it('保存したことの通知', () => {
    expect(m.saved).toBe('判定基準と差の桁を保存しました。');
  });
});

describe('警告の表示', () => {
  it('対象外のビンに理由が付く', () => {
    expect(m.warningText({ kind: 'excluded', binNo: 3, reason: 'inactive' })).toBe(
      'ビン 3 は対象外にしました(使用外)。',
    );
    expect(m.warningText({ kind: 'excluded', binNo: 4, reason: 'unknown' })).toBe(
      'ビン 4 は対象外にしました(マスタに無い)。',
    );
    expect(m.warningText({ kind: 'excluded', binNo: 5, reason: 'invalidKind' })).toBe(
      'ビン 5 は対象外にしました(区分不正)。',
    );
  });

  it.each(ALL_KINDS)('あふれたビンに区分名が付く(区分 %i)', (kind) => {
    expect(m.warningText({ kind: 'overflow', binNo: 7, materialKind: kind })).toBe(
      `ビン 7 は${materialName(kind)}の列数を超えたため、計算に含めていません。`,
    );
  });
});

describe('計算できない理由', () => {
  it('固定の理由', () => {
    expect(m.failedMixNotFound).toBe('配合が見つかりません。');
    expect(m.failedNoBins).toBe('ビンが 1 件も登録されていません。');
    expect(m.failedUnreadable).toBe('データを読み取れません。');
  });
});
