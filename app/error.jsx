'use client';

import { useEffect } from 'react';

/**
 * Global error boundary — catches any unhandled error inside the kiosk
 * client tree and presents a calm, single-button recovery UI rather than
 * Next.js's default white-screen-with-stack-trace. The kiosk is unattended
 * in a public lobby, so the recovery path is "auto-reload after 5 s".
 *
 * Logs the error + digest to console so on-site debugging via the kiosk's
 * DevTools (admin overlay) still surfaces what went wrong.
 */
export default function GlobalError({ error, reset }) {
  useEffect(() => {
    console.error('[kiosk] global error:', error);
    // Auto-recover: 5 s pause to let the visitor see the message, then a
    // hard reload to clear any in-memory state corruption.
    const t = setTimeout(() => {
      try { window.location.reload(); } catch (_) { /* best effort */ }
    }, 5000);
    return () => clearTimeout(t);
  }, [error]);

  return (
    <div
      role="alert"
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#14110F',
        color: '#F5F0EA',
        textAlign: 'center',
        padding: 24,
        gap: 16,
        fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <div style={{ fontSize: 24, fontWeight: 600 }}>One moment please.</div>
      <div style={{ fontSize: 16, opacity: 0.7, maxWidth: 480 }}>
        The reception desk is restarting. You'll be back in a few seconds.
      </div>
      <button
        onClick={() => reset()}
        style={{
          marginTop: 12,
          padding: '12px 20px',
          fontSize: 16,
          color: '#14110F',
          background: '#F5F0EA',
          border: 'none',
          borderRadius: 999,
          cursor: 'pointer',
        }}
      >
        Try again
      </button>
      {error?.digest ? (
        <div style={{ fontSize: 11, opacity: 0.4, marginTop: 24 }}>
          ref: {error.digest}
        </div>
      ) : null}
    </div>
  );
}
