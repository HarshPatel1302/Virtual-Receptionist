import React, { useEffect } from 'react';
import ActionDock from '../shell/ActionDock';
import { Button, Progress, PulseDot } from '../ui';
import {
  HugeiconsIcon,
  CheckmarkCircle02Icon,
  CallIcon,
  ArrowUp01Icon,
  ArrowRight01Icon,
  Building03Icon,
} from '../../design/icons';

/* =========================================================================
 * Finalize screens (G3 → G7).
 * ========================================================================= */

/** G3 — Sending notification */
export function NotificationSending({ residentName }) {
  return (
    <ActionDock
      eyebrow="Almost there"
      title={residentName ? `Letting ${residentName} know you're here…` : 'Sending notification…'}
    >
      <Progress />
      <p className="dock-sub">This usually takes a couple of seconds.</p>
    </ActionDock>
  );
}

/** G4 — Awaiting approval */
export function AwaitingApproval({ residentName, onCallResident, elapsedSec = 0 }) {
  const showCall = elapsedSec >= 60;
  return (
    <ActionDock
      eyebrow={<><PulseDot /> &nbsp; Notified · {residentName || 'Your host'}</>}
      title={`${residentName || 'Your host'} has been notified.`}
      sub="This usually takes under a minute. Please have a seat in the lobby."
    >
      {showCall && (
        <div className="ui-row">
          <Button variant="ghost" iconLeft={CallIcon} onClick={onCallResident}>
            Call them now
          </Button>
        </div>
      )}
    </ActionDock>
  );
}

/** G5 — Access Granted */
export function AccessGranted({ host, directions, onPass, autoTimeoutMs = 12000 }) {
  useEffect(() => {
    if (!autoTimeoutMs) return;
    const id = setTimeout(() => onPass?.(), autoTimeoutMs);
    return () => clearTimeout(id);
  }, [autoTimeoutMs, onPass]);

  return (
    <ActionDock
      eyebrow={
        <span style={{ color: 'var(--success)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} strokeWidth={1.5} />
          Welcome
        </span>
      }
      title="You're in."
      sub={host ? `${host} is expecting you.` : "Your host is expecting you."}
    >
      {directions && (
        <div className="ui-card">
          <div className="ui-row" style={{ alignItems: 'center', gap: 'var(--sp-3)' }}>
            <span className="ui-card__icon">
              <HugeiconsIcon icon={Building03Icon} size={22} strokeWidth={1.5} />
            </span>
            <div style={{ flex: 1 }}>
              <div className="ui-choice__name">{directions.summary || 'Lifts ahead'}</div>
              <div className="ui-choice__meta">
                {directions.tower ? `Tower ${directions.tower}` : ''}
                {directions.floor ? ` · Floor ${directions.floor}` : ''}
                {directions.walkSec ? ` · ${Math.round(directions.walkSec / 60)} min walk` : ''}
              </div>
            </div>
            <HugeiconsIcon icon={ArrowUp01Icon} size={28} strokeWidth={1.5} />
          </div>
        </div>
      )}

      <div className="ui-row">
        <Button variant="primary" iconRight={ArrowRight01Icon} onClick={onPass}>
          Show my pass
        </Button>
      </div>
    </ActionDock>
  );
}

/** G6 — Polite exit (denied / unavailable) */
export function PoliteExit({ host, reason, onLeaveMessage, onReschedule, onConcierge, onDone }) {
  return (
    <ActionDock
      eyebrow="A note"
      title={host ? `${host} can't see you right now.` : "Your host isn't available right now."}
      sub={reason || "It happens. Pick whichever helps and we'll handle it from here."}
    >
      <div className="ui-stack">
        <Button variant="default" onClick={onLeaveMessage}>Leave a message</Button>
        <Button variant="default" onClick={onReschedule}>Reschedule via QR</Button>
        <Button variant="default" iconLeft={CallIcon} onClick={onConcierge}>
          Call concierge
        </Button>
      </div>
      <div className="ui-row ui-row--end">
        <Button variant="ghost" onClick={onDone}>Done</Button>
      </div>
    </ActionDock>
  );
}

/** G7 — Pass / QR card */
export function QrPassCard({ pass, onDone, autoTimeoutMs = 20000 }) {
  useEffect(() => {
    if (!autoTimeoutMs) return;
    const id = setTimeout(() => onDone?.(), autoTimeoutMs);
    return () => clearTimeout(id);
  }, [autoTimeoutMs, onDone]);

  // Simple SVG QR placeholder (real QR would come from backend pass.qrSvg or a render lib)
  return (
    <ActionDock
      eyebrow="Your pass"
      title="Here's your visitor pass."
      sub="Show this at the boom barrier or lift lobby."
    >
      <div className="ui-card" style={{ alignItems: 'center', textAlign: 'center' }}>
        <div
          aria-label="QR pass"
          style={{
            width: 220, height: 220,
            background: '#fff',
            borderRadius: 12,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: '1px solid var(--border)',
            margin: '0 auto',
          }}
        >
          {pass?.qrSvg ? (
            <span dangerouslySetInnerHTML={{ __html: pass.qrSvg }} />
          ) : (
            <PlaceholderQr text={pass?.code || 'CYBERONE'} />
          )}
        </div>
        <div className="ui-choice__name" style={{ marginTop: 'var(--sp-3)' }}>
          {pass?.visitor || 'Visitor'} · {pass?.host || 'Host'}
        </div>
        <div className="ui-choice__meta">
          Valid until {pass?.validUntil || 'end of day'}
        </div>
      </div>

      <div className="ui-row ui-row--end">
        <Button variant="primary" onClick={onDone}>Done</Button>
      </div>
    </ActionDock>
  );
}

function PlaceholderQr({ text }) {
  return (
    <svg viewBox="0 0 64 64" width="200" height="200" aria-hidden="true">
      <rect width="64" height="64" fill="#fff" />
      {Array.from({ length: 64 }).map((_, i) => {
        const seed = (text.charCodeAt(i % text.length) + i * 7) & 0xff;
        const x = (i % 8) * 8;
        const y = Math.floor(i / 8) * 8;
        return seed % 3 === 0 ? <rect key={i} x={x} y={y} width="8" height="8" fill="#1A1818" /> : null;
      })}
      <rect x="0" y="0" width="16" height="16" stroke="#1A1818" strokeWidth="2" fill="#fff" />
      <rect x="48" y="0" width="16" height="16" stroke="#1A1818" strokeWidth="2" fill="#fff" />
      <rect x="0" y="48" width="16" height="16" stroke="#1A1818" strokeWidth="2" fill="#fff" />
      <rect x="4" y="4" width="8" height="8" fill="#C96342" />
      <rect x="52" y="4" width="8" height="8" fill="#C96342" />
      <rect x="4" y="52" width="8" height="8" fill="#C96342" />
    </svg>
  );
}
