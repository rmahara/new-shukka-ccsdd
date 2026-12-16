import { err, ok, type Result } from '../result';
import { BRANCH_NO_MAX, SHIP_NO_MAX } from './keys';

export interface DayPlanNumber {
  readonly contractCode: string;
  readonly shipNo: number;
  readonly branchNo: number;
}

export interface PlanNumber {
  readonly shipNo: number;
  readonly branchNo: number;
}

export type PlanNumberingError = {
  readonly reason: 'ship_no_exhausted' | 'branch_no_exhausted';
};

const maxOf = (values: readonly number[]): number => values.reduce((a, b) => Math.max(a, b), 0);

/**
 * その日の予定の番号一覧と契約から、新しい予定の出荷No・枝番を決める。
 * 同日・同契約があれば、その契約の最小の出荷No と、その出荷No の最大の枝番 + 1。
 * なければ、その日の最大の出荷No + 1 と枝番 1。欠番は埋めない(最大 + 1)。
 */
export function nextPlanNumber(
  dayPlans: readonly DayPlanNumber[],
  contractCode: string,
): Result<PlanNumber, PlanNumberingError> {
  const sameContract = dayPlans.filter((p) => p.contractCode === contractCode);

  if (sameContract.length > 0) {
    const shipNo = Math.min(...sameContract.map((p) => p.shipNo));
    const branchNo =
      maxOf(sameContract.filter((p) => p.shipNo === shipNo).map((p) => p.branchNo)) + 1;
    return branchNo > BRANCH_NO_MAX
      ? err({ reason: 'branch_no_exhausted' })
      : ok({ shipNo, branchNo });
  }

  const shipNo = maxOf(dayPlans.map((p) => p.shipNo)) + 1;
  return shipNo > SHIP_NO_MAX ? err({ reason: 'ship_no_exhausted' }) : ok({ shipNo, branchNo: 1 });
}

/** 番号の一覧(空・null を含む)から最大 + 1 を返す。空なら 1。欠番は埋めない。 */
export function nextSequence(current: readonly (number | null)[]): number {
  return maxOf(current.filter((n): n is number => n !== null)) + 1;
}
