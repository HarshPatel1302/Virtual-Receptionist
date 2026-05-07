'use client';

import React, { useEffect, useRef, useState } from 'react';

/**
 * CaptionStream — movie-subtitle style streaming caption.
 *
 * Props:
 *   text: string — current accumulated bot caption (grows as Gemini streams
 *         outputTranscription deltas; resets when the assistant clears it).
 *
 * Behaviour:
 *   • Shows ONLY the bot's spoken words (user side intentionally hidden).
 *   • Renders a single 1–2 line subtitle at the lower-third of the avatar
 *     stage, with a smooth tail-window so only the last ~140 chars are ever
 *     visible. Older words slide off the left as new words arrive — the
 *     same convention used by Netflix / YouTube live captions.
 *   • Hides itself entirely when `text` is empty/falsy.
 *
 * Filter:
 *   Belt-and-braces guard against tool-call / JSON / function-name leakage
 *   even though `useAssistant` already filters at the source.
 */

/**
 * Tail-window size. The plate is near-full-width with a strict 2-line CSS
 * cap, so we generously allow ~110 chars before older words drop off the
 * start (~2 short subtitle lines). Cuts on a word boundary so we never
 * split a word — same convention as movie / live-TV subtitles.
 */
const MAX_CHARS = 110;

const isCleanCaption = (text) => {
  const s = String(text || '').trim();
  if (!s || s.length < 2) return false;
  if (s.startsWith('{') || s.startsWith('[')) return false;
  if (/\bfunctionCall\b|\btoolCall\b|\btool_call\b/i.test(s)) return false;
  if (/^"?[a-z_]+"?\s*:\s*/.test(s)) return false;
  return true;
};

/** Keep the last `max` characters but never cut a word in half. */
const tail = (s, max) => {
  if (!s) return '';
  if (s.length <= max) return s;
  const slice = s.slice(s.length - max);
  const firstSpace = slice.indexOf(' ');
  return firstSpace > 0 ? slice.slice(firstSpace + 1) : slice;
};

export default function CaptionStream({ text }) {
  // Smooth fade between captions on `text` transitions.
  const [shown, setShown] = useState('');
  const [visible, setVisible] = useState(false);
  const lastRef = useRef('');

  useEffect(() => {
    const next = isCleanCaption(text) ? tail(String(text).trim(), MAX_CHARS) : '';
    if (next === lastRef.current) return;
    lastRef.current = next;
    setShown(next);
    setVisible(Boolean(next));
  }, [text]);

  if (!visible || !shown) return null;

  return (
    <div className="caption-stream" aria-live="polite">
      <div className="caption-line">
        <div className="caption-line__text">{shown}</div>
      </div>
    </div>
  );
}
