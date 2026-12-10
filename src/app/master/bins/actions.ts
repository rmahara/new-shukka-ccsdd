'use server';

import { binActions } from '@/server/master/bin-actions';

/** ビンの登録(薄い入口。処理は server/master/bin-actions にある)。 */
export async function registerBin(fd: FormData) {
  return binActions.register(fd);
}

/** ビンの削除(薄い入口。処理は server/master/bin-actions にある)。 */
export async function removeBin(fd: FormData) {
  return binActions.remove(fd);
}
