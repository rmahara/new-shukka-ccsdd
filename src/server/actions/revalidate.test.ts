import { beforeEach, describe, expect, it, vi } from 'vitest';

const revalidatePath = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ revalidatePath }));

import { revalidateAppPath } from './revalidate';

describe('revalidateAppPath', () => {
  beforeEach(() => {
    revalidatePath.mockClear();
  });

  it('指定されたパスを Next の再取得に渡す', () => {
    revalidateAppPath('/shipments');

    expect(revalidatePath).toHaveBeenCalledTimes(1);
    expect(revalidatePath).toHaveBeenCalledWith('/shipments');
  });

  it('Next 側の失敗は握りつぶさず呼び出し元へ伝える', () => {
    revalidatePath.mockImplementationOnce(() => {
      throw new Error('revalidate failed');
    });

    expect(() => revalidateAppPath('/')).toThrow('revalidate failed');
  });
});
