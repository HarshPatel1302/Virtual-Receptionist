import { NextResponse } from 'next/server';
import { withLogging } from '@/lib/server/withLogging';
import { getServerState } from '../../../lib/server/state.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withLogging('/api/health', async () => {
  const { getSearchableCount } = await getServerState();
  return NextResponse.json({ status: 'ok', totalMembers: getSearchableCount() });
});
