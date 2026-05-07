import { NextResponse } from 'next/server';
import { withLogging } from '@/lib/server/withLogging';
import { TOOLS } from '@/lib/server/domain/tools/registry.cjs';

export const runtime = 'nodejs';

export const GET = withLogging('/api/tools', async () => {
  return NextResponse.json({ tools: TOOLS });
});
