/**
 * Proxy: ALL /api/visitor-api/* → https://stggateapi.cubeone.in/api/*
 *
 * Mirrors legacy Express app:37 + legacy proxy helper. Same passthrough
 * semantics as /api/auth-api/[...path].
 */

import { proxyTo } from '@/lib/server/proxy';
import { withLogging } from '@/lib/server/withLogging';

export const runtime = 'nodejs';

const HOST = 'stggateapi.cubeone.in';
const PREFIX = '/api';
const ROUTE = '/api/visitor-api/[...path]';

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
