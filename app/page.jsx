'use client';

import dynamic from 'next/dynamic';

/**
 * The kiosk is a single-page client app — every screen needs browser-only
 * APIs (camera, mic, WebSocket, AudioWorklet, localStorage, MediaStream).
 * There's no value in pre-rendering any of it on the server, and several
 * modules read `localStorage` at module scope (theme, auth token), which
 * throws under SSR.
 *
 * So this page is a tiny Client Component that dynamic-imports KioskApp
 * with `ssr: false`. Next.js renders nothing during SSR and hydrates the
 * full app in the browser only.
 *
 * (Note: in Next.js 16, `ssr: false` on `dynamic()` is ONLY allowed inside
 * Client Components — hence the `'use client'` at the top here.)
 */
const KioskApp = dynamic(() => import('@/components/KioskApp'), {
  ssr: false,
  loading: () => null, // kiosk shows nothing during the brief hydration window
});

export default function Page() {
  return <KioskApp />;
}
