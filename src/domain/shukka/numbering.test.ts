import { describe, expect, test } from 'vitest';
import { BRANCH_NO_MAX, SHIP_NO_MAX } from './keys';
import { type DayPlanNumber, nextPlanNumber, nextSequence } from './numbering';

const plan = (contractCode: string, shipNo: number, branchNo: number): DayPlanNumber => ({
  contractCode,
  shipNo,
  branchNo,
});

describe('nextPlanNumber', () => {
  test('その日に予定がなければ 001-01 になる', () => {
    expect(nextPlanNumber([], 'C1')).toEqual({ ok: true, value: { shipNo: 1, branchNo: 1 } });
  });

  test('同日・同契約があれば、その出荷No のまま枝番を 1 増やす', () => {
    const day = [plan('C1', 1, 1)];
    expect(nextPlanNumber(day, 'C1')).toEqual({ ok: true, value: { shipNo: 1, branchNo: 2 } });
  });

  test('同日・同契約の枝番は最大 + 1 になる(順不同の入力でも)', () => {
    const day = [plan('C1', 1, 3), plan('C1', 1, 1), plan('C1', 1, 2)];
    expect(nextPlanNumber(day, 'C1')).toEqual({ ok: true, value: { shipNo: 1, branchNo: 4 } });
  });

  test('同日に別契約の予定だけがあれば、最大の出荷No + 1・枝番 1 になる', () => {
    const day = [plan('C1', 1, 1), plan('C1', 1, 2), plan('C2', 2, 1)];
    expect(nextPlanNumber(day, 'C3')).toEqual({ ok: true, value: { shipNo: 3, branchNo: 1 } });
  });

  test('同じ契約が複数の出荷No にあるときは最小の出荷No を使い、その枝番の最大 + 1 を返す', () => {
    const day = [plan('C1', 4, 1), plan('C1', 2, 1), plan('C1', 2, 5), plan('C2', 3, 1)];
    expect(nextPlanNumber(day, 'C1')).toEqual({ ok: true, value: { shipNo: 2, branchNo: 6 } });
  });

  test('最大の出荷No を削除したあとは、同じ出荷No が再利用される', () => {
    const before = [plan('C1', 1, 1), plan('C2', 2, 1)];
    const first = nextPlanNumber(before, 'C3');
    expect(first).toEqual({ ok: true, value: { shipNo: 3, branchNo: 1 } });
    const afterDelete = before; // 3 を登録して削除すると元の一覧に戻る
    expect(nextPlanNumber(afterDelete, 'C3')).toEqual(first);
  });

  test('最大の枝番を削除したあとは、同じ枝番が再利用される', () => {
    const withMax = [plan('C1', 1, 1), plan('C1', 1, 2)];
    expect(nextPlanNumber(withMax, 'C1')).toEqual({ ok: true, value: { shipNo: 1, branchNo: 3 } });
    const afterDelete = [plan('C1', 1, 1)];
    expect(nextPlanNumber(afterDelete, 'C1')).toEqual({
      ok: true,
      value: { shipNo: 1, branchNo: 2 },
    });
  });

  test('途中の出荷No を削除しても欠番は埋めず、最大 + 1 になる', () => {
    const day = [plan('C1', 1, 1), plan('C3', 3, 1)]; // 2 が欠番
    expect(nextPlanNumber(day, 'C4')).toEqual({ ok: true, value: { shipNo: 4, branchNo: 1 } });
  });

  test('途中の枝番を削除しても欠番は埋めず、最大 + 1 になる', () => {
    const day = [plan('C1', 1, 1), plan('C1', 1, 3)]; // 2 が欠番
    expect(nextPlanNumber(day, 'C1')).toEqual({ ok: true, value: { shipNo: 1, branchNo: 4 } });
  });

  test('出荷No が 999 の日に新しい契約を足すと上限超過になる', () => {
    const day = [plan('C1', SHIP_NO_MAX, 1)];
    expect(nextPlanNumber(day, 'C2')).toEqual({
      ok: false,
      error: { reason: 'ship_no_exhausted' },
    });
  });

  test('出荷No が 999 でも、同じ契約の枝番は増やせる', () => {
    const day = [plan('C1', SHIP_NO_MAX, 1)];
    expect(nextPlanNumber(day, 'C1')).toEqual({
      ok: true,
      value: { shipNo: SHIP_NO_MAX, branchNo: 2 },
    });
  });

  test('枝番が 99 のときは上限超過になる', () => {
    const day = [plan('C1', 1, BRANCH_NO_MAX)];
    expect(nextPlanNumber(day, 'C1')).toEqual({
      ok: false,
      error: { reason: 'branch_no_exhausted' },
    });
  });

  test('枝番 98 の次は 99 を返す(上限ちょうどは登録できる)', () => {
    const day = [plan('C1', 1, BRANCH_NO_MAX - 1)];
    expect(nextPlanNumber(day, 'C1')).toEqual({
      ok: true,
      value: { shipNo: 1, branchNo: BRANCH_NO_MAX },
    });
  });

  test('出荷No 998 の次は 999 を返す(上限ちょうどは登録できる)', () => {
    const day = [plan('C1', SHIP_NO_MAX - 1, 1)];
    expect(nextPlanNumber(day, 'C2')).toEqual({
      ok: true,
      value: { shipNo: SHIP_NO_MAX, branchNo: 1 },
    });
  });

  test('現行の例のとおり、同日・同契約の別配合は同じ出荷No で枝番だけ分かれる', () => {
    const registered: DayPlanNumber[] = [];
    const register = (contractCode: string): { shipNo: number; branchNo: number } => {
      const result = nextPlanNumber(registered, contractCode);
      if (!result.ok) throw new Error('採番できるはず');
      registered.push({ contractCode, ...result.value });
      return result.value;
    };
    expect(register('A')).toEqual({ shipNo: 1, branchNo: 1 });
    expect(register('A')).toEqual({ shipNo: 1, branchNo: 2 });
    expect(register('B')).toEqual({ shipNo: 2, branchNo: 1 });
    expect(register('A')).toEqual({ shipNo: 1, branchNo: 3 });
    expect(register('B')).toEqual({ shipNo: 2, branchNo: 2 });
  });
});

describe('nextSequence', () => {
  test('一覧が空なら 1', () => {
    expect(nextSequence([])).toBe(1);
  });

  test('null だけでも 1', () => {
    expect(nextSequence([null, null])).toBe(1);
  });

  test('最大 + 1 を返し、null は無視する', () => {
    expect(nextSequence([1, null, 3, 2])).toBe(4);
  });

  test('途中の欠番は埋めない', () => {
    expect(nextSequence([1, 2, 4])).toBe(5);
  });

  test('最大の番号を削除すると同じ番号が再利用される', () => {
    expect(nextSequence([1, 2, 3])).toBe(4);
    expect(nextSequence([1, 2])).toBe(3);
  });
});
