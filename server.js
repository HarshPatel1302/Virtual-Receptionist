/**
 * Custom server for Next.js 16 + ws (Phase 2 — Express dropped).
 * --------------------------------------------------------------------------
 * Architecture:
 *   • Next.js owns ALL HTTP — UI under app/, every API endpoint under
 *     app/api/*. No Express, no separate backend process.
 *   • The kiosk WebSocket relay (the only thing Next.js can't natively
 *     handle in a Route Handler) runs on the SAME HTTP server via the
 *     `upgrade` event, on path `/ws/`.
 *   • Next.js HMR upgrade traffic (`/_next/webpack-hmr`, name kept by
 *     Turbopack in v16) is forwarded to `app.getUpgradeHandler()`.
 *
 * Server-state singleton (Redis connection, member registry, FCM client,
 * etc.) lives in `lib/server/state.js` and is initialised lazily on first
 * Route Handler call. The WS relay borrows it via `getServerState()` too.
 *
 * IMPORTANT: do NOT pair this with `output: 'standalone'` in next.config.js
 * — the two modes are mutually exclusive per Next.js 16 docs.
 */

// Load .env files BEFORE any other imports — Next.js's own env loader
// only runs after `nextApp.prepare()`, but our voiceServer.cjs (imported
// below) reads process.env.JWT_SECRET at module-init via the existing
// env.cjs, which throws if JWT_SECRET is missing.
//
// Order matches Next.js's precedence (most-specific first wins):
//   .env.local         → highest priority; the auto-migrated values
//   .env.production    → committed prod template (production only)
//   .env.development   → committed dev template (dev only)
//   .env               → committed shared baseline
import { config as dotenvConfig } from 'dotenv';
dotenvConfig({ path: '.env.local' });
dotenvConfig({ path: process.env.NODE_ENV === 'production' ? '.env.production' : '.env.development' });
dotenvConfig({ path: '.env' });

import { createServer } from 'node:http';
import { parse } from 'node:url';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import next from 'next';
import { logger } from './lib/server/logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Voice WS relay lives in-tree at lib/server/voiceServer.cjs (CommonJS,
// because opusscript is CJS-only). Loaded via dynamic import; Node 20+
// handles the ESM↔CJS bridge automatically.
const voiceServer = await import('./lib/server/voiceServer.cjs');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const dev = process.env.NODE_ENV !== 'production';

logger.info({ dev, port: PORT, host: HOST }, '[next-server] starting');

const nextApp = next({ dev, dir: __dirname });
await nextApp.prepare();
logger.info('[next-server] Next.js compiler ready');

// Acquire handlers AFTER prepare() — Next.js 16 throws "prepare() must be
// called before performing this operation" otherwise.
const handle = nextApp.getRequestHandler();
const upgradeHandler = nextApp.getUpgradeHandler();

// Pre-warm the server-state singleton so the first kiosk request doesn't
// pay for the cold Redis connect / member registry hydrate. Best-effort —
// if it fails we just log and let the first Route Handler retry.
try {
  const { getServerState } = await import('./lib/server/state.js');
  await getServerState();
  logger.info('[next-server] server state pre-warmed (Redis + member registry)');
} catch (err) {
  logger.warn({ err: err.message }, '[next-server] state pre-warm failed; handlers will retry');
}

// Boot the legacy WS relay on its own port (WS_PORT, default 3001) — same
// behaviour as before, frontend already knows about NEXT_PUBLIC_WS_URL.
// Phase 4 might merge this onto port 3000's upgrade event; for now keep
// the existing topology so we don't introduce a regression.
{
  const { getServerState } = await import('./lib/server/state.js');
  const { sessionStore } = await getServerState();
  voiceServer.createVoiceWss({ sessionStore });
  logger.info({ port: Number(process.env.WS_PORT) || 3001 }, '[next-server] voice WS relay listening');
}

// Pure Next.js request handler — no Express anywhere in the chain.
const server = createServer((req, res) => {
  handle(req, res, parse(req.url || '/', true));
});

// Forward Next.js HMR upgrades. Turbopack still uses the legacy
// `/_next/webpack-hmr` path name in v16.
server.on('upgrade', (req, socket, head) => {
  const { pathname } = parse(req.url || '/', true);
  if (pathname === '/_next/webpack-hmr') {
    return upgradeHandler(req, socket, head);
  }
  // Anything else — close. The kiosk WS goes to port 3001, not here.
  socket.destroy();
});

server.listen(PORT, HOST, () => {
  logger.info({ url: `http://${HOST}:${PORT}` }, '[next-server] listening (Next.js 16)');
});

// Graceful shutdown.
const shutdown = (sig) => {
  logger.info({ sig }, '[next-server] received signal, draining');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT',  () => shutdown('SIGINT'));
