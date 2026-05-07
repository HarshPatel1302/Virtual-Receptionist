/**
 * POST /api/visitor/entry
 *
 * Mirrors legacy Express visitor routes — validates the mobile
 * number and returns a synthetic visitor_id. Response shape preserved:
 *   { status_code: 200, success: true, data: { visitor_id } }
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { withLogging } from '@/lib/server/withLogging';
import {
  isValidMobileNumber,
  pickMobileNumber,
} from '@/lib/server/domain/visitor/validators.cjs';

export const runtime = 'nodejs';

export const POST = withLogging('/api/visitor/entry', async (request) => {
  const auth = requireAuth(request);
  if (!auth.ok) return auth.response;

  try {
    let body = {};
    try {
      body = await request.json();
    } catch (_) {
      body = {};
    }
    const entry = body && typeof body === 'object' ? body : {};
    const mobileNumber = pickMobileNumber(entry);

    if (!isValidMobileNumber(mobileNumber)) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Please provide a valid 10-digit mobile number starting with 6, 7, 8, or 9.',
        },
        { status: 400 }
      );
    }

    const visitorId = Number(
      `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 13)
    );

    return NextResponse.json({
      status_code: 200,
      success: true,
      data: { visitor_id: visitorId },
    });
  } catch (err) {
    console.error('Visitor entry error:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to save visitor entry' },
      { status: 500 }
    );
  }
});
