'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

/**
 * KioskThemeProvider
 * --------------------------------------------------------------------------
 * Adaptive day/night warm theme + accessibility toggles. The provider applies
 * `data-theme`, `data-contrast`, `data-text`, `data-mode` and `data-lang`
 * attributes to the document root, which `tokens.css` keys off.
 *
 * Modes (UX preset, NOT business state):
 *   default     – hands at the screen, normal reach
 *   wheelchair  – everything reflows below 1.2m reach (lower-third focus)
 *   audio-only  – captions hidden, voice-driven
 */

const ThemeCtx = createContext(null);

const computeAutoTheme = () => {
  const h = new Date().getHours();
  return h >= 7 && h < 19 ? 'day' : 'night';
};

export function KioskThemeProvider({ children, defaultLang = 'en' }) {
  const [theme, setTheme] = useState(() =>
    localStorage.getItem('kiosk:theme') || computeAutoTheme()
  );
  const [contrast, setContrast] = useState(() =>
    localStorage.getItem('kiosk:contrast') || 'normal'
  );
  const [text, setText] = useState(() =>
    localStorage.getItem('kiosk:text') || 'normal'
  );
  const [mode, setMode] = useState(() =>
    localStorage.getItem('kiosk:mode') || 'default'
  );
  const [lang, setLang] = useState(() =>
    localStorage.getItem('kiosk:lang') || defaultLang
  );

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-contrast', contrast);
    root.setAttribute('data-text', text);
    root.setAttribute('data-mode', mode);
    root.setAttribute('data-lang', lang);
    localStorage.setItem('kiosk:theme', theme);
    localStorage.setItem('kiosk:contrast', contrast);
    localStorage.setItem('kiosk:text', text);
    localStorage.setItem('kiosk:mode', mode);
    localStorage.setItem('kiosk:lang', lang);
  }, [theme, contrast, text, mode, lang]);

  useEffect(() => {
    if (localStorage.getItem('kiosk:theme:locked') === '1') return;
    const id = setInterval(() => setTheme(computeAutoTheme()), 5 * 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const cycleTheme = useCallback(() => {
    setTheme(t => (t === 'day' ? 'night' : 'day'));
    localStorage.setItem('kiosk:theme:locked', '1');
  }, []);

  const toggleContrast = useCallback(() => {
    setContrast(c => (c === 'high' ? 'normal' : 'high'));
  }, []);

  const toggleLargeText = useCallback(() => {
    setText(t => (t === 'large' ? 'normal' : 'large'));
  }, []);

  const value = {
    theme, contrast, text, mode, lang,
    setTheme, setContrast, setText, setMode, setLang,
    cycleTheme, toggleContrast, toggleLargeText,
  };

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

export function useTheme() {
  const ctx = useContext(ThemeCtx);
  if (!ctx) throw new Error('useTheme must be used inside <KioskThemeProvider>');
  return ctx;
}

/** Static catalogue used by <LanguagePicker> */
export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'mr', label: 'मराठी' },
  { code: 'ta', label: 'தமிழ்' },
  { code: 'te', label: 'తెలుగు' },
  { code: 'gu', label: 'ગુજરાતી' },
];
