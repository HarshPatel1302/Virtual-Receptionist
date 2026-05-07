/**
 * POST /api/visitor/sendFcmNotification
 *
 * Stub notification endpoint. Mirrors the legacy behaviour:
 *  - If the visitor name contains "vip" (case-insensitive), respond with the
 *    `always_allowed` message.
 *  - Otherwise return the standard "member has been notified" message.
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { withLogging } from '@/lib/server/withLogging';

export const runtime = 'nodejs';

export const POST = withLogging('/api/visitor/sendFcmNotification', async (request) => {
  const auth = requireAuth(request);
  if (!auth.ok) return auth.response;

  let body = {};
  try {
    body = await request.json();
  } catch (_) {
    body = {};
  }

  const name = String(body?.name || '').trim();
  if (name && /vip/i.test(name)) {
    return NextResponse.json({ success: true, message: 'Visitor is always_allowed' });
  }
  return NextResponse.json({
    success: true,
    message: 'Member has been notified. Please wait for approval.',
  });
});
