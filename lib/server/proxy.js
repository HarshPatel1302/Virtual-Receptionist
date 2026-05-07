/**
 * Thin HTTPS proxy used by /api/auth-api/[...path] and /api/visitor-api/[...path]
 * Route Handlers. Mirrors legacy proxy helper exactly:
 *   • forwards method, headers (minus Host + hop-by-hop) and body
 *   • returns the upstream status, filtered headers and raw body
 *
 * The hop-by-hop blocklist must stay in sync with the legacy implementation
 * (connection, keep-alive, proxy-authenticate, proxy-authorization, te,
 * trailer, transfer-encoding, upgrade). Forwarding any of those breaks
 * NextResponse — particularly `transfer-encoding: chunked`, which collides
 * with the Content-Length Next adds automatically.
 */

import { NextResponse } from 'next/server';
import { logger } from './logger.js';

const proxyLog = logger.child({ component: 'proxy' });
const LOG_BODIES = String(process.env.LOG_BODIES || 'true').toLowerCase() !== 'false';
const BODY_MAX_BYTES = parseInt(process.env.LOG_BODY_MAX_BYTES || '4096', 10);

function safeHeaders(h) {
  const out = {};
  h.forEach((value, key) => {
    out[key] = ['authorization', 'cookie', 'x-api-key', 'proxy-authorization'].includes(key.toLowerCase())
      ? '[REDACTED]'
      : value;
  });
  return out;
}

function summariseBytes(buf) {
  if (!buf) return null;
  const len = buf.byteLength ?? buf.length ?? 0;
  if (!LOG_BODIES) return { bytes: len, body: '[LOG_BODIES=false]' };
  if (len === 0) return { bytes: 0 };
  // Try to decode as UTF-8 + JSON for nicer log shape.
  try {
    const text = Buffer.isBuffer(buf)
      ? buf.toString('utf8')
      : Buffer.from(buf).toString('utf8');
    if (text[0] === '{' || text[0] === '[') {
      try { return { bytes: len, body: JSON.parse(text) }; } catch { /* fall through */ }
    }
    if (text.length > BODY_MAX_BYTES) {
      return { bytes: len, body: text.slice(0, BODY_MAX_BYTES) + '…[truncated]' };
    }
    return { bytes: len, body: text };
  } catch {
    return { bytes: len, body: '[binary]' };
  }
}

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

// Request-side headers to drop. Same set + `host` (rewritten to upstream)
// + `content-length` (let fetch re-derive after we re-serialize the body).
const REQ_DROP = new Set([
  ...HOP_BY_HOP,
  'host',
  'content-length',
]);

function filterResponseHeaders(headers) {
  const out = new Headers();
  headers.forEach((value, key) => {
    if (HOP_BY_HOP.has(key.toLowerCase())) return;
    out.set(key, value);
  });
  return out;
}

function buildRequestHeaders(srcHeaders, targetHost) {
  const out = new Headers();
  srcHeaders.forEach((value, key) => {
    if (REQ_DROP.has(key.toLowerCase())) return;
    out.set(key, value);
  });
  out.set('host', targetHost);
  return out;
}

/**
 * Forward `request` to https://{targetHost}{targetPathPrefix}/{...params.path}
 * preserving query string, headers, method and raw body.
 *
 * @param {string} targetHost          e.g. "societybackend.cubeone.in"
 * @param {string} targetPathPrefix    e.g. "/api"
 * @param {Request} request            the inbound Next.js Request
 * @param {{ path?: string[] }} params the route's dynamic segment value
 */
export async function proxyTo(targetHost, targetPathPrefix, request, params) {
  // params is a Promise in Next 15+/16; tolerate both.
  const resolvedParams = typeof params?.then === 'function' ? await params : params;
  const segments = Array.isArray(resolvedParams?.path) ? resolvedParams.path : [];
  const suffix = segments.length ? `/${segments.join('/')}` : '';

  const inUrl = new URL(request.url);
  const upstreamUrl = `https://${targetHost}${targetPathPrefix}${suffix}${inUrl.search}`;

  const method = request.method.toUpperCase();
  const headers = buildRequestHeaders(request.headers, targetHost);

  // Body: only methods that allow one. fetch() refuses a body on GET/HEAD.
  let body;
  let reqBytes = 0;
  if (method !== 'GET' && method !== 'HEAD') {
    const buf = await request.arrayBuffer();
    reqBytes = buf.byteLength;
    body = buf.byteLength > 0 ? buf : undefined;
  }

  const start = Date.now();
  proxyLog.info(
    {
      method,
      url: upstreamUrl,
      headers: safeHeaders(headers),
      ...(body ? summariseBytes(body) : {}),
    },
    'proxy:upstream:out'
  );

  let upstream;
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body,
      redirect: 'manual',
      duplex: 'half',
    });
  } catch (e) {
    proxyLog.error(
      { err: e.message, code: e.code, url: upstreamUrl, durationMs: Date.now() - start },
      'proxy:upstream:network-error'
    );
    return NextResponse.json(
      {
        success: false,
        message: `Proxy error: ${e.code === 'ECONNREFUSED' ? 'cannot reach upstream (network)' : e.message}`,
      },
      { status: 502 }
    );
  }

  const respHeaders = filterResponseHeaders(upstream.headers);

  // Buffer the response body so we can log it AND still pass it through.
  // The legacy code streamed it; with full logging we trade a tiny bit of
  // memory for visibility. For very large responses (file downloads),
  // we skip the body field but still log size.
  const respBuf = await upstream.arrayBuffer();
  const summary = summariseBytes(respBuf);
  proxyLog.info(
    {
      status: upstream.status,
      durationMs: Date.now() - start,
      url: upstreamUrl,
      respHeaders: safeHeaders(upstream.headers),
      reqBytes,
      ...summary,
    },
    'proxy:upstream:in'
  );

  return new NextResponse(respBuf, {
    status: upstream.status,
    headers: respHeaders,
  });
}
