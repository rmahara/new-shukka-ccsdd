import { describe, expect, it } from 'vitest';
import {
  validateMixRows,
  type MixBinInfo,
  type MixRowInput,
  type MixRowStored,
} from '@/domain/master/mix-rows';
import { applyMix } from '@/domain/master/mix-apply';
import type { DecimalText } from '@/domain/numeric/decimal';
import type { FieldErrors } from '@/domain/result';

const dt = (text: string): DecimalText => text as DecimalText;

const bins: readonly MixBinInfo[] = [
  { binNo: 1, materialKind: 1, weighDecimals: 0, isActive: true },
  { binNo: 2, materialKind: 2, weighDecimals: 2, isActive: true },
  { binNo: 3, materialKind: 3, weighDecimals: 1, isActive: false },
];

const row = (binNo: number, patch: Partial<MixRowInput> = {}): MixRowInput => ({
  binNo,
  inputAmount: '',
  ratio: '',
  unitAmount: '',
  ...patch,
});

const stored = (binNo: number, patch: Partial<MixRowStored> = {}): MixRowStored => ({
  binNo,
  inputAmount: null,
  ratio: null,
  unitAmount: null,
  ...patch,
});

const errorsOf = (
  rows: readonly MixRowInput[],
  storedRows: readonly MixRowStored[] = [],
): FieldErrors | null => {
  const result = validateMixRows(bins, storedRows, rows);
  if (result.ok) return null;
  if (result.error.kind !== 'validation') throw new Error('validation 以外のエラー');
  return result.error.fieldErrors;
};

describe('validateMixRows 単位量(7.3)', () => {
  it('整数 5 桁は受け付け、6 桁は誤り(キーはビン番号と項目)', () => {
    expect(errorsOf([row(1, { inputAmount: '99999' })])).toBeNull();
    expect(errorsOf([row(1, { inputAmount: '100000' })])).toEqual({
      '1.inputAmount': expect.stringContaining('整数'),
    });
  });

  it('小数はビンの小数桁以内。超えると誤り', () => {
    expect(errorsOf([row(2, { inputAmount: '12.34' })])).toBeNull();
    expect(errorsOf([row(2, { inputAmount: '12.345' })])).toHaveProperty(['2.inputAmount']);
    expect(errorsOf([row(1, { inputAmount: '1.5' })])).toHaveProperty(['1.inputAmount']);
  });

  it('保存値と同じ文字列なら表示桁までの小数を許容し、変更したら不可', () => {
    const storedRows = [stored(2, { inputAmount: dt('12.345') })];
    expect(errorsOf([row(2, { inputAmount: '12.345' })], storedRows)).toBeNull();
    expect(errorsOf([row(2, { inputAmount: '12.3451' })], storedRows)).toHaveProperty([
      '2.inputAmount',
    ]);
    expect(errorsOf([row(2, { inputAmount: '12.346' })], storedRows)).toHaveProperty([
      '2.inputAmount',
    ]);
  });

  it('保存値の許容は他のビン・他の項目には及ばない', () => {
    const storedRows = [stored(2, { inputAmount: dt('12.345') })];
    expect(errorsOf([row(2, { unitAmount: '12.34567' })], storedRows)).toHaveProperty([
      '2.unitAmount',
    ]);
    expect(errorsOf([row(1, { inputAmount: '12.345' })], storedRows)).toHaveProperty([
      '1.inputAmount',
    ]);
  });
});

