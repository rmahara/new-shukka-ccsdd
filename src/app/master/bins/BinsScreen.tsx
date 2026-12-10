'use client';

import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';
import { BinEditor } from '@/ui/master/BinEditor';

type EditorProps = ComponentProps<typeof BinEditor>;

/** Server Component から関数を渡せないため、「閉じる」(メニューへ戻る)をここで結ぶ。 */
export function BinsScreen(props: Omit<EditorProps, 'onClose'>) {
  const router = useRouter();
  return <BinEditor {...props} onClose={() => router.push('/')} />;
}
