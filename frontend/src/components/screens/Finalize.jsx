import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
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

/** G3 — Sending notification (legacy, kept for QR / cab modes) */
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

/**
 * G3 (visitor flow) — LobbyHandoffSplash
 *
 * Full-bleed premium thank-you screen shown after the photo has been
 * captured + uploaded and the bot has spoken its closing line. Replaces
 * the old NOTIFY → AWAITING → GRANTED/PASS chain for the visitor flow.
 *
 * Anatomy (top to bottom):
 *   1. Animated checkmark icon (scale spring on mount)
 *   2. "Thank you for visiting." headline
 *   3. Sub-line crediting the host + the lobby instruction
 *   4. SVG circular ring counting down `durationMs` to zero — both visual
 *      ring sweep and a numeric "5 · 4 · 3 · 2 · 1" inside it
 *
 * The component is purely visual: the actual session-end timer lives in
 * App.jsx (endSession). We just show a synchronized visual, calling
 * `onComplete` exactly once when the ring reaches zero so the parent can
 * trigger the reload at the same moment.
 */
export function LobbyHandoffSplash({
  hostName,
  visitorName,
  durationMs = 5000,
  onComplete,
}) {
  const totalSec = Math.round(durationMs / 1000);
  const [secondsLeft, setSecondsLeft] = useState(totalSec);

  useEffect(() => {
    const startedAt = Date.now();
    const tick = () => {
      const elapsed = Date.now() - startedAt;
      const remain = Math.max(0, durationMs - elapsed);
      const sec = Math.ceil(remain / 1000);
      setSecondsLeft(sec);
      if (remain <= 0) {
        onComplete?.();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    let raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [durationMs, onComplete]);

  // SVG ring geometry
  const SIZE = 132;
  const STROKE = 5;
  const R = (SIZE - STROKE) / 2;
  const C = 2 * Math.PI * R;

  return (
    <motion.div
      className="lobby-splash"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      style={{
        position: 'absolute', inset: 0,
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        gap: 'var(--sp-5)',
        background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.04), transparent 70%)',
        pointerEvents: 'none',
        textAlign: 'center',
        padding: 'var(--sp-6)',
      }}
    >
      {/* 1. Checkmark badge */}
      <motion.div
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ delay: 0.05, type: 'spring', stiffness: 260, damping: 22 }}
        style={{
          width: 88, height: 88, borderRadius: '50%',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(60, 168, 110, 0.14)',
          border: '1px solid rgba(60, 168, 110, 0.55)',
          color: 'var(--success, #3CA86E)',
          boxShadow: '0 0 0 8px rgba(60, 168, 110, 0.06)',
        }}
      >
        <HugeiconsIcon icon={CheckmarkCircle02Icon} size={44} strokeWidth={1.5} />
      </motion.div>

      {/* 2 + 3. Headline + sub */}
      <motion.div
        initial={{ y: 12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.18, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        style={{ maxWidth: 560 }}
      >
        <div style={{
          fontSize: 'var(--fs-h1, 34px)',
          fontWeight: 600, letterSpacing: '-0.01em',
          color: 'var(--fg, #f5f5f4)',
          marginBottom: 'var(--sp-3)',
        }}>
          {visitorName ? `Thank you, ${visitorName}.` : 'Thank you for visiting.'}
        </div>
        <div style={{
          fontSize: 'var(--fs-body, 17px)',
          color: 'var(--fg-muted, rgba(245,245,244,0.72))',
          lineHeight: 1.5,
        }}>
          {hostName
            ? <>We've notified <strong style={{ color: 'var(--fg)' }}>{hostName}</strong>. Please wait in the lobby — they'll be with you shortly.</>
            : <>We've notified your host. Please wait in the lobby — they'll be with you shortly.</>}
        </div>
      </motion.div>

      {/* 4. Visible countdown ring */}
      <motion.div
        initial={{ scale: 0.92, opacity: 0 }}
        animate={{ scale: 1,    opacity: 1 }}
        transition={{ delay: 0.32, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        style={{ position: 'relative', width: SIZE, height: SIZE }}
        aria-label={`Closing in ${secondsLeft} seconds`}
      >
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`}>
          {/* track */}
          <circle
            cx={SIZE / 2} cy={SIZE / 2} r={R}
            fill="none"
            stroke="rgba(245,245,244,0.10)"
            strokeWidth={STROKE}
          />
          {/* sweep — animates from full to empty over durationMs */}
          <motion.circle
            cx={SIZE / 2} cy={SIZE / 2} r={R}
            fill="none"
            stroke="var(--accent, #C96342)"
            strokeWidth={STROKE}
            strokeLinecap="round"
            initial={{ strokeDashoffset: 0 }}
            animate={{ strokeDashoffset: C }}
            transition={{ duration: durationMs / 1000, ease: 'linear' }}
            style={{
              strokeDasharray: C,
              transform: `rotate(-90deg)`,
              transformOrigin: '50% 50%',
            }}
          />
        </svg>
        {/* numeric center */}
        <motion.div
          key={secondsLeft}
          initial={{ scale: 0.85, opacity: 0 }}
          animate={{ scale: 1,    opacity: 1 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: 'absolute', inset: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 38, fontWeight: 600,
            fontVariantNumeric: 'tabular-nums',
            color: 'var(--fg, #f5f5f4)',
          }}
        >
          {secondsLeft}
        </motion.div>
      </motion.div>
    </motion.div>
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
