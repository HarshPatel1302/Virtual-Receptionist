'use client';

import React, { useEffect, useState, useRef } from 'react';
import {
  HugeiconsIcon,
  Wifi01Icon,
  WifiOffIcon,
  AccessIcon,
  Sun03Icon,
  Moon02Icon,
  TextWrapIcon,
} from '@/lib/design/icons';
import { useTheme } from '@/lib/design/theme';

const ICON_SIZE = 22;

/**
 * StatusRail
 * --------------------------------------------------------------------------
 * Top zone (~72px). Contains:
 *  • Brand wordmark (5-tap reveals admin login)
 *  • Triple-tap on wordmark opens AdminOverlay
 *  • Live clock (HH:MM)
 *  • Language picker dropdown
 *  • Accessibility quick-toggle (cycles wheelchair / large-text / contrast)
 *  • Day/Night theme toggle
 *  • Network status pip
 */
export default function StatusRail({
  online = true,
  onOpenAdmin,
  onOpenSecretLogin,
}) {
  const { theme, cycleTheme, toggleLargeText, mode, setMode } = useTheme();
  const [now, setNow] = useState(new Date());
  const tapsRef = useRef({ count: 0, t: 0 });

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const brandTap = () => {
    const now = Date.now();
    if (now - tapsRef.current.t > 800) tapsRef.current.count = 0;
    tapsRef.current.count += 1;
    tapsRef.current.t = now;
    if (tapsRef.current.count === 3) onOpenAdmin?.();
    if (tapsRef.current.count === 5) {
      tapsRef.current.count = 0;
      onOpenSecretLogin?.();
    }
  };

  const cycleA11y = () => {
    if (mode === 'default') return setMode('wheelchair');
    if (mode === 'wheelchair') return setMode('audio-only');
    if (mode === 'audio-only') return setMode('default');
  };

  const time = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });

  return (
    <header className="status-rail" role="banner">
      <div className="status-left">
        <button className="brand-mark" onClick={brandTap} aria-label="CyberOne — tap 3× for admin">
          CyberOne
        </button>
        <span className="rail-clock mono-label">{time}</span>
      </div>

      <div className="status-right">
        <button
          type="button"
          className="rail-btn"
          onClick={cycleA11y}
          aria-label="Accessibility mode"
          aria-pressed={mode !== 'default'}
          title="Accessibility"
        >
          <HugeiconsIcon icon={AccessIcon} size={ICON_SIZE} strokeWidth={1.5} />
        </button>

        <button
          type="button"
          className="rail-btn"
          onClick={toggleLargeText}
          aria-label="Large text"
          title="Large text"
        >
          <HugeiconsIcon icon={TextWrapIcon} size={ICON_SIZE} strokeWidth={1.5} />
        </button>

        <button
          type="button"
          className="rail-btn"
          onClick={cycleTheme}
          aria-label={`Theme: ${theme}`}
          title="Theme"
        >
          <HugeiconsIcon icon={theme === 'day' ? Sun03Icon : Moon02Icon} size={ICON_SIZE} strokeWidth={1.5} />
        </button>

        <span className={`rail-net ${online ? '' : 'offline'}`} aria-live="polite">
          <span className="dot" />
          <HugeiconsIcon icon={online ? Wifi01Icon : WifiOffIcon} size={16} strokeWidth={1.5} />
          <span>{online ? 'ONLINE' : 'OFFLINE'}</span>
        </span>
      </div>
    </header>
  );
}
