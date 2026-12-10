import { describe, expect, it } from 'vitest';
import {
  MATERIAL_KINDS,
  MAX_BIN_NO,
  isMaterialKind,
  materialLabel,
  materialName,
  maxBinsOf,
} from '@/domain/master/material-kind';

describe('MATERIAL_KINDS', () => {
  it('区分が 1〜6 の順に並ぶ', () => {
    expect(MATERIAL_KINDS.map((k) => k.kind)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('ビン数上限の合計がビン番号の上限 13 と一致する', () => {
    const total = MATERIAL_KINDS.reduce((sum, k) => sum + k.maxBins, 0);
    expect(MAX_BIN_NO).toBe(13);
    expect(total).toBe(MAX_BIN_NO);
  });

  it('区分ごとの上限は 1,2,1,3,3,3', () => {
    expect(MATERIAL_KINDS.map((k) => k.maxBins)).toEqual([1, 2, 1, 3, 3, 3]);
    expect(MATERIAL_KINDS.map((k) => maxBinsOf(k.kind))).toEqual([1, 2, 1, 3, 3, 3]);
  });
});

describe('materialName / materialLabel', () => {
  it('名称を返す', () => {
    expect(MATERIAL_KINDS.map((k) => materialName(k.kind))).toEqual([
      'セメント',
      '混和材',
      '水',
      '細骨材',
      '粗骨材',
      '混和剤',
    ]);
  });

  it('混和材と混和剤のラベルは区別される', () => {
    expect(materialLabel(2)).toBe('混和材(粉体)');
    expect(materialLabel(6)).toBe('混和剤(液体)');
    expect(materialLabel(2)).not.toBe(materialLabel(6));
  });

  it('混和材・混和剤以外のラベルは名称と同じ', () => {
    for (const kind of [1, 3, 4, 5] as const) {
      expect(materialLabel(kind)).toBe(materialName(kind));
    }
  });
});

describe('isMaterialKind', () => {
  it('1〜6 の整数だけ true', () => {
    expect([1, 6].every((n) => isMaterialKind(n))).toBe(true);
    expect([0, 7, 1.5, -1, Number.NaN].some((n) => isMaterialKind(n))).toBe(false);
  });
});

describe('不正な区分', () => {
  it('型を迂回して範囲外を渡すと RangeError', () => {
    expect(() => materialName(7 as never)).toThrow(RangeError);
  });
});
