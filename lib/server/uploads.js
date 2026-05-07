/**
 * Disk-upload helper for Next.js Route Handlers.
 *
 * Writes incoming multipart files to next-app/public/uploads/. Next.js serves
 * everything under public/ as static assets, so the public URL
 * `/uploads/<filename>` keeps working end-to-end without code change in the
 * kiosk frontend. Express has been dropped, so this is the only writer.
 */

import fs from 'node:fs/promises';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// __dirname is next-app/lib/server → up 2 → next-app/, then into public/uploads
const NEXT_APP_ROOT = path.resolve(__dirname, '..', '..');
const UPLOAD_DIR = path.join(NEXT_APP_ROOT, 'public', 'uploads');

if (!existsSync(UPLOAD_DIR)) {
  mkdirSync(UPLOAD_DIR, { recursive: true });
}

/**
 * Persist a Web `File` (from request.formData()) under the legacy uploads
 * directory. Filename matches the multer convention used by the old code:
 *   visitor_<epochMs><ext>
 *
 * @param {File} file
 * @returns {Promise<{ filename: string, file_path: string }>}
 */
export async function saveUploadedFile(file) {
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new Error('No file');
  }
  const originalName = typeof file.name === 'string' ? file.name : '';
  const ext = path.extname(originalName) || '.jpg';
  const filename = `visitor_${Date.now()}${ext}`;
  const dest = path.join(UPLOAD_DIR, filename);

  const buf = Buffer.from(await file.arrayBuffer());
  await fs.writeFile(dest, buf);

  return { filename, file_path: `/uploads/${filename}` };
}
