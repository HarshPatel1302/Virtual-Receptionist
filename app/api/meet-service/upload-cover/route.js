/**
 * POST /api/meet-service/upload-cover
 *
 * Same-origin proxy: browser posts multipart `cover_image` here; we forward to
 * meet-service with the visitor Bearer token so the body matches curl/Postman.
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { withLogging } from '@/lib/server/withLogging';

export const runtime = 'nodejs';

const UPSTREAM =
  String(process.env.MEET_SERVICE_UPLOAD_COVER_URL || '').trim() ||
  'https://meetservice.cubeone.in/api/v1/upload-cover';

export const POST = withLogging('/api/meet-service/upload-cover', async (request) => {
  const auth = requireAuth(request);
  if (!auth.ok) return auth.response;

  const authHeader =
    request.headers.get('authorization') || request.headers.get('Authorization') || '';

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ success: false, message: 'Invalid multipart body' }, { status: 400 });
  }

  const part = formData.get('cover_image');
  if (!part || typeof part === 'string') {
    return NextResponse.json({ success: false, message: 'cover_image file required' }, { status: 400 });
  }

  const upstreamForm = new FormData();
  const filename = part.name || 'visitor-cover.jpg';
  upstreamForm.append('cover_image', part, filename);

  let res;
  try {
    res = await fetch(UPSTREAM, {
      method: 'POST',
      headers: {
        ...(authHeader ? { Authorization: authHeader } : {}),
        Accept: 'application/json',
      },
      body: upstreamForm,
    });
  } catch (err) {
    console.error('[meet-service/upload-cover] upstream fetch failed:', err?.message || err);
    return NextResponse.json({ success: false, message: 'Upload service unreachable' }, { status: 502 });
  }

  const text = await res.text();
  let json;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (json != null && typeof json === 'object') {
    return NextResponse.json(json, { status: res.status });
  }

  return new NextResponse(text, {
    status: res.status,
    headers: { 'Content-Type': res.headers.get('content-type') || 'text/plain' },
  });
});
