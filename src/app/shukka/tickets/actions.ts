'use server';

import { ticketActions } from '@/server/shukka/ticket-actions';

/** 伝票の登録(薄い入口。処理は server/shukka/ticket-actions にある)。 */
export async function registerTicket(fd: FormData) {
  return ticketActions.register(fd);
}

/** 伝票の削除(薄い入口。処理は server/shukka/ticket-actions にある)。 */
export async function removeTicket(fd: FormData) {
  return ticketActions.remove(fd);
}
