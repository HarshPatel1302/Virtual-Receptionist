/**
 * JWT auth helper for Next.js Route Handlers.
 * --------------------------------------------------------------------------
 * Mirrors legacy Express auth middleware but returns a result object
 * so Route Handlers can decide whether to short-circuit. Same JWT_SECRET
 * + ACCEPT_OPAQUE_TOKENS semantics as the legacy Express middleware.
 */

import jwt from 'jsonwebtoken';
import { NextResponse } from 'next/server';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-keep-it-safe';
const ACCEPT_OPAQUE_TOKENS = process.env.ACCEPT_OPAQUE_TOKENS !== 'false';

if (JWT_SECRET === 'dev-secret-keep-it-safe' && process.env.NODE_ENV === 'production') {
  throw new Error('JWT_SECRET environment variable is required in production');
}

export { JWT_SECRET };

/**
 * Verify the Authorization header on a Request. Returns either:
 *   { ok: true, user }
 *   { ok: false, response }   ← already-formed NextResponse to return verbatim
 */
export function authenticateToken(request) {
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization');
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Access denied. No token provided.' },
        { status: 401 }
      ),
    };
  }

  try {
    const user = jwt.verify(token, JWT_SECRET);
    return { ok: true, user };
  } catch (err) {
    if (!ACCEPT_OPAQUE_TOKENS) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, message: 'Invalid or expired token.' },
          { status: 403 }
        ),
      };
    }
    return { ok: true, user: { token, external: true } };
  }
}

/**
 * Convenience wrapper used by route handlers — same return shape as
 * authenticateToken (kept as an alias so visitor routes can import either
 * name without churn).
 */
export const requireAuth = authenticateToken;
