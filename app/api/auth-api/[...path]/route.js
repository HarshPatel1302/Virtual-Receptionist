/**
 * Proxy: ALL /api/auth-api/* → https://societybackend.cubeone.in/api/*
 *
 * Mirrors legacy Express app:34 + legacy proxy helper. Headers and
 * bodies are forwarded verbatim (minus hop-by-hop). The original mount path
 * was `/auth-api/*`; we expose it as `/api/auth-api/*` here so the kiosk
 * frontend's NEXT_PUBLIC_API_BASE rewrites still resolve.
 */

import { proxyTo } from '@/lib/server/proxy';
import { withLogging } from '@/lib/server/withLogging';

export const runtime = 'nodejs';

const HOST = 'societybackend.cubeone.in';
const PREFIX = '/api';
const ROUTE = '/api/auth-api/[...path]';

export const GET = withLogging(ROUTE, async (request, { params }) => {
  return proxyTo(HOST, PREFIX, request, params);
});
export const POST = withLogging(ROUTE, async (request, { params }) => {
  return proxyTo(HOST, PREFIX, request, params);
});
export const PUT = withLogging(ROUTE, async (request, { params }) => {
  return proxyTo(HOST, PREFIX, request, params);
});
export const DELETE = withLogging(ROUTE, async (request, { params }) => {
  return proxyTo(HOST, PREFIX, request, params);
});
export const PATCH = withLogging(ROUTE, async (request, { params }) => {
  return proxyTo(HOST, PREFIX, request, params);
});
export const OPTIONS = withLogging(ROUTE, async (request, { params }) => {
  return proxyTo(HOST, PREFIX, request, params);
});
export const HEAD = withLogging(ROUTE, async (request, { params }) => {
  return proxyTo(HOST, PREFIX, request, params);
});
