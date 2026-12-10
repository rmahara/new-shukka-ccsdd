'use client';

import { useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';
import { ContractEditor } from '@/ui/master/ContractEditor';

type EditorProps = ComponentProps<typeof ContractEditor>;

/** Server Component から関数を渡せないため、「閉じる」(メニューへ戻る)をここで結ぶ。 */
export function ContractsScreen(props: Omit<EditorProps, 'onClose'>) {
  const router = useRouter();
  return <ContractEditor {...props} onClose={() => router.push('/')} />;
}
