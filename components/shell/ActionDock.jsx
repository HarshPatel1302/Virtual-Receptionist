'use client';

import React from 'react';

/**
 * ActionDock
 * --------------------------------------------------------------------------
 * Bottom contextual zone (~32% portrait, right-half landscape). Each screen
 * renders its content as children. The dock provides a consistent
 * eyebrow / title / sub structure plus generous touch padding.
 *
 * Props:
 *   eyebrow  – tiny mono-label above the title (state name / step #)
 *   title    – Tiempos display title (single sentence)
 *   sub      – optional Inter sub-copy
 *   children – contextual interaction (buttons, list, form, etc.)
 */
export default function ActionDock({ eyebrow, title, sub, children, dense = false }) {
  return (
    <section
      className="action-dock"
      role="region"
      aria-label="Actions"
      data-dense={dense ? 'true' : undefined}
    >
      {eyebrow ? <div className="dock-eyebrow">{eyebrow}</div> : null}
      {title   ? <h2 className="dock-title">{title}</h2> : null}
      {sub     ? <p className="dock-sub">{sub}</p> : null}
      {children}
    </section>
  );
}
