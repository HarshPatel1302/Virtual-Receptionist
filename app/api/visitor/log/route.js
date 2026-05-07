/**
 * POST /api/visitor/log
 *
 * Dual-purpose endpoint (creation + lookup) ported byte-for-byte from
 * legacy Express visitor routes.
 *
 *   - If the body has visitor_id / visitor_check_in / member_details, it's a
 *     creation request: validate, persist via VisitorLogStore.addEntry, and
 *     return { success, data: { visitor_log_id, in_time, user_id, purpose_category } }.
 *   - Otherwise, treat as lookup: extract a mobile number from the body or
 *     ?mobile=… query and return { success, data: <log|null> }.
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { withLogging } from '@/lib/server/withLogging';
import { getServerState } from '@/lib/server/state';
import {
  isValidMobileNumber,
  pickMobileNumber,
} from '@/lib/server/domain/visitor/validators.cjs';

export const runtime = 'nodejs';

export const POST = withLogging('/api/visitor/log', async (request) => {
  const auth = requireAuth(request);
  if (!auth.ok) return auth.response;

  let raw = {};
  try {
    raw = await request.json();
  } catch (_) {
    raw = {};
  }
  const body = raw && typeof raw === 'object' ? raw : {};

  try {
    const { visitorLogStore } = await getServerState();

    // --- Creation flow -----------------------------------------------------
    if (
      body.visitor_id != null ||
      body.visitor_check_in != null ||
      body.member_details != null
    ) {
      const visitorId = body.visitor_id;
      const mobileNumber = pickMobileNumber(body);

      if (!visitorId) {
        return NextResponse.json(
          { success: false, message: 'visitor_id is required' },
          { status: 400 }
        );
      }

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

      const visitorLogId = Number(
        `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(0, 13)
      );
      const inTime =
        String(body.visitor_check_in || body.in_time || '').trim() ||
        new Date().toISOString();
      const purposeCategory =
        body.purpose_category ?? body.visitor_purpose_category_id ?? 1;
      const memberId =
        body.user_id ??
        body.member_id ??
        body.member_details?.[0]?.member_ids ??
        null;

      const record = {
        visitor_log_id: visitorLogId,
        visitor_id: visitorId,
        mobile: mobileNumber,
        in_time: inTime,
        user_id: memberId,
        purpose_category: purposeCategory,
        company_id: body.company_id ?? null,
        company_name: body.company_name ?? null,
        member_details: body.member_details ?? null,
      };

      visitorLogStore.addEntry(record).catch((err) => {
        console.warn('Failed to persist visitor log:', err?.message || err);
      });

      return NextResponse.json({
        success: true,
        data: {
          visitor_log_id: visitorLogId,
          in_time: inTime,
          user_id: memberId,
          purpose_category: purposeCategory,
        },
      });
    }

    // --- Lookup flow -------------------------------------------------------
    const url = new URL(request.url);
    const mobile =
      pickMobileNumber(body) || String(url.searchParams.get('mobile') || '').trim();
    if (!mobile) {
      return NextResponse.json(
        { success: false, message: 'mobile is required' },
        { status: 400 }
      );
    }

    const found = visitorLogStore.findToday(mobile);
    return NextResponse.json({ success: true, data: found || null });
  } catch (err) {
    console.error('Visitor log lookup error:', err);
    return NextResponse.json(
      { success: false, message: 'Failed to lookup visitor log' },
      { status: 500 }
    );
  }
});
