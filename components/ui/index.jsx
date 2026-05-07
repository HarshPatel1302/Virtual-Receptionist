'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  HugeiconsIcon,
  PlusSignIcon,
  MinusSignIcon,
  Cancel01Icon,
} from '@/lib/design/icons';
import './ui.css';

/* ---------- Button ---------- */
export function Button({
  variant = 'default',
  size = 'md',
  block = false,
  className = '',
  children,
  iconLeft,
  iconRight,
  ...rest
}) {
  const cls = [
    'ui-btn',
    variant === 'primary' && 'ui-btn--primary',
    variant === 'ghost'   && 'ui-btn--ghost',
    variant === 'danger'  && 'ui-btn--danger',
    size === 'lg'         && 'ui-btn--lg',
    block                 && 'ui-btn--block',
    className,
  ].filter(Boolean).join(' ');
  return (
    <button type="button" className={cls} {...rest}>
      {iconLeft  ? <HugeiconsIcon icon={iconLeft}  size={18} strokeWidth={1.5} /> : null}
      {children}
      {iconRight ? <HugeiconsIcon icon={iconRight} size={18} strokeWidth={1.5} /> : null}
    </button>
  );
}

/* ---------- Pill ---------- */
export function Pill({ active, onClick, children, ...rest }) {
  return (
    <button
      type="button"
      className={`ui-pill ${active ? 'is-active' : ''}`}
      aria-pressed={active ? 'true' : 'false'}
      onClick={onClick}
      {...rest}
    >
      {children}
    </button>
  );
}

/* ---------- Card ---------- */
export function Card({ as: Tag = 'div', icon, title, sub, onClick, children, className = '', ...rest }) {
  const isInteractive = typeof onClick === 'function';
  const cls = `ui-card ${className}`.trim();
  if (isInteractive) {
    return (
      <button type="button" className={cls} onClick={onClick} {...rest}>
        {icon ? (
          <span className="ui-card__icon">
            <HugeiconsIcon icon={icon} size={26} strokeWidth={1.5} />
          </span>
        ) : null}
        {title ? <h3 className="ui-card__title">{title}</h3> : null}
        {sub ? <p className="ui-card__sub">{sub}</p> : null}
        {children}
      </button>
    );
  }
  return (
    <Tag className={cls} {...rest}>
      {icon ? (
        <span className="ui-card__icon">
          <HugeiconsIcon icon={icon} size={26} strokeWidth={1.5} />
        </span>
      ) : null}
      {title ? <h3 className="ui-card__title">{title}</h3> : null}
      {sub ? <p className="ui-card__sub">{sub}</p> : null}
      {children}
    </Tag>
  );
}

/* ---------- Field ---------- */
export function Field({ label, hint, ...inputProps }) {
  return (
    <label className="ui-field">
      {label ? <span className="ui-field__label">{label}</span> : null}
      <input className="ui-field__input" {...inputProps} />
      {hint ? <span className="ui-field__label" style={{ opacity: 0.7 }}>{hint}</span> : null}
    </label>
  );
}

/* ---------- Choice (one row in a ChoiceList) ---------- */
export function Choice({ index, name, meta, onClick, selected = false }) {
  const initials = (name || '?').split(/\s+/).map(s => s[0]).slice(0, 2).join('').toUpperCase();
  return (
    <button
      type="button"
      className={`ui-choice ${selected ? 'is-selected' : ''}`}
      onClick={onClick}
      aria-pressed={selected}
    >
      {typeof index === 'number' ? <span className="ui-choice__num">{index + 1}</span> : null}
      <span className="ui-choice__avatar">{initials}</span>
      <span className="ui-choice__body">
        <div className="ui-choice__name">{name}</div>
        {meta ? <div className="ui-choice__meta">{meta}</div> : null}
      </span>
    </button>
  );
}

export function ChoiceList({ children }) {
  return <div className="ui-choice-list">{children}</div>;
}

/* ---------- Stepper ---------- */
export function Stepper({ value, min = 1, max = 10, onChange }) {
  return (
    <div className="ui-stepper" role="group" aria-label="Group size">
      <button
        type="button"
        aria-label="Decrease"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
      >
        <HugeiconsIcon icon={MinusSignIcon} size={20} strokeWidth={1.5} />
      </button>
      <div className="ui-stepper__value" aria-live="polite">{value}</div>
      <button
        type="button"
        aria-label="Increase"
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
      >
        <HugeiconsIcon icon={PlusSignIcon} size={20} strokeWidth={1.5} />
      </button>
    </div>
  );
}

