'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  HugeiconsIcon,
  ShieldKeyIcon,
  ArrowRight01Icon,
} from '@/lib/design/icons';

/**
 * SettingsModal
 * --------------------------------------------------------------------------
 * Two-step kiosk operator panel reached via the small "Settings" link in
 * the trust footer.
 *   1. Re-authenticate — same look + fields as the main Login screen
 *      (Username/mobile + Password with show/hide toggle).
 *   2. Display switch — pick avatar (TalkingHead) or orb (audio-reactive
 *      WebGL). Persists in localStorage and notifies the parent.
 *
 * Auth uses the existing /auth-api/login route (kiosk-attendant token),
 * so the credentials match whatever the operator already uses to bring
 * the kiosk online.
 */
export default function SettingsModal({ open, onClose, uiMode, onChangeUiMode }) {
  const [step, setStep] = useState('auth');           // 'auth' | 'switch'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draftMode, setDraftMode] = useState(uiMode || 'avatar');
  const firstFieldRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    setStep('auth');
    setUsername('');
    setPassword('');
    setShowPassword(false);
    setError('');
    setDraftMode(uiMode || 'avatar');
    const t = setTimeout(() => firstFieldRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [open, uiMode]);

  if (!open) return null;

  const submitAuth = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/auth-api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const raw = await res.text();
      let data = null;
      try { data = raw ? JSON.parse(raw) : null; } catch {}
      const ok =
        res.ok &&
        data &&
        (data.success || data.status_code === 200 || data.data?.access_token || data.token);
      const token = data?.token || data?.data?.access_token || data?.access_token;
      if (ok && token) {
        setStep('switch');
      } else {
        setError(
          (data && (data.message || data.error)) ||
            `Sign-in failed (HTTP ${res.status || '?'}).`
        );
      }
    } catch (err) {
      setError(err?.message || 'Network error');
    } finally {
      setBusy(false);
    }
  };

  const saveSwitch = () => {
    localStorage.setItem('kioskUiMode', draftMode);
    onChangeUiMode?.(draftMode);
    onClose?.();
  };

  return (
    <div className="settings-modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="settings-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Kiosk display settings"
        onClick={(e) => e.stopPropagation()}
      >
        {step === 'auth' ? (
          <>
            <p className="settings-eyebrow">CyberOne · Reception</p>
            <h2 className="settings-title">Sign in to change display</h2>
            <p className="settings-subtitle">
              Enter your kiosk credentials to switch between the avatar and the orb.
            </p>

            <form className="settings-form" onSubmit={submitAuth}>
              <div>
                <label className="settings-label" htmlFor="settings-username">
                  Username or mobile
                </label>
                <input
                  ref={firstFieldRef}
                  id="settings-username"
                  className="settings-input"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="91xxxxxxxxxx"
                  required
                  disabled={busy}
                />
              </div>

              <div>
                <label className="settings-label" htmlFor="settings-password">
                  Password
                </label>
                <div className="settings-password-field">
                  <input
                    id="settings-password"
                    className="settings-input"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    required
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="settings-password-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    tabIndex={-1}
                  >
                    {showPassword ? <IconEyeOff /> : <IconEye />}
                  </button>
                </div>
              </div>

              {error ? <p className="settings-error">{error}</p> : null}

              <div className="settings-actions">
                <button type="button" className="settings-ghost" onClick={onClose} disabled={busy}>
                  Cancel
                </button>
                <button type="submit" className="settings-submit" disabled={busy || !username || !password}>
                  {busy ? 'Signing in…' : (
                    <>
                      Continue
                      <HugeiconsIcon icon={ArrowRight01Icon} size={18} strokeWidth={1.5} />
                    </>
                  )}
                </button>
              </div>
            </form>

            <div className="settings-trust">
              <HugeiconsIcon icon={ShieldKeyIcon} size={12} strokeWidth={1.5} />
              Encrypted end-to-end
            </div>
          </>
        ) : (
          <>
            <p className="settings-eyebrow">Display mode</p>
            <h2 className="settings-title">Choose what visitors see</h2>
            <p className="settings-subtitle">
              The voice and conversation flow stay the same — only the visual presence changes.
            </p>

            <div className="settings-choice-row" role="radiogroup" aria-label="Display mode">
              <ChoiceTile
                selected={draftMode === 'avatar'}
                onSelect={() => setDraftMode('avatar')}
                title="Avatar"
                desc="Photo-real receptionist with lipsync"
                preview={<AvatarPreview />}
              />
              <ChoiceTile
                selected={draftMode === 'orb'}
                onSelect={() => setDraftMode('orb')}
                title="Orb"
                desc="Audio-reactive ambient orb"
                preview={<OrbPreview />}
              />
            </div>

            <p className="settings-footnote">
              Your choice is saved to this kiosk and survives reloads.
            </p>

            <div className="settings-actions">
              <button type="button" className="settings-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="settings-submit" onClick={saveSwitch}>
                Save
                <HugeiconsIcon icon={ArrowRight01Icon} size={18} strokeWidth={1.5} />
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ChoiceTile({ selected, onSelect, title, desc, preview }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`settings-tile${selected ? ' is-selected' : ''}`}
      onClick={onSelect}
    >
      <div className="settings-tile__preview">{preview}</div>
      <div className="settings-tile__name">{title}</div>
      <div className="settings-tile__desc">{desc}</div>
    </button>
  );
}

function AvatarPreview() {
  return (
    <svg viewBox="0 0 64 48" width="100%" height="100%" aria-hidden>
      <defs>
        <radialGradient id="avp-bg" cx="50%" cy="60%">
          <stop offset="0%" stopColor="#f1d4be" />
          <stop offset="100%" stopColor="#1a1818" />
        </radialGradient>
      </defs>
      <rect width="64" height="48" rx="6" fill="url(#avp-bg)" />
      <circle cx="32" cy="22" r="8" fill="#f5e0cd" />
      <path d="M16 44c0-9 7-14 16-14s16 5 16 14" fill="#c96342" opacity="0.78" />
    </svg>
  );
}

function OrbPreview() {
  return (
    <svg viewBox="0 0 64 48" width="100%" height="100%" aria-hidden>
      <defs>
        <radialGradient id="op-glow" cx="50%" cy="50%">
          <stop offset="0%"  stopColor="#fff3e8" />
          <stop offset="40%" stopColor="#f0a87a" />
          <stop offset="78%" stopColor="#5a2d1f" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#1a1818" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="64" height="48" rx="6" fill="#1a1818" />
      <circle cx="32" cy="24" r="22" fill="url(#op-glow)" />
      <circle cx="32" cy="24" r="9" fill="#fff" opacity="0.18" />
    </svg>
  );
}

function IconEye() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function IconEyeOff() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.5" strokeLinecap="round" aria-hidden>
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  );
}
