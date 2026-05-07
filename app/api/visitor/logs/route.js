/**
 * GET /api/visitor/logs
 *
 * Reads today's visitor log keys from Redis (set "logs:visitors:today"),
 * mGets all entries, sorts by timestamp desc and returns:
 *   { success, count, logs }
 *
 * Returns 503 if Redis is not connected — same behaviour as the legacy route.
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { withLogging } from '@/lib/server/withLogging';
import { getServerState } from '@/lib/server/state';

export const runtime = 'nodejs';

export const GET = withLogging('/api/visitor/logs', async (request) => {
  const auth = requireAuth(request);
  if (!auth.ok) return auth.response;

  const { sessionStore } = await getServerState();

  if (!sessionStore.isConnected) {
    return NextResponse.json(
      { success: false, message: 'Redis storage not available.' },
      { status: 503 }
    );
  }

  try {
    const setKey = 'logs:visitors:today';
    const logKeys = await sessionStore.client.sMembers(setKey);

    if (!logKeys || logKeys.length === 0) {
      return NextResponse.json({ success: true, count: 0, logs: [] });
    }

    const rawLogs = await sessionStore.client.mGet(logKeys);

    const parsedLogs = rawLogs
      .filter((val) => val !== null)
      .map((val) => JSON.parse(val))
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    return NextResponse.json({
      success: true,
      count: parsedLogs.length,
      logs: parsedLogs,
    });
  } catch (err) {
    console.error('[LogReader] Failed to fetch logs:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to retrieve visitor logs.' },
      { status: 500 }
    );
  }
});
