import { describe, expect, it } from 'vitest';
import { estimateWidth, fitText, uToPt } from './draw';

// 1pt = 100/72 u。8pt の全角 1 文字 = 8 / 72 × 100
const FULL_8PT = (8 / 72) * 100;

describe('uToPt', () => {
  it('1/100 インチを 0.72 倍してポイントにする', () => {
    expect(uToPt(0)).toBe(0);
    expect(uToPt(100)).toBeCloseTo(72, 10);
    expect(uToPt(827)).toBeCloseTo(595.44, 10);
    expect(uToPt(1169)).toBeCloseTo(841.68, 10);
    expect(uToPt(583)).toBeCloseTo(419.76, 10);
  });
});

describe('estimateWidth', () => {
  it('全角 1 文字は文字サイズぶんの幅になる', () => {
    expect(estimateWidth('あ', 8)).toBeCloseTo(FULL_8PT, 10);
    expect(estimateWidth('単位量', 9)).toBeCloseTo(3 * (9 / 72) * 100, 10);
  });

  it('半角英数字・記号・空白は全角の半分になる', () => {
    expect(estimateWidth('A', 8)).toBeCloseTo(FULL_8PT / 2, 10);
    expect(estimateWidth('12.34', 8)).toBeCloseTo((5 * FULL_8PT) / 2, 10);
    expect(estimateWidth(' ', 8)).toBeCloseTo(FULL_8PT / 2, 10);
    expect(estimateWidth('~', 8)).toBeCloseTo(FULL_8PT / 2, 10);
  });

  it('半角カナは半角として数える(U+FF61 と U+FF9F が境界)', () => {
    expect(estimateWidth('ﾊﾞｯﾁ', 8)).toBeCloseTo((4 * FULL_8PT) / 2, 10);
    expect(estimateWidth('｡', 8)).toBeCloseTo(FULL_8PT / 2, 10);
    expect(estimateWidth('ﾟ', 8)).toBeCloseTo(FULL_8PT / 2, 10);
    expect(estimateWidth('｠', 8)).toBeCloseTo(FULL_8PT, 10);
    expect(estimateWidth('ﾠ', 8)).toBeCloseTo(FULL_8PT, 10);
  });

  it('全角と半角の混在は、それぞれの係数を足し合わせる', () => {
    // 全角 2 + 半角 2(k, g)= 3 文字ぶん
    expect(estimateWidth('材料kg', 8)).toBeCloseTo(3 * FULL_8PT, 10);
    // 全角空白(U+3000)は全角
    expect(estimateWidth('　', 8)).toBeCloseTo(FULL_8PT, 10);
    // 半角の直前(U+001F)と直後(U+007F)は半角ではない
    expect(estimateWidth('\u001F', 8)).toBeCloseTo(FULL_8PT, 10);
    expect(estimateWidth('\u007F', 8)).toBeCloseTo(FULL_8PT, 10);
  });

  it('空文字は 0 になる', () => {
    expect(estimateWidth('', 8)).toBe(0);
  });
});

describe('fitText', () => {
  it('見積り幅が枠に収まるときはそのままのサイズと幅を返す', () => {
    // 全角 3 文字 8pt = 33.33.. u
    const result = fitText('単位量', 8, 40, 5);
    expect(result.fontSize).toBe(8);
    expect(result.textWidth).toBeCloseTo(3 * FULL_8PT, 10);
  });

  it('見積り幅がちょうど枠と同じときは縮めない', () => {
    const width = 3 * FULL_8PT;
    expect(fitText('単位量', 8, width, 5).fontSize).toBe(8);
  });

  it('枠より広いときは、枠幅 ÷ 文字幅の比で 1 回だけ縮める', () => {
    // 全角 6 文字 8pt = 66.67 u、枠 50 u → 8 × 50 / 66.67 = 6
    const result = fitText('あいうえおか', 8, 50, 5);
    expect(result.fontSize).toBeCloseTo(6, 10);
    expect(result.textWidth).toBeCloseTo(50, 10);
  });

  it('縮めた後の textWidth は縮めたサイズでの見積り幅になる', () => {
    const result = fitText('あいうえおか', 8, 50, 5);
    expect(result.textWidth).toBeCloseTo(estimateWidth('あいうえおか', result.fontSize), 10);
  });

  it('下限を下回るときは下限で止め、はみ出す', () => {
    // 全角 12 文字 8pt = 133.33 u、枠 50 u → 比例では 3pt だが下限 5pt
    const result = fitText('あいうえおかきくけこさし', 8, 50, 5);
    expect(result.fontSize).toBe(5);
    expect(result.textWidth).toBeCloseTo(12 * (5 / 72) * 100, 10);
    expect(result.textWidth).toBeGreaterThan(50);
  });

  it('元のサイズが下限未満でも、下限を超えて拡大はしない', () => {
    // 元 4pt、下限 5pt、収まらない: max(5, ...) → 5(下限が優先)
    const result = fitText('あいうえおかきくけこ', 4, 10, 5);
    expect(result.fontSize).toBe(5);
  });

  it('空文字は縮めず幅 0 を返す', () => {
    expect(fitText('', 8, 50, 5)).toEqual({ fontSize: 8, textWidth: 0 });
  });

  it('枠の幅が 0 以下のときは縮めず幅 0 を返す', () => {
    expect(fitText('あ', 8, 0, 5)).toEqual({ fontSize: 8, textWidth: 0 });
    expect(fitText('あ', 8, -3, 5)).toEqual({ fontSize: 8, textWidth: 0 });
  });
});
