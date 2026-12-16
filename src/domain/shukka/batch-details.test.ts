import { describe, expect, it } from 'vitest';
import type { FieldErrors } from '@/domain/result';
import { shukkaMessages } from './messages';
import {
  allowsSurfaceWater,
  detailDisplayDigits,
  validateBatchDetails,
  type BatchDetailBin,
  type BatchDetailInput,
  type BatchDetailStored,
} from './batch-details';

const bin = (
  binNo: number,
  materialKind: BatchDetailBin['materialKind'],
  weighDecimals = 1,
): BatchDetailBin => ({ binNo, weighDecimals, materialKind, label: `ビン${binNo}` });

const BINS: readonly BatchDetailBin[] = [bin(1, 1, 0), bin(2, 4, 1), bin(3, 5, 2), bin(4, 6, 3)];

const row = (
  binNo: number,
  setValue = '',
  measuredValue = '',
  surfaceWaterRate = '',
): BatchDetailInput => ({
  binNo,
  setValue,
  measuredValue,
  surfaceWaterRate,
});

const run = (
  inputs: readonly BatchDetailInput[],
  stored: readonly BatchDetailStored[] = [],
  bins: readonly BatchDetailBin[] = BINS,
) => validateBatchDetails(bins, stored, inputs);

const errorsOf = (
  inputs: readonly BatchDetailInput[],
  stored: readonly BatchDetailStored[] = [],
): FieldErrors | null => {
  const result = run(inputs, stored);
  if (result.ok) return null;
  if (result.error.kind !== 'validation') throw new Error('validation 以外のエラー');
  return result.error.fieldErrors;
};

describe('allowsSurfaceWater(8.7)', () => {
  it('細骨材(4)と粗骨材(5)だけ true', () => {
    expect([1, 2, 3, 4, 5, 6].map((k) => allowsSurfaceWater(k as 1 | 2 | 3 | 4 | 5 | 6))).toEqual([
      false,
      false,
      false,
      true,
      true,
      false,
    ]);
  });
});

describe('validateBatchDetails: 設定値と計量値(8.2, 8.3)', () => {
  it('両方入力は保存対象に入り、文字列のまま保持する', () => {
    const result = run([row(1, '100', '99'), row(2, '50.0', '49.5')]);
    expect(result).toEqual({
      ok: true,
      value: [
        { binNo: 1, setValue: '100', measuredValue: '99', surfaceWaterRate: null },
        { binNo: 2, setValue: '50.0', measuredValue: '49.5', surfaceWaterRate: null },
      ],
    });
  });

  it('両方空のビンは保存対象に含めない', () => {
    const result = run([row(1, '100', '99'), row(2)]);
    expect(result.ok && result.value.map((v) => v.binNo)).toEqual([1]);
  });

  it('設定値だけ入力なら計量値側にエラー', () => {
    expect(errorsOf([row(1, '100', '')])).toEqual({
      '1.measuredValue': shukkaMessages.weighRequired,
    });
  });

  it('計量値だけ入力なら設定値側にエラー', () => {
    expect(errorsOf([row(1, '', '99')])).toEqual({ '1.setValue': shukkaMessages.settingRequired });
  });

  it('空白だけの値は空欄として扱う', () => {
    expect(errorsOf([row(1, '  ', '99')])).toEqual({
      '1.setValue': shukkaMessages.settingRequired,
    });
  });

  it('複数ビンの誤りを項目別に全件返す', () => {
    expect(errorsOf([row(1, '1', ''), row(2, '', '2')])).toEqual({
      '1.measuredValue': shukkaMessages.weighRequired,
      '2.setValue': shukkaMessages.settingRequired,
    });
  });
});

describe('validateBatchDetails: 桁の上限(8.4, 8.5)', () => {
  it('整数 5 桁は受け付け、6 桁はエラー', () => {
    expect(run([row(1, '99999', '99999')]).ok).toBe(true);
    expect(errorsOf([row(1, '100000', '1')])).toHaveProperty(['1.setValue']);
    expect(errorsOf([row(1, '1', '100000')])).toHaveProperty(['1.measuredValue']);
  });

  it('小数はビンの桁まで。超えたらエラー', () => {
    expect(run([row(2, '1.5', '1.5')]).ok).toBe(true);
    expect(errorsOf([row(2, '1.55', '1.5')])).toHaveProperty(['2.setValue']);
    expect(errorsOf([row(2, '1.5', '1.55')])).toHaveProperty(['2.measuredValue']);
    expect(errorsOf([row(1, '1.5', '1')])).toHaveProperty(['1.setValue']);
  });

  it('数値でない入力・負数・全角はエラー', () => {
    expect(errorsOf([row(1, 'abc', '1')])).toHaveProperty(['1.setValue']);
    expect(errorsOf([row(1, '-1', '1')])).toHaveProperty(['1.setValue']);
    expect(errorsOf([row(1, '１', '1')])).toHaveProperty(['1.setValue']);
  });

  it('桁の誤りはそのビンだけに出て、他のビンの結果に影響しない', () => {
    const errors = errorsOf([row(1, '1', '1'), row(2, '1.55', '1.5')]);
    expect(Object.keys(errors ?? {})).toEqual(['2.setValue']);
  });
});

