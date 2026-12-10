'use server';

import { mixActions } from '@/server/master/mix-actions';

/** 配合の登録(薄い入口。処理は server/master/mix-actions にある)。 */
export async function registerMix(fd: FormData) {
  return mixActions.register(fd);
}

/** 配合の削除(薄い入口。処理は server/master/mix-actions にある)。 */
export async function removeMix(fd: FormData) {
  return mixActions.remove(fd);
}
