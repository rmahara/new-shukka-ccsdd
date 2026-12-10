'use server';

import { contractActions } from '@/server/master/contract-actions';

/** 契約の登録(薄い入口。処理は server/master/contract-actions にある)。 */
export async function registerContract(fd: FormData) {
  return contractActions.register(fd);
}

/** 契約の削除(薄い入口。処理は server/master/contract-actions にある)。 */
export async function removeContract(fd: FormData) {
  return contractActions.remove(fd);
}
