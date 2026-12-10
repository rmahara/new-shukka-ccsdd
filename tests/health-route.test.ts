import { beforeEach, describe, expect, it, vi } from 'vitest';

const getDb = vi.fn();
vi.mock('@/server/db/connection', () => ({ getDb }));
vi.mock('@/server/logging/logger', () => ({ logUnexpected: vi.fn() }));

describe('GET /api/health', () => {
  beforeEach(() => {
    getDb.mockReset();
  });

  it('DB を取得できないとき 503・unavailable・no-store を返す', async () => {
    getDb.mockImplementation(() => {
      throw new Error('SQLITE_CANTOPEN');
    });
    const { GET } = await import('@/app/api/health/route');
    const response = GET();
    expect(response.status).toBe(503);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'unavailable' });
  });

  it('接続が正常なら 200・ok・no-store を返す', async () => {
    const prepared = {
      get: vi.fn((): unknown => ({ version: '202612090002_init_shipment' })),
    };
    const fakeDb = { prepare: vi.fn(() => prepared) };
    getDb.mockReturnValue(fakeDb);
    const { GET } = await import('@/app/api/health/route');
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
