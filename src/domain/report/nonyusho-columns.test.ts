import { describe, expect, it } from 'vitest';
import {
  MIX_TABLE_COLUMN_INDEXES,
  columnHeading,
  columnHeadings,
  mixTableHeadings,
} from './nonyusho-columns';

// 期待値は現行 TanniryoCalc の KBN_RETSU / MakeRetsuMei から手計算した値(実装関数は呼ばない)。
// KBN_RETSU: セメント[0]、混和材[1,2]、水[3]、細骨材[4,5,6]、粗骨材[8,9,10]、混和剤[12,13,14]。
// 列が 1 つの区分(セメント、水)は区分名のみ。複数列の区分は区分名 + ①②③(区分内の順)。
// 計の列は 7 = 細骨材計、11 = 粗骨材計。名前はビンの割り当てに関係なく列の位置だけで決まる
// (ビンが入らない列も同じ名前。現行 MakeRetsu の `RETSU_MEI[idx]`)。
const EXPECTED_HEADINGS = [
  'セメント', // 0
  '混和材①', // 1
  '混和材②', // 2
  '水', // 3
  '細骨材①', // 4
  '細骨材②', // 5
  '細骨材③', // 6
  '細骨材計', // 7
  '粗骨材①', // 8
  '粗骨材②', // 9
  '粗骨材③', // 10
  '粗骨材計', // 11
  '混和剤①', // 12
  '混和剤②', // 13
  '混和剤③', // 14
];

describe('columnHeadings(15 列の列名)', () => {
  it('現行の列名の規則と 15 列すべて一致する', () => {
    expect(columnHeadings()).toEqual(EXPECTED_HEADINGS);
  });

  it('1 列の区分(セメント・水)には丸数字を付けない', () => {
    expect(columnHeading(0)).toBe('セメント');
    expect(columnHeading(3)).toBe('水');
  });

  it('複数列の区分は区分内の順に ①②③ を付け、計の列を数えない', () => {
    expect([4, 5, 6].map(columnHeading)).toEqual(['細骨材①', '細骨材②', '細骨材③']);
    expect([8, 9, 10].map(columnHeading)).toEqual(['粗骨材①', '粗骨材②', '粗骨材③']);
    expect([12, 13, 14].map(columnHeading)).toEqual(['混和剤①', '混和剤②', '混和剤③']);
    expect([1, 2].map(columnHeading)).toEqual(['混和材①', '混和材②']);
  });

  it('計の列は 細骨材計・粗骨材計', () => {
    expect(columnHeading(7)).toBe('細骨材計');
    expect(columnHeading(11)).toBe('粗骨材計');
  });

  it('範囲外の列は RangeError', () => {
    expect(() => columnHeading(-1)).toThrow(RangeError);
    expect(() => columnHeading(15)).toThrow(RangeError);
    expect(() => columnHeading(1.5)).toThrow(RangeError);
  });
});

describe('13 列の選び方', () => {
  it('計の列(7、11)を除く 0〜6・8〜10・12〜14', () => {
    expect(MIX_TABLE_COLUMN_INDEXES).toEqual([0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14]);
    expect(MIX_TABLE_COLUMN_INDEXES).toHaveLength(13);
  });

  it('見出しは計の 2 列を除いた 13 個で、15 列の列名と同じ並び', () => {
    expect(mixTableHeadings()).toEqual([
      'セメント',
      '混和材①',
      '混和材②',
      '水',
      '細骨材①',
      '細骨材②',
      '細骨材③',
      '粗骨材①',
      '粗骨材②',
      '粗骨材③',
      '混和剤①',
      '混和剤②',
      '混和剤③',
    ]);
  });
});
