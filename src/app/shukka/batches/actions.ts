'use server';

import { batchActions } from '@/server/shukka/batch-actions';

/** バッチの登録(薄い入口。処理は server/shukka/batch-actions にある)。 */
export async function registerBatch(fd: FormData) {
  return batchActions.register(fd);
}

/** バッチの削除(薄い入口。処理は server/shukka/batch-actions にある)。 */
export async function removeBatch(fd: FormData) {
  return batchActions.remove(fd);
}
