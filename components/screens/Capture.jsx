'use client';

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import ActionDock from '../shell/ActionDock';
import { Button, Field, OtpInput, Stepper, TouchKeyboard, Tag } from '../ui';
import {
  HugeiconsIcon,
  ArrowRight01Icon,
  Cancel01Icon,
  ArrowLeft01Icon,
  Tick02Icon,
  Camera01Icon,
} from '@/lib/design/icons';

/* =========================================================================
 * Visitor data capture (F in plan) + biometric capture (G1/G2).
 * ========================================================================= */

/** F1 — Progressive single-field capture (Name → Mobile → Purpose) */
export function ProgressiveField({ visitor, onNext, onBack }) {
  const stages = ['name', 'mobile', 'purpose'];
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState({ ...visitor });
  const key = stages[step];

  const labels = {
    name:    { eyebrow: 'Step 1 of 3', title: 'What name should I use?', placeholder: 'e.g. Rohan Mehta', kbd: 'text' },
    mobile:  { eyebrow: 'Step 2 of 3', title: 'A mobile number, in case we need to reach you.', placeholder: '10-digit mobile', kbd: 'numeric' },
    purpose: { eyebrow: 'Step 3 of 3', title: 'And what brings you in today?', placeholder: 'e.g. Quarterly review', kbd: 'text' },
  };

  const valid = key === 'mobile'
    ? /^\d{10}$/.test(draft.mobile || '')
    : (draft[key] || '').trim().length >= 2;

  const captured = [
    draft.name && step > 0 && `Name: ${draft.name}`,
    draft.mobile && step > 1 && `Phone: ${draft.mobile}`,
  ].filter(Boolean);

  const next = () => {
    if (step < stages.length - 1) setStep(s => s + 1);
    else onNext?.(draft);
  };
  const back = () => {
    if (step === 0) onBack?.();
    else setStep(s => s - 1);
  };

  return (
    <ActionDock eyebrow={labels[key].eyebrow} title={labels[key].title}>
      {captured.length > 0 && (
        <div className="ui-tagrow">
          {captured.map(t => <Tag key={t}>{t}</Tag>)}
        </div>
      )}

      <Field
        label={key.toUpperCase()}
        value={draft[key] || ''}
        onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))}
        placeholder={labels[key].placeholder}
        inputMode={labels[key].kbd === 'numeric' ? 'numeric' : 'text'}
        autoFocus
        maxLength={key === 'mobile' ? 10 : 80}
      />

      <TouchKeyboard
        value={draft[key] || ''}
        onChange={v => setDraft(d => ({ ...d, [key]: v }))}
        onSubmit={() => valid && next()}
        numericOnly={labels[key].kbd === 'numeric'}
      />

      <div className="ui-row ui-row--space">
        <Button variant="ghost" iconLeft={ArrowLeft01Icon} onClick={back}>
          Back
        </Button>
        <Button
          variant="primary"
          iconRight={ArrowRight01Icon}
          disabled={!valid}
          onClick={next}
        >
          Continue
        </Button>
      </div>
    </ActionDock>
  );
}

/** F2 — Mobile OTP verify */
export function OtpVerify({ mobile, onVerify, onResend, onSkip }) {
  const [otp, setOtp] = useState('');
  const [seconds, setSeconds] = useState(30);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = setTimeout(() => setSeconds(s => s - 1), 1000);
    return () => clearTimeout(id);
  }, [seconds]);
  return (
    <ActionDock
      eyebrow="One quick check"
      title={`We sent a 6-digit code to ${mobile || 'your phone'}.`}
      sub="Enter it below to verify it's really you."
    >
      <OtpInput length={6} value={otp} onChange={setOtp} />

      <div className="ui-row ui-row--space">
        <Button variant="ghost" disabled={seconds > 0} onClick={() => { setSeconds(30); onResend?.(); }}>
          {seconds > 0 ? `Resend in ${seconds}s` : 'Resend code'}
        </Button>
        <Button
          variant="primary"
          iconRight={ArrowRight01Icon}
          disabled={otp.length < 6}
          onClick={() => onVerify?.(otp)}
        >
          Verify &amp; continue
        </Button>
      </div>

      {onSkip && (
        <div className="ui-row ui-row--end">
          <Button variant="ghost" onClick={onSkip}>Skip for now</Button>
        </div>
      )}
    </ActionDock>
  );
}

