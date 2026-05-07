/**
 * Server-side singleton state for Next.js Route Handlers.
 * --------------------------------------------------------------------------
 * Express bootstrapped Redis + member registry once at app start. In Next.js
 * each Route Handler runs per-request, so we cache the connection promise at
 * module scope. The first request triggers connect + member-index build; all
 * subsequent requests reuse the same SessionStore instance.
 *
 * Mirrors `legacy Express app` createApp() — minus Express wiring.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import SessionStore from './infrastructure/sessionStore.cjs';
import VisitorLogStore from './infrastructure/visitorLogStore.cjs';
import {
  reloadMemberData,
  clearMemberCache,
  DEFAULT_MEMBER_DATA_PATH,
  REDIS_MEMBER_KEY,
} from './infrastructure/memberRegistry.cjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

let cachedPromise = null;

async function init() {
  const sessionStore = new SessionStore({
    redisUrl: process.env.REDIS_URL,
    ttl: 60 * 60,
  });
  await sessionStore.connect();

  const memberDataPath = DEFAULT_MEMBER_DATA_PATH;

  if (String(process.env.MEMBERS_CLEAR_CACHE_ON_BOOT || '').toLowerCase() === 'true') {
    console.log('[next-state] MEMBERS_CLEAR_CACHE_ON_BOOT=true — dropping Redis member cache.');
    await clearMemberCache(sessionStore);
  }

  let searchableCount = await reloadMemberData(sessionStore, { memberDataPath });

  // VisitorLogStore — same lifecycle as legacy Express app (load JSON file
  // unless we're in a test env).
  const visitorLogsPath = process.env.NODE_ENV === 'test'
    ? null
    : path.join(REPO_ROOT, 'visitor_logs.json');
  const visitorLogStore = new VisitorLogStore({ filePath: visitorLogsPath });
  if (visitorLogsPath) await visitorLogStore.load();

  const refreshIntervalMs = parseInt(process.env.MEMBERS_REFRESH_INTERVAL_MS || '0', 10);
  if (Number.isFinite(refreshIntervalMs) && refreshIntervalMs > 0) {
    console.log(`[next-state] Members auto-refresh interval: ${refreshIntervalMs} ms`);
    setInterval(async () => {
      try {
        searchableCount = await reloadMemberData(sessionStore, { memberDataPath });
      } catch (err) {
        console.error('[next-state] members auto-refresh failed:', err);
      }
    }, refreshIntervalMs).unref?.();
  }

  return {
    sessionStore,
    visitorLogStore,
    memberDataPath,
    redisMemberKey: REDIS_MEMBER_KEY,
    getSearchableCount: () => searchableCount,
    setSearchableCount: (n) => { searchableCount = n; },
  };
}

export async function getServerState() {
  if (!cachedPromise) {
    cachedPromise = init().catch((err) => {
      // Reset so a future request can retry rather than being stuck on a
      // poisoned promise.
      cachedPromise = null;
      throw err;
    });
  }
  return cachedPromise;
}
