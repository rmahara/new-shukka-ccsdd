import { revalidatePath } from 'next/cache';

/** 指定パスの再取得を要求する既定の実体(テストは ActionDeps.revalidate で差し替える)。 */
export function revalidateAppPath(path: string): void {
  revalidatePath(path);
}