/** F3 — Group size stepper */
export function GroupStepper({ value = 1, onChange, onContinue, onSkip }) {
  return (
    <ActionDock
      eyebrow="Anyone with you?"
      title="How many guests in total?"
      sub="The pass and notification will reflect the full party."
    >
      <div className="ui-row" style={{ justifyContent: 'center' }}>
        <Stepper value={value} min={1} max={10} onChange={onChange} />
      </div>

      <div className="ui-row ui-row--space" style={{ marginTop: 'var(--sp-3)' }}>
        <Button variant="ghost" onClick={onSkip}>It's just me</Button>
        <Button variant="primary" iconRight={ArrowRight01Icon} onClick={onContinue}>
          Continue
        </Button>
      </div>
    </ActionDock>
  );
}

/* ---------- Biometric capture overlay ---------- */

/**
 * BiometricFrame
 * Renders INSIDE the action dock (right column on landscape kiosks) — not
 * as a full-bleed overlay. Layout:
 *   eyebrow  "Biometric capture"
 *   title    "Look at me — capturing in"
 *   circular reticle with live <video>
 *   pulsing 3-2-1 number underneath
 *
 * `videoRef` MUST be wired to the live MediaStream the parent set up.
 * `count` is the 3 → 2 → 1 countdown driven by handleRegistration.
 */
export function BiometricFrame({ videoRef, count, caption }) {
  // After the visible 3-2-1 finishes (count drops to 0), the worklet flow
  // is still uploading + writing + sending FCM for ~3-5 s. Swap the title
  // so the visitor sees forward progress, not a frozen video.
  const isCountingDown = typeof count === 'number' && count > 0;
  const titleText = isCountingDown
    ? (caption || 'Look at me — capturing in')
    : 'Got it — saving your details…';

  return (
    <ActionDock
      eyebrow="Biometric capture"
      title={titleText}
    >
      <motion.div
        className="bio-frame"
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1,    opacity: 1 }}
        transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
        style={{
          // Override the shell.css default (which sized for a full-bleed
          // overlay). Sized to fit the dock column comfortably.
          width: 'min(36vmin, 280px)',
          aspectRatio: 1,
        }}
      >
        <video ref={videoRef} autoPlay muted playsInline />
        <span className="bio-corner tl" />
        <span className="bio-corner tr" />
        <span className="bio-corner bl" />
        <span className="bio-corner br" />
      </motion.div>

      {/* Big pulsing countdown digit — each tick is a fresh keyed motion node
          so AnimatePresence sequences scale-in / scale-out per digit. */}
      <AnimatePresence mode="wait">
        {typeof count === 'number' && count > 0 && (
          <motion.div
            key={count}
            aria-live="assertive"
            initial={{ scale: 0.55, opacity: 0 }}
            animate={{ scale: 1,    opacity: 1 }}
            exit={{    scale: 1.35, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 22 }}
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 'clamp(40px, 5vmin, 64px)',
              color: 'var(--accent)',
              fontVariantNumeric: 'tabular-nums',
              fontWeight: 600,
              lineHeight: 1,
            }}
          >
            {count}
          </motion.div>
        )}
      </AnimatePresence>
    </ActionDock>
  );
}

/** G2 — Photo retake gate */
export function PhotoRetake({ thumbUrl, onAccept, onRetake }) {
  return (
    <ActionDock
      eyebrow="Looks good?"
      title="Quick look at your photo."
      sub="Use it as your visitor pass — or take another."
    >
      <div className="ui-row" style={{ justifyContent: 'center' }}>
        {thumbUrl ? (
          <img
            src={thumbUrl}
            alt="Captured"
            style={{
              width: 'min(40vmin, 240px)',
              aspectRatio: '1',
              borderRadius: 12,
              objectFit: 'cover',
              border: '1px solid var(--border)',
            }}
          />
        ) : (
          <div
            className="ui-card__icon"
            style={{ width: 120, height: 120 }}
          >
            <HugeiconsIcon icon={Camera01Icon} size={36} strokeWidth={1.5} />
          </div>
        )}
      </div>
      <div className="ui-row ui-row--space">
        <Button variant="ghost" iconLeft={Cancel01Icon} onClick={onRetake}>
          Retake
        </Button>
        <Button variant="primary" iconLeft={Tick02Icon} onClick={onAccept}>
          Use this photo
        </Button>
      </div>
    </ActionDock>
  );
}
