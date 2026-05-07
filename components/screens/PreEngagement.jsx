'use client';

import React, { useEffect, useState } from 'react';
import ActionDock from '../shell/ActionDock';
import { Button, Pill, Card, IdleDots, Sheet } from '../ui';
import {
  HugeiconsIcon,
  UserIcon,
  UserGroupIcon,
  QrCode01Icon,
  PackageIcon,
  CarIcon,
  ShieldKeyIcon,
  Camera01Icon,
  Mic01Icon,
  LockIcon,
  ArrowRight01Icon,
  Cancel01Icon,
  Globe02Icon,
} from '@/lib/design/icons';
import { LANGUAGES, useTheme } from '@/lib/design/theme';

/* =========================================================================
 * Pre-engagement screens: IdleAttract → Wake → Language → Consent → Mode
 * Section A/B/C of the redesign plan.
 * ========================================================================= */

const TAGLINES = [
  'Welcome to CyberOne.',
  'How may we help you today.',
  'Your visit, gracefully handled.',
];

/** A1 — Idle Attract (no visitor) */
export function IdleAttract({ onApproach }) {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setIdx(i => (i + 1) % TAGLINES.length), 6000);
    return () => clearInterval(id);
  }, []);
  return (
    <ActionDock eyebrow={<>Standing by<IdleDots /></>}>
      <p className="display" style={{ fontSize: 'var(--fs-h1)', margin: 0 }}>
        {TAGLINES[idx]}
      </p>
      <p className="dock-sub">Tap below to start — I'll take it from there.</p>
      <div className="ui-row">
        <Button
          variant="primary"
          size="lg"
          iconRight={ArrowRight01Icon}
          onClick={onApproach}
        >
          Tap to begin
        </Button>
      </div>
    </ActionDock>
  );
}

/** A2 — Approach Wake */
export function ApproachWake({ onContinue, onLeave }) {
  return (
    <ActionDock
      eyebrow="Hello"
      title="Welcome. I'm Priya, your virtual concierge."
      sub="I'll help you reach the right person — it'll take under a minute."
    >
      <div className="ui-row">
        <Button variant="primary" size="lg" iconRight={ArrowRight01Icon} onClick={onContinue}>
          Let's begin
        </Button>
        <Button variant="ghost" onClick={onLeave}>Not now</Button>
      </div>
    </ActionDock>
  );
}

/** A3 — Language Picker */
export function LanguagePicker({ onPick }) {
  const { lang, setLang } = useTheme();
  const choose = (code) => {
    setLang(code);
    onPick?.(code);
  };
  return (
    <ActionDock
      eyebrow="Step 1 of 4 · Language"
      title="Pick the language you're comfortable with."
      sub="You can also just speak — I'll match your language."
    >
      <div className="ui-pill-row">
        {LANGUAGES.map(l => (
          <Pill key={l.code} active={lang === l.code} onClick={() => choose(l.code)}>
            <HugeiconsIcon icon={Globe02Icon} size={16} strokeWidth={1.5} />
            {l.label}
          </Pill>
        ))}
      </div>
      <div className="ui-row" style={{ marginTop: 'var(--sp-3)' }}>
        <Button variant="primary" iconRight={ArrowRight01Icon} onClick={() => choose(lang)}>
          Continue
        </Button>
      </div>
    </ActionDock>
  );
}

/** B — Privacy & Consent Sheet */
export function ConsentSheet({ onAccept, onDecline }) {
  return (
    <Sheet
      eyebrow="Step 2 of 4 · Before we start"
      title="A few quick promises."
      dismissable={false}
    >
      <ul className="ui-bullets" style={{ margin: 'var(--sp-3) 0 var(--sp-5)' }}>
        <li>
          <span className="ui-bullet-icon">
            <HugeiconsIcon icon={Mic01Icon} size={20} strokeWidth={1.5} />
          </span>
          <span>
            <strong>Voice is recorded only for this session.</strong> Audio is processed in
            real time and discarded the moment we're done.
          </span>
        </li>
        <li>
          <span className="ui-bullet-icon">
            <HugeiconsIcon icon={Camera01Icon} size={20} strokeWidth={1.5} />
          </span>
          <span>
            <strong>One photo for security.</strong> Stored encrypted, used to verify
            you against the visitor pass, and deleted 30 days after your visit.
          </span>
        </li>
        <li>
          <span className="ui-bullet-icon">
            <HugeiconsIcon icon={ShieldKeyIcon} size={20} strokeWidth={1.5} />
          </span>
          <span>
            <strong>Encrypted end-to-end.</strong> Compliant with the India DPDP Act.
            Withdraw consent any time at the reception desk.
          </span>
        </li>
      </ul>

      <div className="ui-row ui-row--space">
        <Button variant="ghost" iconLeft={Cancel01Icon} onClick={onDecline}>
          Decline & exit
        </Button>
        <Button variant="primary" iconRight={ArrowRight01Icon} onClick={onAccept}>
          I agree, continue
        </Button>
      </div>

      <div
        className="trust-badge encrypted"
        style={{ position: 'absolute', top: 14, right: 56 }}
      >
        <HugeiconsIcon icon={LockIcon} size={14} strokeWidth={1.5} />
        Encrypted
      </div>
    </Sheet>
  );
}

/** C1 — Mode Switcher */
export function ModeGrid({ onPick }) {
  return (
    <ActionDock
      eyebrow="Step 3 of 4 · How can I help?"
      title="Tell me why you're here."
      sub="Tap a card or just say it out loud."
    >
      <div className="ui-card-grid">
        <Card
          icon={UserIcon}
          title="I'm visiting someone"
          sub="Meet a resident, employee, or office in CyberOne"
          onClick={() => onPick('visitor')}
        />
        <Card
          icon={QrCode01Icon}
          title="I have an invite"
          sub="Scan a QR pass for instant entry"
          onClick={() => onPick('qr')}
        />
        <Card
          icon={PackageIcon}
          title="Delivery / vendor"
          sub="Drop off a package or service call"
          onClick={() => onPick('delivery')}
        />
        <Card
          icon={CarIcon}
          title="Cab pickup"
          sub="I'm here to pick up a resident"
          onClick={() => onPick('cab')}
        />
        <Card
          icon={UserGroupIcon}
          title="Group / event"
          sub="Multiple people for the same meeting"
          onClick={() => onPick('visitor')}
        />
      </div>
    </ActionDock>
  );
}
