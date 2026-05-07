import { NextResponse } from 'next/server';
import { withLogging } from '@/lib/server/withLogging';
import { getServerState } from '../../../../lib/server/state.js';
import { authenticateToken } from '../../../../lib/server/auth.js';
import { clearMemberCache } from '@/lib/server/infrastructure/memberRegistry.cjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withLogging('/api/admin/clear-member-cache', async (request) => {
  const auth = authenticateToken(request);
  if (!auth.ok) return auth.response;

  const { sessionStore } = await getServerState();

  try {
    const removed = await clearMemberCache(sessionStore);
    return NextResponse.json({
      success: true,
      removed,
      message: `Cleared ${removed} Redis member key(s).`,
    });
  } catch (err) {
    console.error('Clear cache failed:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to clear member cache.' },
      { status: 500 }
    );
  }
});
