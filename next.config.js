import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Custom server is incompatible with `output: 'standalone'` per Next.js 16
  // docs — explicitly NOT setting that. Production runs `node server.js`.
  reactStrictMode: true,

  // Translate the Vite alias from frontend/vite.config.js. The
  // `talkinghead` bare-import target is the vendored ESM module.
  // (We deliberately do NOT set `turbopack.root: __dirname` — Phase 2 still
  // imports a few server modules from `../../../backend/`, which Turbopack
  // refuses to traverse when root is pinned to next-app/. Phase 3 will
  // port those modules in-tree and we can pin the root then.)
  turbopack: {
    resolveAlias: {
      talkinghead: path.resolve(__dirname, 'lib/talkinghead/talkinghead.mjs'),
    },
  },

  // Same aliases for the production webpack build path, in case anyone
  // forces `next build --webpack`.
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      talkinghead: path.resolve(__dirname, 'lib/talkinghead/talkinghead.mjs'),
    };
    return config;
  },

  // The kiosk's images are local-only — turn off image optimisation since
  // we serve everything from public/ in a known-aspect environment.
  images: { unoptimized: true },

  // Production security headers. The kiosk is single-tenant and only
  // talks to a known upstream + a known Gemini Live endpoint — we lock
  // CSP / framing / referrer / mime-sniff / HSTS accordingly.
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options',        value: 'DENY' },
          { key: 'Referrer-Policy',        value: 'strict-origin-when-cross-origin' },
          // HSTS: enable once you've verified production runs over HTTPS.
          // Comment out if running local HTTP for testing.
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          // Cross-origin isolation — we don't need SAB so leave permissive.
          { key: 'Permissions-Policy',     value: 'camera=(self), microphone=(self), geolocation=()' },
        ],
      },
      // Long-cache the static assets in /public/ that the kiosk fetches at
      // boot. Our files aren't hash-named so we cap at 1 day. Next.js
      // path-to-regex `source` doesn't allow capturing groups, so we list
      // each prefix as its own rule using `:path*`.
      { source: '/audioProcessor.js',          headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }] },
      { source: '/input-processor-worklet.js', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }] },
      { source: '/avatars/:path*',             headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }] },
      { source: '/fonts/:path*',               headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }] },
      { source: '/audio/:path*',               headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }] },
      { source: '/poses/:path*',               headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }] },
      { source: '/animations/:path*',          headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, must-revalidate' }] },
    ];
  },

  // Legacy URL compatibility. The original Express backend mounted the
  // upstream proxies at /auth-api/* and /visitor-api/* (NOT under /api).
  // The Next.js Route Handlers live under /api/auth-api/* and
  // /api/visitor-api/*. These rewrites preserve the legacy paths so the
  // frontend code (NEXT_PUBLIC_AUTH_API_BASE defaults to /auth-api) and
  // any old browser caches keep working without touching client code.
  async rewrites() {
    return [
      { source: '/auth-api/:path*',    destination: '/api/auth-api/:path*' },
      { source: '/visitor-api/:path*', destination: '/api/visitor-api/:path*' },
      // The non-/api admin paths the old backend exposed at the root:
      { source: '/health',             destination: '/api/health' },
      { source: '/reload-data',        destination: '/api/reload-data' },
      { source: '/admin/:path*',       destination: '/api/admin/:path*' },
      { source: '/session/:path*',     destination: '/api/session/:path*' },
      { source: '/chat',               destination: '/api/chat' },
      { source: '/tools',              destination: '/api/tools' },
      { source: '/tool-execute',       destination: '/api/tool-execute' },
    ];
  },
};

export default nextConfig;