/* ---------- OTP Input ---------- */
export function OtpInput({ length = 6, value = '', onChange }) {
  const cells = useRef([]);
  const set = (i, v) => {
    const next = (value + '').padEnd(length, ' ').split('');
    next[i] = v.slice(-1);
    const out = next.join('').replace(/\s/g, '');
    onChange?.(out);
    if (v && cells.current[i + 1]) cells.current[i + 1].focus();
  };
  return (
    <div className="ui-otp" role="group" aria-label="One-time password">
      {Array.from({ length }).map((_, i) => (
        <input
          key={i}
          ref={el => (cells.current[i] = el)}
          className="ui-otp__cell"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          value={value[i] || ''}
          onChange={e => set(i, e.target.value.replace(/[^0-9]/g, ''))}
          onKeyDown={e => {
            if (e.key === 'Backspace' && !value[i] && cells.current[i - 1]) {
              cells.current[i - 1].focus();
            }
          }}
        />
      ))}
    </div>
  );
}

/* ---------- Tag (captured field pill) ---------- */
export function Tag({ children, onClick }) {
  return (
    <span className="ui-tag" onClick={onClick} role={onClick ? 'button' : undefined}>
      {children}
    </span>
  );
}

/* ---------- Progress (indeterminate) ---------- */
export function Progress() {
  return (
    <div className="ui-progress" aria-busy="true" aria-live="polite">
      <div className="ui-progress__fill" />
    </div>
  );
}

/* ---------- Pulse dot ---------- */
export function PulseDot() {
  return <span className="ui-pulse-dot" aria-hidden="true" />;
}

/* ---------- Inline QWERTY keyboard (touch) ---------- */
const ROW_1 = ['Q','W','E','R','T','Y','U','I','O','P'];
const ROW_2 = ['A','S','D','F','G','H','J','K','L'];
const ROW_3 = ['Z','X','C','V','B','N','M'];

export function TouchKeyboard({ value = '', onChange, onSubmit, numericOnly = false }) {
  const press = (k) => onChange?.((value || '') + k);
  const back  = ()  => onChange?.((value || '').slice(0, -1));
  const space = ()  => onChange?.((value || '') + ' ');

  if (numericOnly) {
    return (
      <div className="ui-keyboard" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {[1,2,3,4,5,6,7,8,9].map(n => (
          <button key={n} type="button" onClick={() => press(String(n))}>{n}</button>
        ))}
        <button type="button" onClick={back}>⌫</button>
        <button type="button" onClick={() => press('0')}>0</button>
        <button type="button" onClick={onSubmit}>↵</button>
      </div>
    );
  }

  return (
    <div className="ui-keyboard">
      {ROW_1.map(k => <button key={k} type="button" onClick={() => press(k)}>{k}</button>)}
      <span />
      {ROW_2.map(k => <button key={k} type="button" onClick={() => press(k)}>{k}</button>)}
      <span /><span /><span />
      {ROW_3.map(k => <button key={k} type="button" onClick={() => press(k)}>{k}</button>)}
      <button type="button" className="wide" onClick={back}>⌫</button>
      <button type="button" className="space" onClick={space}>space</button>
      <button type="button" className="wide" onClick={onSubmit}>↵</button>
    </div>
  );
}

/* ---------- Modal sheet (for consent, errors, panic) ---------- */
export function Sheet({ onDismiss, dismissable = true, children, title, eyebrow }) {
  const dismiss = () => dismissable && onDismiss?.();
  useEffect(() => {
    const onEsc = e => { if (e.key === 'Escape') dismiss(); };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, []);
  return (
    <div className="sheet-scrim" onClick={dismiss} role="dialog" aria-modal="true">
      <div className="sheet" onClick={e => e.stopPropagation()}>
        {eyebrow ? <div className="dock-eyebrow">{eyebrow}</div> : null}
        {title ? <h2 className="dock-title" style={{ marginBottom: 'var(--sp-3)' }}>{title}</h2> : null}
        {children}
        {dismissable && (
          <button
            type="button"
            className="rail-btn"
            onClick={dismiss}
            style={{ position: 'absolute', top: 12, right: 12 }}
            aria-label="Close"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={20} strokeWidth={1.5} />
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- IdleDots (subtle attract animation) ---------- */
export function IdleDots() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setI(x => (x + 1) % 3), 600);
    return () => clearInterval(id);
  }, []);
  return (
    <span aria-hidden="true">
      <span style={{ opacity: i >= 0 ? 1 : 0.2 }}>·</span>
      <span style={{ opacity: i >= 1 ? 1 : 0.2 }}>·</span>
      <span style={{ opacity: i >= 2 ? 1 : 0.2 }}>·</span>
    </span>
  );
}
