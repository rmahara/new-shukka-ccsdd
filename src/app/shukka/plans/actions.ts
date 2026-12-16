'use server';

import { planActions } from '@/server/shukka/plan-actions';

/** 出荷予定の登録(薄い入口。処理は server/shukka/plan-actions にある)。 */
export async function registerPlan(fd: FormData) {
  return planActions.register(fd);
}

/** 出荷予定の削除(薄い入口。処理は server/shukka/plan-actions にある)。 */
export async function removePlan(fd: FormData) {
  return planActions.remove(fd);
}
