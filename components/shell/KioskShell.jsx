'use client';

import React, { useEffect } from 'react';
import StatusRail from './StatusRail';
import TrustFooter from './TrustFooter';
import './shell.css';

/**
 * KioskShell
 * --------------------------------------------------------------------------
 * Top-level frame. Renders the universal background (kept as
 * /public/New_bg.png) plus four immutable zones:
 *   1. <StatusRail/>  (top)
 *   2. children: avatar stage         (provided by parent)
 *   3. children: action dock          (provided by parent)
 *   4. <TrustFooter/> (bottom)
 *
 * The shell also stamps `data-state` on <html> so CSS can subtly adapt the
 * halo / overlay tone per kiosk state.
 */
export default function KioskShell({
  state,
  online,
  uiMode = 'avatar',
  onOpenAdmin,
  onOpenSecretLogin,
  onHelp,
  onPanic,
  onSettings,
  children,
}) {
  useEffect(() => {
    document.documentElement.setAttribute('data-state', state || 'attract');
  }, [state]);

  return (
    <div className="kiosk-shell" data-ui-mode={uiMode}>
      <div className="kiosk-bg" aria-hidden="true" />
      <div className="kiosk-bg-tone" aria-hidden="true" />

      <StatusRail
        online={online}
        onOpenAdmin={onOpenAdmin}
        onOpenSecretLogin={onOpenSecretLogin}
      />

      {children}

      <TrustFooter onHelp={onHelp} onPanic={onPanic} onSettings={onSettings} />
    </div>
  );
}
