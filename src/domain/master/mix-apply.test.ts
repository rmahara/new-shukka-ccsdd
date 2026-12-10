import { describe, expect, it } from 'vitest';
import type { DecimalText } from '@/domain/numeric/decimal';
import type { MaterialKind } from '@/domain/master/material-kind';
import { masterMessages } from '@/domain/master/messages';
import { applyMix, type MixApplyBin } from '@/domain/master/mix-apply';

const t = (value: string | null): DecimalText | null => value as DecimalText | null;

/** テスト入力のビン。小数桁はシードのビン定義(細骨材・粗骨材 0、水 1、混和剤 2)に合わせる。 */
const bin = (
  binNo: number,
  materialKind: MaterialKind,
  weighDecimals: number,
  ratio: string | null,
  inputAmount: string | null,
): MixApplyBin => ({
  binNo,
  materialKind,
  weighDecimals,
  ratio: t(ratio),
  inputAmount: t(inputAmount),
});

/** ok の結果を { ビン番号: 配合表単位量 } にして取り出す。 */
function applied(bins: readonly MixApplyBin[]): Record<number, string | null> {
  const result = applyMix(bins);
  if (!result.ok) throw new Error(`ok のはずが失敗: ${JSON.stringify(result.error)}`);
  return Object.fromEntries(result.value);
}

function errorsOf(bins: readonly MixApplyBin[]): Record<string, string> {
  const result = applyMix(bins);
  if (result.ok || result.error.kind !== 'validation') throw new Error('validation エラーのはず');
  return { ...result.error.fieldErrors };
}

describe('applyMix: シード配合の特性化', () => {
  it('A04163: 細骨材 843 を 40/35/25 → 337/295/211、粗骨材 984 を 55/45 → 541/443', () => {
    const out = applied([
      bin(8, 1, 0, null, '302'),
      bin(7, 3, 1, null, '172.0'),
      bin(4, 4, 0, '40', '843'),
      bin(5, 4, 0, '35', null),
      bin(6, 4, 0, '25', null),
      bin(1, 5, 0, '55', '984'),
      bin(2, 5, 0, '45', null),
      bin(11, 6, 2, null, '3.02'),
      bin(12, 6, 2, null, '1.51'),
    ]);
    expect(out).toEqual({
      8: '302',
      7: '172.0',
      4: '337',
      5: '295',
      6: '211',
      1: '541',
      2: '443',
      11: '3.02',
      12: '1.51',
    });
  });

  it('A05301: 粗骨材 1 ビンで比率なしはそのまま、細骨材 840 を 60/40 → 504/336', () => {
    const out = applied([
      bin(4, 4, 0, '60', '840'),
      bin(6, 4, 0, '40', null),
      bin(1, 5, 0, null, '940'),
    ]);
    expect(out).toEqual({ 4: '504', 6: '336', 1: '940' });
  });

  it('B02418: 混和材のみの区分は比率なしでそのまま、細骨材 780 を 55/45 → 429/351', () => {
    const out = applied([
      bin(9, 2, 0, null, '30'),
      bin(4, 4, 0, '55', '780'),
      bin(5, 4, 0, '45', null),
      bin(2, 5, 0, null, '960'),
    ]);
    expect(out).toEqual({ 9: '30', 4: '429', 5: '351', 2: '960' });
  });

  it('A02418: 比率がすべて null の区分は、ビンごとの手入力をそのまま返す', () => {
    const out = applied([
      bin(4, 4, 0, null, '330'),
      bin(5, 4, 0, null, '290'),
      bin(6, 4, 0, null, '200'),
      bin(1, 5, 0, null, '600'),
      bin(3, 5, 0, null, '320'),
    ]);
    expect(out).toEqual({ 4: '330', 5: '290', 6: '200', 1: '600', 3: '320' });
  });

  it('A01808: 比率なしの細骨材 500/380 は完全手入力、粗骨材 1010 を 60/40 → 606/404', () => {
    const out = applied([
      bin(5, 4, 0, null, '500'),
      bin(6, 4, 0, null, '380'),
      bin(2, 5, 0, '60', '1010'),
      bin(3, 5, 0, '40', null),
    ]);
    expect(out).toEqual({ 5: '500', 6: '380', 2: '606', 3: '404' });
  });
});

