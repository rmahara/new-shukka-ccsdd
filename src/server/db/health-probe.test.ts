import { describe, expect, it } from 'vitest';
import { probeDatabase } from '@/server/db/health-probe';

describe('probeDatabase(ヘルスチェックの最小版)', () => {
  it('インメモリ DB を開いて ok を返す', () => {
    expect(probeDatabase()).toEqual({ status: 'ok' });
  });
});
