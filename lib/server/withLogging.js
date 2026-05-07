import { logger } from './logger.js';

/**
 * withLogging — wraps a Next.js Route Handler with structured request /
 * response logging. Captures every payload (body in, body out), sanitises
 * secrets, times the round-trip, and emits a single child-logger context
 * keyed by a request ID so every log line for a given request can be
 * correlated.
 *
 * Usage:
 *
 *   import { withLogging } from '@/lib/server/withLogging';
 *
 *   export const POST = withLogging('/api/foo', async (request, ctx) => {
 *     // … handler body …
 *     return NextResponse.json({ ok: true });
 *   });
 *
 * Env knobs:
 *   LOG_LEVEL=trace|debug|info|warn|error|fatal   (default info / debug)
 *   LOG_BODIES=true|false                          (default true; set false
 *                                                   in high-traffic prod
 *                                                   if log volume is a
 *                                                   concern)
 *   LOG_BODY_MAX_BYTES=4096                        (default cap per body
 *                                                   slice in the log line)
 *
 * Sensitive-data handling:
 *   - Authorization, Cookie, X-API-Key headers are replaced with [REDACTED].
 *   - Body fields named password / pass / token / access_token /
 *     refresh_token are auto-redacted via pino's `redact` config.
 *   - File-upload (multipart) bodies are NOT logged — too noisy + risky.
 */

const SENSITIVE_HEADERS = new Set([
  'authorization',
  'cookie',
  'x-api-key',
  'proxy-authorization',
]);

const DEFAULT_BODY_MAX = 4096;
const LOG_BODIES = String(process.env.LOG_BODIES || 'true').toLowerCase() !== 'false';
const BODY_MAX_BYTES = parseInt(process.env.LOG_BODY_MAX_BYTES || `${DEFAULT_BODY_MAX}`, 10);

let _reqCounter = 0;
function genRequestId() {
  return `req_${Date.now().toString(36)}_${(++_reqCounter).toString(36)}`;
}

function safeHeaders(req) {
  const h = {};
  for (const [k, v] of req.headers.entries()) {
    h[k] = SENSITIVE_HEADERS.has(k.toLowerCase()) ? '[REDACTED]' : v;
  }
  return h;
}

function isMultipart(req) {
  const ct = req.headers.get('content-type') || '';
  return ct.toLowerCase().startsWith('multipart/');
}

function truncateForLog(text) {
  if (!text) return text;
  if (text.length <= BODY_MAX_BYTES) return text;
  return text.slice(0, BODY_MAX_BYTES) + `…[truncated, full ${text.length} bytes]`;
}

async function readBodyForLog(reqOrRes) {
  if (!LOG_BODIES) return '[LOG_BODIES=false]';
  if (reqOrRes.headers && isMultipart(reqOrRes)) return '[multipart elided]';
  try {
    const cloned = reqOrRes.clone();
    const text = await cloned.text();
    if (!text) return null;
    // Prefer parsed JSON for nicer pino redaction + shape visibility.
    if (text[0] === '{' || text[0] === '[') {
      try { return JSON.parse(text); } catch { return truncateForLog(text); }
    }
    return truncateForLog(text);
  } catch (err) {
    return `[body-read-failed: ${err.message}]`;
  }
}

export function withLogging(routeName, handler) {
  return async function loggedHandler(request, context) {
    const requestId =
      request.headers.get('x-request-id') || genRequestId();
    const start = Date.now();
    const log = logger.child({ reqId: requestId, route: routeName });

    const incomingBody =
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)
        ? await readBodyForLog(request)
        : undefined;

    log.info(
      {
        method: request.method,
        url: request.url,
        headers: safeHeaders(request),
        body: incomingBody,
      },
      'request:in'
    );

    let response;
    try {
      response = await handler(request, context);
    } catch (err) {
      log.error(
        { err: { message: err.message, stack: err.stack }, durationMs: Date.now() - start },
        'request:error'
      );
      throw err;
    }

    const respBody = await readBodyForLog(response);

    log.info(
      {
        status: response.status,
        durationMs: Date.now() - start,
        respHeaders: Object.fromEntries(response.headers.entries()),
        body: respBody,
      },
      'request:out'
    );

    // Echo the request ID so the browser console / curl can correlate
    // a failure back to a specific server-side log entry.
    response.headers.set('x-request-id', requestId);
    return response;
  };
}
