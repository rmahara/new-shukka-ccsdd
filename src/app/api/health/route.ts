import { NextResponse } from 'next/server';
import { getDb } from '@/server/db/connection';
import { checkHealth } from '@/server/health';

export const dynamic = 'force-dynamic';

export function GET() {
  const { status, body } = checkHealth(getDb);
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
}
