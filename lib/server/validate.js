import { NextResponse } from 'next/server';
import { logger } from './logger';

/**
 * validate(request, schema) — parse + validate a Route Handler's JSON
 * body against a zod schema. Returns either:
 *
 *   { ok: true,  data: <parsed body> }
 *   { ok: false, response: NextResponse.json(400, { errors: [...] }) }
 *
 * Usage in a Route Handler:
 *
 *   import { z } from 'zod';
 *   import { validate } from '@/lib/server/validate';
 *
 *   const Body = z.object({
 *     toolName: z.string().min(1),
 *     params:   z.record(z.unknown()).optional(),
 *   });
 *
 *   export async function POST(request) {
 *     const v = await validate(request, Body);
 *     if (!v.ok) return v.response;
 *     const { toolName, params } = v.data;
 *     // …
 *   }
 *
 * Why this helper exists: hand-rolled `if (!body.toolName) return 400`
 * checks scatter through 17 route handlers and miss edge cases (wrong
 * type, extra fields, bad mobile number format). zod centralises the
 * checks; a single `validate()` call replaces 5–10 lines of guard code
 * per handler and produces machine-readable error responses.
 */
export async function validate(request, schema) {
  let raw;
  try {
    raw = await request.json();
  } catch (err) {
    logger.warn({ err: err.message }, 'invalid JSON body');
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid JSON body' },
        { status: 400 }
      ),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
      code: i.code,
    }));
    logger.warn({ errors }, 'request body validation failed');
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Validation failed', errors },
        { status: 400 }
      ),
    };
  }

  return { ok: true, data: parsed.data };
}
