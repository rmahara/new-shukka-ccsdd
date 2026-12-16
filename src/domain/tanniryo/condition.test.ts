import { describe, expect, it } from 'vitest';
import type { DecimalText } from '@/domain/numeric/decimal';
import {
  conditionToRaw,
  conditionToSearchParams,
  parseCondition,
  rawToSearchParams,
  searchParamsToRaw,
  validateCondition,
  validateJudgeSettings,
  type RawCondition,
} from './condition';
import { tanniryoMessages } from './messages';

const validRaw: RawCondition = {
  shipDateFrom: '2026-12-01',
  shipDateTo: '2026-12-31',
  shipNoFrom: '',
  shipNoTo: '',
  kijun1: '0.5',
  kijun2: '1',
  kijun3: '1.5',
  kijun4: '0',
  kijun5: '100',
  kijun6: '2.25',
  gosaDigits: '1',
  showKijun: true,
};

const errorsOf = (raw: RawCondition) => {
  const result = validateCondition(raw);
  if (result.ok) throw new Error('誤りが返るはずです');
  return result.errors;
};

describe('validateCondition(正しい条件)', () => {
  it('正しい入力は条件になる(基準は文字列のまま、差の桁は数値)', () => {
    const result = validateCondition(validRaw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.kijunByKind).toEqual({
      1: '0.5',
      2: '1',
      3: '1.5',
      4: '0',
      5: '100',
      6: '2.25',
    });
    expect(result.value.gosaDigits).toBe(1);
    expect(result.value.showKijun).toBe(true);
    expect(result.value.shipNoFrom).toBe('');
  });
  it('入力を変更しない', () => {
    const copy = { ...validRaw };
    validateCondition(validRaw);
    expect(validRaw).toEqual(copy);
  });
});

describe('出荷No の形式(1.6、1.7)', () => {
  it.each(['', '002', '002-01', '002-01-03', '002-001', '002-001-001', '999-99-999'])(
    '正しい: "%s"',
    (text) => {
      expect(validateCondition({ ...validRaw, shipNoFrom: text, shipNoTo: text }).ok).toBe(true);
    },
  );
  it.each([
    '2',
    '02',
    '0002',
    '002-1',
    '002-0001',
    '002-01-03-04',
    '002_01',
    'abc',
    '002-',
    '-01',
    ' 002',
    '002 ',
    '００２',
    '002-01-',
  ])('誤り: "%s" は形式の誤り', (text) => {
    const errors = errorsOf({ ...validRaw, shipNoFrom: text });
    expect(errors.shipNoFrom).toBe(tanniryoMessages.shipNoFormat);
    expect(errors.shipNoTo).toBeUndefined();
    const errorsTo = errorsOf({ ...validRaw, shipNoTo: text });
    expect(errorsTo.shipNoTo).toBe(tanniryoMessages.shipNoFormat);
  });
});

describe('出荷No の範囲(1.9)', () => {
  it('開始が終了より大きいと開始の項目に範囲の誤り', () => {
    const errors = errorsOf({ ...validRaw, shipNoFrom: '003', shipNoTo: '002' });
    expect(errors.shipNoFrom).toBe(tanniryoMessages.shipNoRange);
    expect(errors.shipNoTo).toBeUndefined();
  });
  it('同じ値・開始が小さい値は正しい', () => {
    expect(validateCondition({ ...validRaw, shipNoFrom: '002', shipNoTo: '002' }).ok).toBe(true);
    expect(validateCondition({ ...validRaw, shipNoFrom: '001', shipNoTo: '002' }).ok).toBe(true);
  });
  it('桁数が違うときは短い方の桁数まで比べる', () => {
    expect(validateCondition({ ...validRaw, shipNoFrom: '002-05', shipNoTo: '002' }).ok).toBe(true);
    const errors = errorsOf({ ...validRaw, shipNoFrom: '003-01', shipNoTo: '002' });
    expect(errors.shipNoFrom).toBe(tanniryoMessages.shipNoRange);
  });
  it('片方だけ指定なら範囲の誤りにならない', () => {
    expect(validateCondition({ ...validRaw, shipNoFrom: '999' }).ok).toBe(true);
    expect(validateCondition({ ...validRaw, shipNoTo: '000' }).ok).toBe(true);
  });
  it('形式が誤りの側があるときは範囲の誤りを重ねない', () => {
    const errors = errorsOf({ ...validRaw, shipNoFrom: '9', shipNoTo: '002' });
    expect(errors.shipNoFrom).toBe(tanniryoMessages.shipNoFormat);
  });
});