describe('validateBatchDetails: 表示したまま変えていない値(8.13)', () => {
  const stored: BatchDetailStored[] = [
    { binNo: 2, setValue: '1.234', measuredValue: '2.345', surfaceWaterRate: '' },
  ];

  it('保存値と同じ文字列なら保存値の桁まで許す', () => {
    const result = run([row(2, '1.234', '2.345')], stored);
    expect(result).toEqual({
      ok: true,
      value: [{ binNo: 2, setValue: '1.234', measuredValue: '2.345', surfaceWaterRate: null }],
    });
  });

  it('保存値と違う文字列は、ビンの桁を超えるとエラー', () => {
    expect(errorsOf([row(2, '1.2345', '2.345')], stored)).toEqual({
      '2.setValue': expect.any(String),
    });
  });

  it('他のビンの保存値の桁は許さない', () => {
    expect(errorsOf([row(3, '1.234', '1')], stored)).toHaveProperty(['3.setValue']);
  });

  it('設定値と計量値は別々に判定する', () => {
    expect(errorsOf([row(2, '1.234', '2.3456')], stored)).toEqual({
      '2.measuredValue': expect.any(String),
    });
  });
});

describe('validateBatchDetails: 表面水率(8.6, 8.7)', () => {
  it('骨材のビンでは空欄可。入力すると保存値に入る', () => {
    expect(run([row(2, '1', '1', '')])).toMatchObject({
      ok: true,
      value: [{ surfaceWaterRate: null }],
    });
    expect(run([row(3, '1', '1', '99.9')])).toMatchObject({
      ok: true,
      value: [{ surfaceWaterRate: '99.9' }],
    });
  });

  it('整数 3 桁・小数 2 桁はエラー', () => {
    expect(errorsOf([row(2, '1', '1', '100.0')])).toHaveProperty(['2.surfaceWaterRate']);
    expect(errorsOf([row(2, '1', '1', '1.25')])).toHaveProperty(['2.surfaceWaterRate']);
  });

  it('骨材以外のビンへの入力はエラー', () => {
    expect(errorsOf([row(1, '1', '1', '2')])).toEqual({
      '1.surfaceWaterRate': shukkaMessages.surfaceWaterNotAggregate,
    });
    expect(errorsOf([row(4, '1', '1', '2')])).toEqual({
      '4.surfaceWaterRate': shukkaMessages.surfaceWaterNotAggregate,
    });
  });

  it('設定値と計量値が空で表面水率だけならエラー', () => {
    expect(errorsOf([row(2, '', '', '1.5'), row(3, '1', '1')])).toEqual({
      '2.surfaceWaterRate': shukkaMessages.surfaceWaterOnly,
    });
  });

  it('設定値だけ空で表面水率があるときは設定値側のエラーのみ', () => {
    expect(errorsOf([row(2, '', '1', '1.5')])).toEqual({
      '2.setValue': shukkaMessages.settingRequired,
    });
  });
});

describe('validateBatchDetails: 全ビン空欄(8.8)と対象外の行', () => {
  it('すべて空欄なら rows にエラー', () => {
    expect(errorsOf([row(1), row(2), row(3), row(4)])).toEqual({
      rows: shukkaMessages.allBinsBlank,
    });
  });

  it('行が 1 つもなくても rows にエラー', () => {
    expect(errorsOf([])).toEqual({ rows: shukkaMessages.allBinsBlank });
  });

  it('表面水率だけの入力は、その誤りだけを返し rows は付けない', () => {
    expect(errorsOf([row(2, '', '', '1')])).toEqual({
      '2.surfaceWaterRate': shukkaMessages.surfaceWaterOnly,
    });
  });

  it('表示しているビンにない・重複したビン番号は <binNo>.binNo の誤り', () => {
    expect(errorsOf([row(1, '1', '1'), row(9, '1', '1')])).toEqual({
      '9.binNo': expect.any(String),
    });
    expect(errorsOf([row(1, '1', '1'), row(1, '1', '1')])).toEqual({
      '1.binNo': expect.any(String),
    });
  });
});

describe('detailDisplayDigits(8.13)', () => {
  it('ビンの桁と保存値の桁の大きいほう', () => {
    expect(detailDisplayDigits(bin(2, 4, 1), '1.234')).toBe(3);
    expect(detailDisplayDigits(bin(2, 4, 3), '1.2')).toBe(3);
  });

  it('保存値がなければビンの桁', () => {
    expect(detailDisplayDigits(bin(2, 4, 2), '')).toBe(2);
  });
});
