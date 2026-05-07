import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { withLogging } from '@/lib/server/withLogging';
import { JWT_SECRET } from '../../../lib/server/auth.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// next-app/app/api/login/route.js  →  repo root / backend / src / users.json
const USERS_PATH = path.join(__dirname, '..', '..', '..', '..', 'backend', 'src', 'users.json');

export const POST = withLogging('/api/login', async (request) => {
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const { username, password } = body || {};

  try {
    const mockEnabled = process.env.MOCK_LOGIN === 'true' || process.env.NODE_ENV === 'test';
    if (mockEnabled) {
      const token = jwt.sign(
        { username: String(username || 'mock') },
        JWT_SECRET,
        { expiresIn: '24h' }
      );
      return NextResponse.json({
        success: true,
        token,
        message: 'Logged in successfully',
        mock: true,
      });
    }

    const usersData = await fs.promises.readFile(USERS_PATH, 'utf8');
    const users = JSON.parse(usersData);
    const user = users.find((u) => u.username === username);

    if (user && await bcrypt.compare(password, user.passwordHash)) {
      const token = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: '24h' });
      return NextResponse.json({
        success: true,
        token,
        message: 'Logged in successfully',
      });
    }

    return NextResponse.json(
      { success: false, message: 'Invalid username or password' },
      { status: 401 }
    );
  } catch (err) {
    console.error('Login error:', err);
    return NextResponse.json(
      { success: false, message: 'Server error during login' },
      { status: 500 }
    );
  }
});
