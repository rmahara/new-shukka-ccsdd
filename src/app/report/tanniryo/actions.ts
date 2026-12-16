'use server';

import { conditionActions } from '@/server/tanniryo/condition-actions';

/** 判定基準 6 区分と差の桁の保存(薄い入口。処理は server/tanniryo/condition-actions にある)。 */
export async function saveJudgeSettings(fd: FormData) {
  return conditionActions.saveJudgeSettings(fd);
}
