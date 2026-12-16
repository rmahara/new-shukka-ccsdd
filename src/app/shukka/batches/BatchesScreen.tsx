'use client';

import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';
import { BatchEditor } from '@/ui/shukka/BatchEditor';

type EditorProps = ComponentProps<typeof BatchEditor>;

/** Server Component から関数を渡せないため、「閉じる」(メニューへ戻る)をここで結ぶ。 */
export function BatchesScreen(props: Omit<EditorProps, 'onClose'>) {
  const router = useRouter();
  return <BatchEditor {...props} onClose={() => router.push('/')} />;
}
