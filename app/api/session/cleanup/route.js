import { NextResponse } from 'next/server';
import { withLogging } from '@/lib/server/withLogging';
import { getServerState } from '../../../../lib/server/state.js';
import { authenticateToken } from '../../../../lib/server/auth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withLogging('/api/session/cleanup', async (request) => {
  const auth = authenticateToken(request);
  if (!auth.ok) return auth.response;

  const { sessionStore } = await getServerState();

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const { sessionId } = body || {};

  if (sessionId) {
    await sessionStore.destroy(sessionId);
    return NextResponse.json({
      success: true,
      message: `Session ${sessionId} cleaned up.`,
    });
  }

  return NextResponse.json(
    { success: false, message: 'No sessionId provided.' },
    { status: 400 }
  );
});
