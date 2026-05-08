'use client';

import React from 'react';
import {
  HugeiconsIcon,
  ShieldKeyIcon,
  HelpCircleIcon,
  Alert01Icon,
  Settings02Icon,
} from '@/lib/design/icons';

/**
 * TrustFooter
 * --------------------------------------------------------------------------
 * Persistent bottom strip that signals trust + offers escape hatches.
 *  - Left:  encryption + privacy-policy badge
 *  - Right: help (calls human concierge), panic (silent security alert)
 */
export default function TrustFooter({ onHelp, onPanic, onSettings, encrypted = true }) {
  return (
    <footer className="trust-footer" role="contentinfo">
      <div className="trust-left">
        {encrypted && (
          <span className="trust-badge encrypted">
            <HugeiconsIcon icon={ShieldKeyIcon} size={14} strokeWidth={1.5} />
            Encrypted end-to-end
          </span>
        )}
      </div>

      <div className="trust-right">
        {onSettings && (
          <button
            type="button"
            className="trust-action trust-action--mini"
            onClick={onSettings}
            aria-label="Kiosk display settings"
          >
            <HugeiconsIcon icon={Settings02Icon} size={13} strokeWidth={1.5} />
            Settings
          </button>
        )}
        <button type="button" className="trust-action" onClick={onHelp}>
          <HugeiconsIcon icon={HelpCircleIcon} size={16} strokeWidth={1.5} />
          Help
        </button>
        <button type="button" className="trust-action panic" onClick={onPanic} aria-label="Emergency / call security">
          <HugeiconsIcon icon={Alert01Icon} size={16} strokeWidth={1.5} />
          SOS
        </button>
      </div>
    </footer>
  );
}
