'use client';

import React, { useEffect, useState } from 'react';
import ActionDock from '../shell/ActionDock';
import { Button, Sheet, Card } from '../ui';
import {
  HugeiconsIcon,
  WifiOffIcon,
  AlertCircleIcon,
  Alert01Icon,
  CallIcon,
  ClockIcon,
  Cancel01Icon,
  ArrowRight01Icon,
  QrCode01Icon,
  PackageIcon,
  CarIcon,
  Settings02Icon,
  Logout01Icon,
} from '@/lib/design/icons';

/* =========================================================================
 * Edge & cross-cutting screens (H in plan).
 * ========================================================================= */

/** H1 — Idle timeout banner shown briefly before reset */
export function IdleTimeoutBanner({ onStay, secondsLeft = 10 }) {
  return (
    <Sheet eyebrow="Still there?" title={`Resetting in ${secondsLeft}s`} dismissable={false}>
      <p className="dock-sub">Touch anywhere to keep going, or we'll start fresh.</p>
      <div className="ui-row ui-row--end" style={{ marginTop: 'var(--sp-4)' }}>
        <Button variant="primary" onClick={onStay}>I'm still here</Button>
      </div>
    </Sheet>
  );
}

/** H3 — Network offline banner (lives in dock) */
export function OfflineBanner() {
  return (
    <ActionDock
      eyebrow={
        <span style={{ color: 'var(--warning)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <HugeiconsIcon icon={WifiOffIcon} size={14} strokeWidth={1.5} />
          Limited connectivity
        </span>
      }
      title="I'm running on local memory."
      sub="Your visit will sync the moment we're back online — no need to wait."
    />
  );
}

/** H4 — API error sheet */
export function ErrorCard({ message, onRetry, onConcierge, onDismiss }) {
  return (
    <Sheet
      onDismiss={onDismiss}
      eyebrow={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <HugeiconsIcon icon={AlertCircleIcon} size={14} strokeWidth={1.5} />
          Something on our end
        </span>
      }
      title="Sorry — let's try that again."
    >
      <p className="dock-sub">{message || "We hit a small hiccup. It's not your fault."}</p>
      <div className="ui-row ui-row--space" style={{ marginTop: 'var(--sp-4)' }}>
        <Button variant="ghost" iconLeft={CallIcon} onClick={onConcierge}>
          Call concierge
        </Button>
        <Button variant="primary" iconRight={ArrowRight01Icon} onClick={onRetry}>
          Try again
        </Button>
      </div>
    </Sheet>
  );
}

/** H5 — Panic / emergency confirmation */
export function PanicConfirm({ onConfirm, onCancel }) {
  const [count, setCount] = useState(3);
  useEffect(() => {
    if (count <= 0) { onConfirm?.(); return; }
    const id = setTimeout(() => setCount(c => c - 1), 1000);
    return () => clearTimeout(id);
  }, [count, onConfirm]);

  return (
    <Sheet
      onDismiss={onCancel}
      eyebrow={
        <span style={{ color: 'var(--critical)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <HugeiconsIcon icon={Alert01Icon} size={14} strokeWidth={1.5} />
          Emergency
        </span>
      }
      title="Calling security…"
    >
      <p className="dock-sub">
        Help is on the way. Stay calm — security has been silently alerted and is heading here now.
      </p>
      <div className="ui-row" style={{ alignItems: 'center', gap: 'var(--sp-4)', marginTop: 'var(--sp-4)' }}>
        <span className="ui-countdown" style={{ fontSize: 64 }}>{Math.max(count, 0)}</span>
        <Button variant="ghost" iconLeft={Cancel01Icon} onClick={onCancel}>
          Cancel — false alarm
        </Button>
      </div>
    </Sheet>
  );
}

/** H6 — After-hours attract loop */
export function AfterHoursAttract({ onCallSecurity }) {
  return (
    <ActionDock
      eyebrow={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <HugeiconsIcon icon={ClockIcon} size={14} strokeWidth={1.5} />
          After-hours mode
        </span>
      }
      title="Reception is closed for the evening."
      sub="Tap below to reach night security — they'll be right with you."
    >
      <div className="ui-row">
        <Button variant="primary" size="lg" iconLeft={CallIcon} onClick={onCallSecurity}>
          Call night security
        </Button>
      </div>
    </ActionDock>
  );
}

/** Quick-mode shortcuts shown in dock for delivery / cab / QR */
export function QrScanScreen({ onCancel, onSimulateOk }) {
  return (
    <ActionDock
      eyebrow="Scan your invite"
      title="Hold your QR code up to the camera."
      sub="It usually takes a second."
    >
      <div className="bio-frame" style={{ width: 220, height: 220, margin: '0 auto', background: 'var(--bg-recessed)' }}>
        <span className="bio-corner tl" />
        <span className="bio-corner tr" />
        <span className="bio-corner bl" />
        <span className="bio-corner br" />
        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <HugeiconsIcon icon={QrCode01Icon} size={64} strokeWidth={1.5} />
        </div>
      </div>
      <div className="ui-row ui-row--space">
        <Button variant="ghost" iconLeft={Cancel01Icon} onClick={onCancel}>Cancel</Button>
        {onSimulateOk && (
          <Button variant="ghost" onClick={onSimulateOk}>
            (dev) simulate scanned
          </Button>
        )}
      </div>
    </ActionDock>
  );
}

export function DeliveryScreen({ onSubmit, onCancel }) {
  const [vendor, setVendor] = useState('');
  const [unit, setUnit] = useState('');
  return (
    <ActionDock
      eyebrow="Delivery / vendor"
      title="A few quick details and we'll let them know."
    >
      <div className="ui-stack">
        <div className="ui-field">
          <span className="ui-field__label">Vendor / company</span>
          <input className="ui-field__input" value={vendor} onChange={e => setVendor(e.target.value)} placeholder="e.g. BlueDart, Urban Company" />
        </div>
        <div className="ui-field">
          <span className="ui-field__label">Recipient unit</span>
          <input className="ui-field__input" value={unit} onChange={e => setUnit(e.target.value)} placeholder="e.g. Tower B, 1204" />
        </div>
      </div>
      <div className="ui-row ui-row--space">
        <Button variant="ghost" iconLeft={Cancel01Icon} onClick={onCancel}>Back</Button>
        <Button
          variant="primary"
          iconRight={ArrowRight01Icon}
          disabled={!vendor.trim() || !unit.trim()}
          onClick={() => onSubmit?.({ vendor, unit })}
        >
          Notify recipient
        </Button>
      </div>
    </ActionDock>
  );
}

export function CabScreen({ onSubmit, onCancel }) {
  const [unit, setUnit] = useState('');
  return (
    <ActionDock
      eyebrow="Cab pickup"
      title="Whose unit is the pickup for?"
      sub="We'll let them know the cab has arrived. No photo needed."
    >
      <div className="ui-stack">
        <div className="ui-field">
          <span className="ui-field__label">Resident unit</span>
          <input className="ui-field__input" value={unit} onChange={e => setUnit(e.target.value)} placeholder="e.g. Tower B, 1204" />
        </div>
      </div>
      <div className="ui-row ui-row--space">
        <Button variant="ghost" iconLeft={Cancel01Icon} onClick={onCancel}>Back</Button>
        <Button
          variant="primary"
          iconRight={ArrowRight01Icon}
          iconLeft={CarIcon}
          disabled={!unit.trim()}
          onClick={() => onSubmit?.({ unit })}
        >
          Notify cab
        </Button>
      </div>
    </ActionDock>
  );
}

/** H10 — Admin overlay (triple-tap on logo) */
export function AdminOverlay({ open, onClose, onLogout, onEndSession, onReprintPass, onMute, sessionId }) {
  if (!open) return null;
  return (
    <Sheet onDismiss={onClose} eyebrow="Admin · CyberOne" title="Kiosk controls">
      <p className="dock-sub" style={{ marginBottom: 'var(--sp-4)' }}>
        Session <code style={{ fontFamily: 'var(--font-mono)' }}>{sessionId || '—'}</code>
      </p>

      <div className="ui-card-grid">
        <Card icon={Settings02Icon} title="End current session" onClick={onEndSession} />
        <Card icon={QrCode01Icon} title="Re-print last pass" onClick={onReprintPass} />
        <Card icon={Alert01Icon} title="Mute kiosk audio" onClick={onMute} />
        <Card icon={Logout01Icon} title="Sign out kiosk" onClick={onLogout} />
      </div>
    </Sheet>
  );
}
