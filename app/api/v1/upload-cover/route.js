/**
 * POST /api/v1/upload-cover
 *
 * Modern UI image upload (used to be mounted directly on the root Express
 * app via multer.single("cover_image")). No auth on this endpoint — the
 * original code didn't gate it either. Response shape preserved:
 *
 *   {
 *     success: true,
 *     status: "success",
 *     data: { file_path: "/uploads/visitor_<ts>.<ext>" }
 *   }
 */

import { NextResponse } from 'next/server';
import { withLogging } from '@/lib/server/withLogging';
import { saveUploadedFile } from '@/lib/server/uploads';

export const runtime = 'nodejs';

export const POST = withLogging('/api/v1/upload-cover', async (request) => {
  let formData;
  try {
    formData = await request.formData();
  } catch (err) {
    return NextResponse.json(
      { success: false, message: 'No file provided' },
      { status: 400 }
    );
  }

  const file = formData.get('cover_image');
  if (!file || typeof file === 'string') {
    return NextResponse.json(
      { success: false, message: 'No file provided' },
      { status: 400 }
    );
  }

  try {
    const { filename, file_path } = await saveUploadedFile(file);
    console.log(`[Server] Image uploaded: ${filename}`);
    return NextResponse.json({
      success: true,
      status: 'success',
      data: { file_path },
    });
  } catch (err) {
    console.error('Cover upload error:', err);
    return NextResponse.json(
      { success: false, message: 'No file provided' },
      { status: 400 }
    );
  }
});