describe('出荷日(1.8)', () => {
  it('開始 = 終了は正しい', () => {
    expect(
      validateCondition({ ...validRaw, shipDateFrom: '2026-12-01', shipDateTo: '2026-12-01' }).ok,
    ).toBe(true);
  });
  it('開始が終了より後なら開始の項目に範囲の誤り', () => {
    const errors = errorsOf({ ...validRaw, shipDateFrom: '2026-12-02', shipDateTo: '2026-12-01' });
    expect(errors.shipDateFrom).toBe(tanniryoMessages.shipDateRange);
    expect(errors.shipDateTo).toBeUndefined();
  });
  it.each(['', '2026/12/01', '2026-13-01', '2026-02-30', '20261201', 'abc', '2026-12-01 '])(
    '形式の誤り: "%s"',
    (text) => {
      const errors = errorsOf({ ...validRaw, shipDateFrom: text });
      expect(errors.shipDateFrom).toBe(tanniryoMessages.shipDateFormat);
      expect(errors.shipDateTo).toBeUndefined();
      const errorsTo = errorsOf({ ...validRaw, shipDateTo: text });
      expect(errorsTo.shipDateTo).toBe(tanniryoMessages.shipDateFormat);
    },
  );
});

describe('判定基準(1.10)', () => {
  it.each(['0', '0.0', '0.5', '10', '12345678901234567890', '1.123456789'])(
    '正しい: "%s"(上限なし・小数可)',
    (text) => {
      expect(validateCondition({ ...validRaw, kijun3: text }).ok).toBe(true);
    },
  );
  it.each([
    '-1',
    '-0',
    '-0.5',
    '+1',
    '1,000',
    '1e3',
    '1E3',
    '',
    ' ',
    ' 1',
    '1 ',
    '.5',
    '5.',
    '１',
    'abc',
  ])('誤り: "%s"', (text) => {
    const errors = errorsOf({ ...validRaw, kijun4: text });
    expect(errors.kijun4).toBe(tanniryoMessages.kijunInvalid(4));
    expect(errors.kijun4).toContain('細骨材');
    expect(Object.keys(errors)).toEqual(['kijun4']);
  });
  it('区分ごとに別の項目キーと区分名の文言になる', () => {
    const errors = errorsOf({
      ...validRaw,
      kijun1: 'x',
      kijun2: 'x',
      kijun3: 'x',
      kijun4: 'x',
      kijun5: 'x',
      kijun6: 'x',
    });
    expect(errors.kijun1).toBe(tanniryoMessages.kijunInvalid(1));
    expect(errors.kijun2).toBe(tanniryoMessages.kijunInvalid(2));
    expect(errors.kijun3).toBe(tanniryoMessages.kijunInvalid(3));
    expect(errors.kijun5).toBe(tanniryoMessages.kijunInvalid(5));
    expect(errors.kijun6).toBe(tanniryoMessages.kijunInvalid(6));
  });
});

describe('差の桁(1.11)', () => {
  it.each(['0', '1', '2'])('正しい: "%s"', (text) => {
    const result = validateCondition({ ...validRaw, gosaDigits: text });
    expect(result.ok && result.value.gosaDigits).toBe(Number(text));
  });
  it.each(['3', '-1', '', ' ', '01', '1.0', '+1', '１', 'a'])('誤り: "%s"', (text) => {
    const errors = errorsOf({ ...validRaw, gosaDigits: text });
    expect(errors.gosaDigits).toBe(tanniryoMessages.gosaDigitsInvalid);
  });
});

