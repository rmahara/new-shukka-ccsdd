import { NextResponse } from 'next/server';
import { probeDatabase } from '@/server/db/health-probe';

export const dynamic = 'force-dynamic';

export function GET() {
  try {
    return NextResponse.json(probeDatabase());
  } catch {
    return NextResponse.json({ status: 'unavailable' }, { status: 503 });
  }
}
