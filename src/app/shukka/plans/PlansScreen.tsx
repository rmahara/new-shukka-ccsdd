'use client';

import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';
import { PlanEditor } from '@/ui/shukka/PlanEditor';

type EditorProps = ComponentProps<typeof PlanEditor>;

/** Server Component から関数を渡せないため、「閉じる」(メニューへ戻る)をここで結ぶ。 */
export function PlansScreen(props: Omit<EditorProps, 'onClose'>) {
  const router = useRouter();
  return <PlanEditor {...props} onClose={() => router.push('/')} />;
}
