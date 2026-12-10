'use client';

import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';
import { MixEditor } from '@/ui/master/MixEditor';

type EditorProps = ComponentProps<typeof MixEditor>;

/** Server Component から関数を渡せないため、「閉じる」(メニューへ戻る)をここで結ぶ。 */
export function MixesScreen(props: Omit<EditorProps, 'onClose'>) {
  const router = useRouter();
  return <MixEditor {...props} onClose={() => router.push('/')} />;
}