describe('複数の誤りが同時に返る(1.12)', () => {
  it('すべての項目の誤りを項目ごとに返す', () => {
    const errors = errorsOf({
      ...validRaw,
      shipDateFrom: 'x',
      shipDateTo: 'y',
      shipNoFrom: '1',
      shipNoTo: '2',
      kijun1: '-1',
      kijun6: '1e3',
      gosaDigits: '9',
    });
    expect(Object.keys(errors).sort()).toEqual(
      [
        'gosaDigits',
        'kijun1',
        'kijun6',
        'shipDateFrom',
        'shipDateTo',
        'shipNoFrom',
        'shipNoTo',
      ].sort(),
    );
  });
  it('日付の範囲の誤りと基準の誤りが同時に返る', () => {
    const errors = errorsOf({
      ...validRaw,
      shipDateFrom: '2026-12-31',
      shipDateTo: '2026-12-01',
      shipNoFrom: '003',
      shipNoTo: '001',
      kijun2: '-5',
    });
    expect(errors.shipDateFrom).toBe(tanniryoMessages.shipDateRange);
    expect(errors.shipNoFrom).toBe(tanniryoMessages.shipNoRange);
    expect(errors.kijun2).toBe(tanniryoMessages.kijunInvalid(2));
  });
});

describe('validateJudgeSettings(保存の入口)', () => {
  it('基準 6 区分と差の桁だけを検証して設定値にする', () => {
    const result = validateJudgeSettings(validRaw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.gosaDigits).toBe(1);
    expect(result.value.kijunByKind[6]).toBe('2.25' as DecimalText);
  });
  it('出荷日・出荷No が誤りでも、基準と桁が正しければ成功する', () => {
    const raw: RawCondition = { ...validRaw, shipDateFrom: 'bad', shipNoFrom: 'bad' };
    const result = validateJudgeSettings(raw);
    expect(result.ok).toBe(true);
  });
  it('差の桁が正しく、基準 1 区分だけ誤りなら失敗し、その項目だけに誤りを返す', () => {
    const raw: RawCondition = { ...validRaw, kijun5: '-1', gosaDigits: '2' };
    const result = validateJudgeSettings(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual({ kijun5: tanniryoMessages.kijunInvalid(5) });
  });
  it('差の桁が正しく、基準の複数区分が誤りなら失敗し、誤りの区分だけに誤りを返す', () => {
    const raw: RawCondition = {
      ...validRaw,
      kijun1: 'x',
      kijun4: '1e3',
      kijun6: '',
      gosaDigits: '0',
    };
    const result = validateJudgeSettings(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual({
      kijun1: tanniryoMessages.kijunInvalid(1),
      kijun4: tanniryoMessages.kijunInvalid(4),
      kijun6: tanniryoMessages.kijunInvalid(6),
    });
  });
  it('差の桁が正しく、基準が誤りのときは validateCondition も失敗する', () => {
    const raw: RawCondition = { ...validRaw, kijun2: '-1' };
    const result = validateCondition(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual({ kijun2: tanniryoMessages.kijunInvalid(2) });
  });
  it('基準と桁の誤りだけを返す', () => {
    const raw: RawCondition = { ...validRaw, shipDateFrom: 'bad', kijun3: '-1', gosaDigits: '5' };
    const result = validateJudgeSettings(raw);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(['gosaDigits', 'kijun3']);
  });
});

describe('検索条件との相互変換', () => {
  const defaults: RawCondition = {
    shipDateFrom: '2026-01-01',
    shipDateTo: '2026-01-02',
    shipNoFrom: '',
    shipNoTo: '',
    kijun1: '0',
    kijun2: '0',
    kijun3: '0',
    kijun4: '0',
    kijun5: '0',
    kijun6: '0',
    gosaDigits: '0',
    showKijun: false,
  };

  it('未指定の項目は既定値になる', () => {
    expect(searchParamsToRaw({}, defaults)).toEqual(defaults);
    expect(searchParamsToRaw({ kijun2: '3', shipNoFrom: '002' }, defaults)).toEqual({
      ...defaults,
      kijun2: '3',
      shipNoFrom: '002',
    });
  });
  it('空文字の指定は既定値ではなく空として扱う(基準の空は誤りになる)', () => {
    const raw = searchParamsToRaw({ kijun1: '' }, defaults);
    expect(raw.kijun1).toBe('');
    expect(parseCondition({ kijun1: '' }, defaults).ok).toBe(false);
  });
  it('配列の値は最初の要素を使う', () => {
    const raw = searchParamsToRaw({ shipNoFrom: ['002', '003'] }, defaults);
    expect(raw.shipNoFrom).toBe('002');
  });
  it('showKijun は 1 だけが true、0 などは false、未指定は既定値', () => {
    expect(searchParamsToRaw({ showKijun: '1' }, defaults).showKijun).toBe(true);
    expect(searchParamsToRaw({ showKijun: '0' }, { ...defaults, showKijun: true }).showKijun).toBe(
      false,
    );
    expect(searchParamsToRaw({}, { ...defaults, showKijun: true }).showKijun).toBe(true);
  });
  it('条件 → 検索条件 → 条件で往復しても同じ条件になる', () => {
    const first = validateCondition(validRaw);
    if (!first.ok) throw new Error('正しい条件のはず');
    const params = conditionToSearchParams(first.value);
    const record = Object.fromEntries(params.entries());
    const second = parseCondition(record, defaults);
    expect(second).toEqual(first);
  });
  it('出荷No を指定した条件・showKijun false でも往復できる', () => {
    const first = validateCondition({
      ...validRaw,
      shipNoFrom: '002-01',
      shipNoTo: '002-01-03',
      showKijun: false,
      gosaDigits: '2',
    });
    if (!first.ok) throw new Error('正しい条件のはず');
    const reparsed = parseCondition(
      Object.fromEntries(new URLSearchParams(conditionToSearchParams(first.value).toString())),
      defaults,
    );
    expect(reparsed).toEqual(first);
  });
  it('conditionToRaw は検証し直すと同じ条件になる', () => {
    const first = validateCondition(validRaw);
    if (!first.ok) throw new Error('正しい条件のはず');
    expect(validateCondition(conditionToRaw(first.value))).toEqual(first);
  });
  it('検索条件の誤りは項目ごとに返る', () => {
    const result = parseCondition({ shipNoFrom: 'x', gosaDigits: '7' }, defaults);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.errors).sort()).toEqual(['gosaDigits', 'shipNoFrom']);
  });
  it('rawToSearchParams は全項目を出し、showKijun を 1/0 で必ず出す', () => {
    const on = rawToSearchParams({ ...validRaw, showKijun: true });
    const off = rawToSearchParams({ ...validRaw, showKijun: false });
    expect(on.get('showKijun')).toBe('1');
    expect(off.get('showKijun')).toBe('0');
    expect(on.get('kijun2')).toBe('1');
    expect(on.get('shipNoFrom')).toBe('');
    expect(Array.from(on.keys()).sort()).toEqual([...Object.keys(validRaw)].sort());
  });
  it('rawToSearchParams は誤った入力でも URL にできる(検証しない)', () => {
    const bad: RawCondition = { ...validRaw, shipDateFrom: 'bad', kijun1: '-1', gosaDigits: '9' };
    const params = rawToSearchParams(bad);
    expect(params.get('shipDateFrom')).toBe('bad');
    expect(params.get('kijun1')).toBe('-1');
    expect(params.get('gosaDigits')).toBe('9');
  });
  it('rawToSearchParams → searchParamsToRaw で入力値に戻る(showKijun の既定値に依らない)', () => {
    for (const showKijun of [true, false]) {
      for (const defaultShow of [true, false]) {
        const raw: RawCondition = { ...validRaw, shipNoFrom: '002-01', kijun3: '', showKijun };
        const params = new URLSearchParams(rawToSearchParams(raw).toString());
        const back = searchParamsToRaw(Object.fromEntries(params), {
          ...defaults,
          showKijun: defaultShow,
        });
        expect(back).toEqual(raw);
      }
    }
  });
});