describe('applyMix: 反映の規則', () => {
  it('8.2: 全ビンの入力単位量が空欄なら、エラーにせず全ビン null', () => {
    const out = applied([
      bin(4, 4, 0, '60', null),
      bin(5, 4, 0, '40', null),
      bin(1, 5, 0, null, null),
    ]);
    expect(out).toEqual({ 4: null, 5: null, 1: null });
  });

  it('ビンが 0 件なら空の結果の ok', () => {
    expect(applied([])).toEqual({});
  });

  it('8.4: 比率あり区分の入力単位量がすべて空欄なら、全ビン null で比率合計は見ない', () => {
    const out = applied([
      bin(4, 4, 0, '60', null),
      bin(5, 4, 0, '30', null),
      bin(1, 5, 0, null, '940'),
    ]);
    expect(out).toEqual({ 4: null, 5: null, 1: '940' });
  });

  it('8.5: 比率合計が 100 でなければ、区分番号のキーで区分名と合計を示す', () => {
    const errors = errorsOf([bin(4, 4, 0, '60', '840'), bin(5, 4, 0, '30', null)]);
    expect(errors).toEqual({ 'ratioTotal.4': masterMessages.ratioTotalInvalid(4, '90') });
    expect(errors['ratioTotal.4']).toContain('細骨材');
  });

  it('8.5: 比率が空欄のビンは 0 として合計する', () => {
    const errors = errorsOf([
      bin(4, 4, 0, '60', '840'),
      bin(5, 4, 0, null, null),
      bin(6, 4, 0, '30', null),
    ]);
    expect(errors['ratioTotal.4']).toBe(masterMessages.ratioTotalInvalid(4, '90'));
  });

  it('8.5: 複数区分が不正なら全区分のエラーを返し、正しい区分のエラーは含めない', () => {
    const errors = errorsOf([
      bin(1, 5, 0, '50', '984'),
      bin(2, 5, 0, '40', null),
      bin(4, 4, 0, '60', '843'),
      bin(5, 4, 0, '40', null),
      bin(9, 2, 0, '70', '30'),
    ]);
    expect(errors).toEqual({
      'ratioTotal.5': masterMessages.ratioTotalInvalid(5, '90'),
      'ratioTotal.2': masterMessages.ratioTotalInvalid(2, '70'),
    });
  });

  it('8.5: 区分は 1〜6 の順に検査する(エラーのキーの並びが区分番号順)', () => {
    const errors = errorsOf([
      bin(1, 5, 0, '10', '100'),
      bin(9, 2, 0, '10', '100'),
      bin(4, 4, 0, '10', '100'),
    ]);
    expect(Object.keys(errors)).toEqual(['ratioTotal.2', 'ratioTotal.4', 'ratioTotal.5']);
  });

  it('8.7: 比率あり区分に比率なしビンの入力単位量が混在すると、総量に含め、そのビンは null', () => {
    const out = applied([
      bin(4, 4, 0, '50', '400'),
      bin(5, 4, 0, '50', null),
      bin(6, 4, 0, null, '200'),
    ]);
    // 総量 600 → 300/300、比率なしの 6 番は null
    expect(out).toEqual({ 4: '300', 5: '300', 6: null });
  });

  it('8.8: 総量 100.3 を 50:50 → 最後のビンが小数桁を超えて 50.2 と 50.1', () => {
    const out = applied([bin(4, 4, 1, '50', '100.3'), bin(5, 4, 1, '50', null)]);
    expect(out).toEqual({ 4: '50.2', 5: '50.1' });
  });

  it('8.8: ビンの小数桁 0 でも、最後のビンは実際の小数桁で出す(100.3 → 50 と 50.3)', () => {
    const out = applied([bin(4, 4, 0, '50', '100.3'), bin(5, 4, 0, '50', null)]);
    expect(out).toEqual({ 4: '50', 5: '50.3' });
  });

  it('端数は最後のビンで調整される(100 を 3 等分 → 33/33/34)', () => {
    const out = applied([
      bin(4, 4, 0, '33.3', '100'),
      bin(5, 4, 0, '33.3', null),
      bin(6, 4, 0, '33.4', null),
    ]);
    expect(out).toEqual({ 4: '33', 5: '33', 6: '34' });
  });

  it('丸めたビンは固定桁の文字列(小数桁 1 で 10 → 10.0)', () => {
    const out = applied([bin(7, 3, 1, '50', '20'), bin(8, 3, 1, '50', null)]);
    expect(out).toEqual({ 7: '10.0', 8: '10.0' });
  });

  it('四捨五入は 0 から遠ざかる(0.5 → 1)', () => {
    const out = applied([bin(4, 4, 0, '50', '1'), bin(5, 4, 0, '50', null)]);
    expect(out).toEqual({ 4: '1', 5: '0' });
  });

  it('割当はビン番号順で、入力の並び順に依存しない', () => {
    const out = applied([
      bin(6, 4, 0, '25', null),
      bin(4, 4, 0, '40', '843'),
      bin(5, 4, 0, '35', null),
    ]);
    expect(out).toEqual({ 4: '337', 5: '295', 6: '211' });
  });

  it('比率 0 は比率なし扱い(入力単位量をそのまま返す)', () => {
    const out = applied([bin(4, 4, 0, '0', '300'), bin(5, 4, 0, null, '200')]);
    expect(out).toEqual({ 4: '300', 5: '200' });
  });

  it('比率 0 のビンが混在しても、0 より大きい比率だけで合計し、0 のビンは null', () => {
    const out = applied([
      bin(4, 4, 0, '60', '500'),
      bin(5, 4, 0, '40', null),
      bin(6, 4, 0, '0', null),
    ]);
    expect(out).toEqual({ 4: '300', 5: '200', 6: null });
  });

  it('負の比率は比率なし扱い', () => {
    const out = applied([bin(4, 4, 0, '-10', '300')]);
    expect(out).toEqual({ 4: '300' });
  });

  it('ok のとき全 binNo がキーに含まれる', () => {
    const bins = [bin(4, 4, 0, '50', '100'), bin(5, 4, 0, '50', null), bin(1, 5, 0, null, null)];
    const result = applyMix(bins);
    expect(result.ok).toBe(true);
    if (result.ok) expect([...result.value.keys()].sort()).toEqual(['1', '4', '5'].map(Number));
  });
});
