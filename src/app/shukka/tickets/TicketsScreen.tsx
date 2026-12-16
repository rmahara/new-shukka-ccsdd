'use client';

import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';
import { TicketEditor } from '@/ui/shukka/TicketEditor';

type EditorProps = ComponentProps<typeof TicketEditor>;

/** Server Component から関数を渡せないため、「閉じる」(メニューへ戻る)をここで結ぶ。 */
export function TicketsScreen(props: Omit<EditorProps, 'onClose'>) {
  const router = useRouter();
  return <TicketEditor {...props} onClose={() => router.push('/')} />;
}
