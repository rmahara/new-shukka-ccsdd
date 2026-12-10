import { describe, expect, it } from 'vitest';
import { checkReflected, isUnchangedFromStored } from '@/domain/master/mix-reflect-check';
import type { MixBinInfo, MixRowStored, ValidMixRow } from '@/domain/master/mix-rows';
import { masterMessages } from '@/domain/master/messages';
import type { DecimalText } from '@/domain/numeric/decimal';
import type { FieldErrors } from '@/domain/result';

const dt = (text: string | null): DecimalText | null => text as DecimalText | null;

// 区分 1 に 2 ビン(桁 0 と 1)、区分 2 に 1 ビン(桁 2)、区分 3 は未使用ビン
const bins: readonly MixBinInfo[] = [
  { binNo: 1, materialKind: 1, weighDecimals: 0, isActive: true },
  { binNo: 2, materialKind: 1, weighDecimals: 1, isActive: true },
  { binNo: 3, materialKind: 2, weighDecimals: 2, isActive: true },
  { binNo: 4, materialKind: 3, weighDecimals: 1, isActive: false },
];

const row = (
  binNo: number,
  inputAmount: string | null,
  ratio: string | null,
  unitAmount: string | null,
): ValidMixRow => ({
  binNo,
  inputAmount: dt(inputAmount),
  ratio: dt(ratio),
  unitAmount: dt(unitAmount),
});

const errorsOf = (result: ReturnType<typeof checkReflected>): FieldErrors | null =>
  !result.ok && result.error.kind === 'validation' ? result.error.fieldErrors : null;

describe('checkReflected', () => {
  it('入力・結果とも全空欄なら反映なしで通る(9.5)', () => {
    const rows = [row(1, null, null, null), row(2, null, null, null)];
    expect(checkReflected(bins, [], rows).ok).toBe(true);
    expect(checkReflected(bins, [], []).ok).toBe(true);
  });

  it('比率なしで入力単位量と配合表単位量が同じなら通る', () => {
    expect(checkReflected(bins, [], [row(3, '12.5', null, '12.5')]).ok).toBe(true);
  });

  it('単位量があるのに配合表単位量が空なら未反映として拒否する(9.4)', () => {
    const result = checkReflected(bins, [], [row(3, '12.5', null, null)]);
    expect(errorsOf(result)).toEqual({ reflect: masterMessages.reflectRequired });
  });

  it('反映した結果と一致すれば通る(按分と桁の丸め)', () => {
    const rows = [row(1, '100', '60', '60'), row(2, null, '40', '40.0')];
    expect(checkReflected(bins, [], rows).ok).toBe(true);
  });

  it('反映後に入力を変更した不一致を拒否する(9.4)', () => {
    const rows = [row(1, '101', '60', '60'), row(2, null, '40', '40.0')];
    expect(errorsOf(checkReflected(bins, [], rows))).toEqual({
      reflect: masterMessages.reflectRequired,
    });
  });

  it('ビンの桁による丸めの差を不一致にする(9.4)', () => {
    // 桁 0 のビン 1 は 33.3 ではなく 33 に丸められる
    const rows = [row(1, '100', '33.3', '33.3'), row(2, null, '66.7', '66.7')];
    expect(checkReflected(bins, [], rows).ok).toBe(false);
  });

  it('最後のビンの桁増え(8.8)を一致として通す', () => {
    // 桁 0 のビン 1 は丸められ、最後のビン 2 は差分で桁が増える
    const rows = [row(1, '100.5', '50', '50'), row(2, null, '50', '50.5')];
    expect(checkReflected(bins, [], rows).ok).toBe(true);
    const rows2 = [row(1, '100.3', '50', '50'), row(2, null, '50', '50.3')];
    expect(checkReflected(bins, [], rows2).ok).toBe(true);
  });

  it('数値として等しい別表記は一致扱いにする', () => {
    const rows = [row(1, '100', '50.0', '50'), row(2, null, '50', '50.00')];
    expect(checkReflected(bins, [], rows).ok).toBe(true);
  });

  it('配合表単位量が反映結果にあるのに送られていなければ不一致', () => {
    const rows = [row(1, '100', '60', '60'), row(2, null, '40', null)];
    expect(checkReflected(bins, [], rows).ok).toBe(false);
  });

  it('反映結果が null なのに配合表単位量が入っていれば不一致', () => {
    expect(checkReflected(bins, [], [row(3, null, null, '1')]).ok).toBe(false);
  });

  it('行がないビンは比率・入力とも null として扱う', () => {
    expect(checkReflected(bins, [], [row(1, '5', null, '5')]).ok).toBe(true);
    expect(checkReflected(bins, [], [row(1, '5', null, null)]).ok).toBe(false);
  });

  it('未使用ビンの行は対象にしない', () => {
    expect(checkReflected(bins, [], [row(4, '5', null, null)]).ok).toBe(true);
  });

  it('applyMix の比率合計エラーをそのまま返す', () => {
    const rows = [row(1, '100', '60', '60'), row(2, null, '30', '30')];
    const result = checkReflected(bins, [], rows);
    expect(errorsOf(result)).toEqual({
      'ratioTotal.1': masterMessages.ratioTotalInvalid(1, '90'),
    });
  });

  describe('保存済みと同一なら一致確認を省く(9.6)', () => {
    const storedRows: readonly MixRowStored[] = [
      { binNo: 3, inputAmount: dt('10'), ratio: null, unitAmount: dt('99') },
    ];
    const same = [row(3, '10.0', null, '99.00')];

    it('保存値が現在の反映結果と一致しなくても通る', () => {
      expect(checkReflected(bins, storedRows, same).ok).toBe(true);
    });

    it('1 つでも変えると一致確認が働く', () => {
      expect(checkReflected(bins, storedRows, [row(3, '11', null, '99')]).ok).toBe(false);
      expect(checkReflected(bins, storedRows, [row(3, '10', '100', '99')]).ok).toBe(false);
      expect(checkReflected(bins, storedRows, [row(3, '10', null, '98')]).ok).toBe(false);
      expect(
        checkReflected(bins, storedRows, [row(3, '10', null, '99'), row(1, null, null, null)]).ok,
      ).toBe(false);
    });
  });
});

describe('isUnchangedFromStored', () => {
  const stored: readonly MixRowStored[] = [
    { binNo: 1, inputAmount: dt('50'), ratio: dt('60'), unitAmount: dt('30') },
    { binNo: 2, inputAmount: null, ratio: null, unitAmount: null },
  ];

  it('全項目が数値として等しければ true(順序・表記は問わない)', () => {
    const rows = [row(2, null, null, null), row(1, '50.0', '60.0', '30.00')];
    expect(isUnchangedFromStored(stored, rows)).toBe(true);
  });

  it('項目が 1 つ違えば false', () => {
    expect(
      isUnchangedFromStored(stored, [row(1, '51', '60', '30'), row(2, null, null, null)]),
    ).toBe(false);
    expect(
      isUnchangedFromStored(stored, [row(1, '50', null, '30'), row(2, null, null, null)]),
    ).toBe(false);
    expect(
      isUnchangedFromStored(stored, [row(1, '50', '60', null), row(2, null, null, null)]),
    ).toBe(false);
  });

  it('保存済みにあって rows にない、またはその逆は false', () => {
    expect(isUnchangedFromStored(stored, [row(1, '50', '60', '30')])).toBe(false);
    expect(isUnchangedFromStored([], [row(1, null, null, null)])).toBe(false);
  });

  it('空の保存済みと空の rows は同一', () => {
    expect(isUnchangedFromStored([], [])).toBe(true);
  });
});
