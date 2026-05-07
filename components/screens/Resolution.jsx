'use client';

import React from 'react';
import ActionDock from '../shell/ActionDock';
import { Button, Choice, ChoiceList } from '../ui';
import {
  HugeiconsIcon,
  Tick02Icon,
  Cancel01Icon,
  CallIcon,
  Mic01Icon,
} from '@/lib/design/icons';

/* =========================================================================
 * Resident resolution screens (E in plan).
 *  • ConfirmResident   — single match, show & confirm
 *  • Disambiguation    — multiple matches, pick one
 *  • ResidentNotFound  — recovery options
 * ========================================================================= */

/**
 * Build a professional, receptionist-style location label for a resident,
 * intentionally hiding raw unit numbers / member IDs.
 *   "Tower B"
 *   "Tower B · Floor 12"
 *   "" (when no friendly building info is available — assistant phrases it
 *       with just the option number, no leakage of internal codes)
 */
function meta(r) {
  const bits = [];
  const tower = r?.tower || (typeof r?.building_unit === 'string' && /[A-Za-z]/.test(r.building_unit) ? r.building_unit : null);
  if (tower) bits.push(/tower/i.test(String(tower)) ? tower : `Tower ${tower}`);
  else if (r?.building) bits.push(r.building);
  if (r?.floor) bits.push(`Floor ${r.floor}`);
  return bits.join(' · ');
}

/** Numeric prefix as the bot says it: "Option 1", "Option 2"… */
function optionLabel(idx) {
  return `Option ${idx + 1}`;
}

/** E1 — Resident confirmation card */
export function ConfirmResident({ resident, onYes, onNo }) {
  const initials = (resident?.name || '?').split(/\s+/).map(s => s[0]).slice(0, 2).join('').toUpperCase();
  return (
    <ActionDock
      eyebrow="Confirm"
      title="Is this who you're visiting?"
    >
      <div className="ui-card">
        <div className="ui-row" style={{ alignItems: 'center', gap: 'var(--sp-4)' }}>
          <span className="ui-choice__avatar" style={{ width: 56, height: 56, fontSize: 22 }}>
            {initials}
          </span>
          <div style={{ flex: 1 }}>
            <div className="ui-choice__name" style={{ fontSize: 'var(--fs-h3)' }}>
              {resident?.name || 'Unknown resident'}
            </div>
            {meta(resident) ? (
              <div className="ui-choice__meta">{meta(resident)}</div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="ui-row">
        <Button variant="primary" iconLeft={Tick02Icon} onClick={onYes}>
          Yes, that's right
        </Button>
        <Button variant="ghost" iconLeft={Cancel01Icon} onClick={onNo}>
          Not them
        </Button>
      </div>
    </ActionDock>
  );
}

/** E2 — Disambiguation list (professionally phrased: "Option 1 · Name") */
export function Disambiguation({ candidates = [], autoPickedKey = null, onPick, onCancel }) {
  return (
    <ActionDock
      eyebrow="A few matches"
      title="A few residents share that name — which one?"
      sub="Just say the option number, or tap below."
    >
      <ChoiceList>
        {candidates.map((c, i) => {
          const key = c.member_id || c.unit_id || c.name || i;
          const friendlyMeta = meta(c);
          const label = friendlyMeta
            ? `${optionLabel(i)} · ${friendlyMeta}`
            : optionLabel(i);
          return (
            <Choice
              key={key}
              index={i}
              name={c.name}
              meta={label}
              selected={autoPickedKey === key}
              onClick={() => onPick(c)}
            />
          );
        })}
      </ChoiceList>

      <div className="ui-row ui-row--end">
        <Button variant="ghost" iconLeft={Cancel01Icon} onClick={onCancel}>
          None of these
        </Button>
      </div>
    </ActionDock>
  );
}

/** E3 — Resident not found */
export function ResidentNotFound({ onTryAgain, onConcierge }) {
  return (
    <ActionDock
      eyebrow="Couldn't find the right match"
      title="Let's try once more."
      sub="Try saying the full name out loud — or call our concierge."
    >
      <div className="ui-card-grid">
        <button type="button" className="ui-card" onClick={onTryAgain}>
          <span className="ui-card__icon">
            <HugeiconsIcon icon={Mic01Icon} size={22} strokeWidth={1.5} />
          </span>
          <h3 className="ui-card__title">Say the name again</h3>
          <p className="ui-card__sub">Speak the full name slowly — I'll search again.</p>
        </button>

        <button type="button" className="ui-card" onClick={onConcierge}>
          <span className="ui-card__icon">
            <HugeiconsIcon icon={CallIcon} size={22} strokeWidth={1.5} />
          </span>
          <h3 className="ui-card__title">Call concierge</h3>
          <p className="ui-card__sub">Speak to a human at the desk.</p>
        </button>
      </div>
    </ActionDock>
  );
}
