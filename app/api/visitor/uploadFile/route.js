/**
 * POST /api/visitor/uploadFile
 *
 * Legacy: Express + multer.single("file"). Preserves response shape
 * { success: true, data: { file_path: "/uploads/visitor_<ts>.<ext>" } }.
 */

import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/server/auth';
import { withLogging } from '@/lib/server/withLogging';
import { saveUploadedFile } from '@/lib/server/uploads';

export const runtime = 'nodejs';

export const POST = withLogging('/api/visitor/uploadFile', async (request) => {
  const auth = requireAuth(request);
  if (!auth.ok) return auth.response;

  let formData;
  try {
    formData = await request.formData();
  } catch (err) {
    return NextResponse.json({ success: false, message: 'No file' }, { status: 400 });
  }

  const file = formData.get('file');
  if (!file || typeof file === 'string') {
    return NextResponse.json({ success: false, message: 'No file' }, { status: 400 });
  }

  try {
    const { file_path } = await saveUploadedFile(file);
    return NextResponse.json({ success: true, data: { file_path } });
  } catch (err) {
    console.error('Visitor upload error:', err);
    return NextResponse.json({ success: false, message: 'No file' }, { status: 400 });
  }
});
