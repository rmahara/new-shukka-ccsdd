import { describe, expect, it } from 'vitest';
import { checkCodeSelection, matchCode, type CodeOption } from '@/domain/code-match';

const options: readonly CodeOption[] = [
  { code: 'A01', label: '東京倉庫' },
  { code: 'b02', label: '大阪倉庫' },
  { code: 'ab', label: '小文字' },
  { code: 'AB', label: '大文字' },
];

describe('matchCode', () => {
  it('大文字小文字が違っても照合し、マスタの表記を返す', () => {
    expect(matchCode('a01', options)).toEqual({ kind: 'matched', option: options[0] });
    expect(matchCode('B02', options)).toEqual({ kind: 'matched', option: options[1] });
  });

  it('前後の空白を無視して照合する', () => {
    expect(matchCode('  A01\t', options)).toEqual({ kind: 'matched', option: options[0] });
    expect(matchCode('　A01　', options)).toEqual({ kind: 'matched', option: options[0] });
  });

  it('完全一致を大文字小文字違いより優先する', () => {
    expect(matchCode('AB', options)).toEqual({ kind: 'matched', option: options[3] });
    expect(matchCode('ab', options)).toEqual({ kind: 'matched', option: options[2] });
  });

  it('完全一致がなければ最初の大文字小文字違いを返す', () => {
    expect(matchCode('Ab', options)).toEqual({ kind: 'matched', option: options[2] });
  });

  it('空入力と空白のみの入力は対象外として null を返す', () => {
    expect(matchCode('', options)).toBeNull();
    expect(matchCode('   ', options)).toBeNull();
  });

  it('未登録の入力は入力をそのまま残して unregistered を返す', () => {
    expect(matchCode(' zzz ', options)).toEqual({ kind: 'unregistered', input: ' zzz ' });
  });

  it('選択肢が空なら未登録になる', () => {
    expect(matchCode('A01', [])).toEqual({ kind: 'unregistered', input: 'A01' });
  });
});

describe('checkCodeSelection', () => {
  it('見つかればマスタの選択肢を ok で返す', () => {
    const result = checkCodeSelection(' a01 ', options, '倉庫');
    expect(result).toEqual({ ok: true, value: options[0] });
  });

  it('空なら「〜を入力するか、一覧から選んでください。」を返す', () => {
    const result = checkCodeSelection('  ', options, '倉庫');
    expect(result).toEqual({
      ok: false,
      error: {
        kind: 'validation',
        fieldErrors: { 倉庫: '倉庫を入力するか、一覧から選んでください。' },
      },
    });
  });

  it('未登録なら「未登録の〜です(値)。」を返し、値は前後の空白を除く', () => {
    const result = checkCodeSelection(' zzz ', options, '倉庫');
    expect(result).toEqual({
      ok: false,
      error: { kind: 'validation', fieldErrors: { 倉庫: '未登録の倉庫です(zzz)。' } },
    });
  });
});