describe('validateMixRows 配合表単位量(形式のみ。8.8)', () => {
  it('ビンの小数桁を超えても、小数 4 桁までは受け付ける', () => {
    expect(errorsOf([row(1, { unitAmount: '5.12' })])).toBeNull();
    expect(errorsOf([row(2, { unitAmount: '50.1234' })])).toBeNull();
  });

  it('小数 5 桁と整数 6 桁は拒否する', () => {
    expect(errorsOf([row(2, { unitAmount: '1.12345' })])).toHaveProperty(['2.unitAmount']);
    expect(errorsOf([row(2, { unitAmount: '100000' })])).toHaveProperty(['2.unitAmount']);
  });

  it('保存値のままなら、その表示桁(5 桁でも)まで許容し、変えたら不可', () => {
    const storedRows = [stored(2, { unitAmount: dt('50.12345') })];
    expect(errorsOf([row(2, { unitAmount: '50.12345' })], storedRows)).toBeNull();
    expect(errorsOf([row(2, { unitAmount: '50.12346' })], storedRows)).toHaveProperty([
      '2.unitAmount',
    ]);
  });

  it('applyMix の実出力(最後のビンが桁を超える)をそのまま通す', () => {
    const applied = applyMix([
      { binNo: 1, materialKind: 1, weighDecimals: 2, ratio: dt('50'), inputAmount: dt('10.25') },
      { binNo: 2, materialKind: 1, weighDecimals: 0, ratio: dt('50'), inputAmount: null },
    ]);
    if (!applied.ok) throw new Error('applyMix が失敗');
    const unit = (binNo: number): string => applied.value.get(binNo) ?? '';
    expect(unit(2)).toBe('5.12');
    const customBins: readonly MixBinInfo[] = [
      { binNo: 1, materialKind: 1, weighDecimals: 2, isActive: true },
      { binNo: 2, materialKind: 1, weighDecimals: 0, isActive: true },
    ];
    const result = validateMixRows(
      customBins,
      [],
      [
        row(1, { inputAmount: '10.25', ratio: '50', unitAmount: unit(1) }),
        row(2, { ratio: '50', unitAmount: unit(2) }),
      ],
    );
    expect(result.ok).toBe(true);
  });
});

describe('validateMixRows 比率(7.4)', () => {
  it.each([
    ['0.1', true],
    ['100', true],
    ['45.5', true],
    ['0', false],
    ['0.0', false],
    ['100.1', false],
    ['101', false],
    ['12.25', false],
    ['abc', false],
    ['-1', false],
  ])('比率 %s の受理は %s', (ratio, accepted) => {
    const errors = errorsOf([row(1, { ratio })]);
    if (accepted) expect(errors).toBeNull();
    else expect(errors).toHaveProperty(['1.ratio']);
  });

  it('空欄は受け付ける', () => {
    expect(errorsOf([row(1, { ratio: '' })])).toBeNull();
  });
});

describe('validateMixRows 結果の形(7.5)', () => {
  it('空欄は null、値は文字列のまま返す', () => {
    const result = validateMixRows(
      bins,
      [],
      [row(1, { inputAmount: '843', ratio: '40.5' }), row(2)],
    );
    expect(result).toEqual({
      ok: true,
      value: [
        { binNo: 1, inputAmount: '843', ratio: '40.5', unitAmount: null },
        { binNo: 2, inputAmount: null, ratio: null, unitAmount: null },
      ],
    });
  });

  it('誤りが複数あれば、ビンと項目ごとにすべて返す', () => {
    const errors = errorsOf([
      row(1, { inputAmount: '100000', ratio: '0' }),
      row(2, { inputAmount: '1.234', unitAmount: '1.23456', ratio: '5' }),
    ]);
    expect(Object.keys(errors ?? {}).sort()).toEqual([
      '1.inputAmount',
      '1.ratio',
      '2.inputAmount',
      '2.unitAmount',
    ]);
  });

  it('1 つの項目の誤りが他の項目の検査を妨げない', () => {
    const errors = errorsOf([row(1, { ratio: '200', inputAmount: '5' })]);
    expect(Object.keys(errors ?? {})).toEqual(['1.ratio']);
  });
});

describe('validateMixRows 使用中でないビン・不明なビン', () => {
  it('未使用ビンの行は誤った値でも検査せず、結果にも含めない', () => {
    const result = validateMixRows(
      bins,
      [],
      [
        row(1, { inputAmount: '10' }),
        row(3, { inputAmount: 'xyz', ratio: '999', unitAmount: '1.2345' }),
      ],
    );
    expect(result).toEqual({
      ok: true,
      value: [{ binNo: 1, inputAmount: '10', ratio: null, unitAmount: null }],
    });
  });

  it('ビン一覧にないビン番号の行は、ビン番号をキーにした誤りにする', () => {
    expect(errorsOf([row(9, { inputAmount: '1' })])).toHaveProperty(['9.binNo']);
  });

  it('同じビン番号の行が重複していれば誤りにする', () => {
    expect(errorsOf([row(1), row(1)])).toHaveProperty(['1.binNo']);
  });

  it('行が空なら空の結果を返す', () => {
    expect(validateMixRows(bins, [], [])).toEqual({ ok: true, value: [] });
  });
});
