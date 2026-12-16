import { describe, expect, it } from 'vitest';
import { FORMULA_LINES } from './formulas';

const EXPECTED_SYMBOLS = [
  'c',
  'd',
  'e',
  'f',
  'g',
  'h',
  'i',
  'j',
  'k',
  'm',
  'n',
  'p',
  '〔A〕',
  '〔B〕',
  '差',
  'q',
  'r',
  's',
  't',
  'u',
  'v',
  'w',
];

describe('計算式の説明', () => {
  it('22 件ある', () => {
    expect(FORMULA_LINES).toHaveLength(22);
  });

  it('記号が決められた順に並ぶ', () => {
    expect(FORMULA_LINES.map((l) => l.symbol)).toEqual(EXPECTED_SYMBOLS);
  });

  it('記号に重複がない', () => {
    const symbols = FORMULA_LINES.map((l) => l.symbol);
    expect(new Set(symbols).size).toBe(symbols.length);
  });

  it('説明文が空でない', () => {
    for (const line of FORMULA_LINES) {
      expect(line.text.trim().length).toBeGreaterThan(0);
    }
  });

  it('丸めの桁(計量桁、計量桁+1 桁)を説明に含む', () => {
    const text = (s: string) => FORMULA_LINES.find((l) => l.symbol === s)?.text ?? '';
    expect(text('f')).toContain('計量桁');
    expect(text('k')).toContain('計量桁');
    expect(text('m')).toContain('計量桁+1 桁');
    expect(text('〔A〕')).toContain('計量桁+1 桁');
    expect(text('〔B〕')).toContain('計量桁+1 桁');
    expect(text('差')).toContain('差の桁');
    expect(text('w')).toContain('計量桁');
  });
});
