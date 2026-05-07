'use client';

import React from 'react';
import ActionDock from '../shell/ActionDock';
import Waveform from '../Waveform';
import { Button, Tag } from '../ui';
import {
  Mic01Icon,
  MicOff01Icon,
} from '@/lib/design/icons';

/* =========================================================================
 * Live conversation core (D in plan).
 * Uses the EXISTING <Waveform> component — terracotta tinted via prop.
 * No "voice orb"; the waveform IS the audio visual, repositioned into dock.
 * ========================================================================= */

/** D — Live voice. Single-state UI: never asks for a second tap. */
export function LiveVoice({
  active,
  connecting,
  status,
  analyser,
  visitor = {},
  onStop,
}) {
  const captured = [
    visitor.visitorName && `Name: ${visitor.visitorName}`,
    visitor.mobile     && `Phone: ${visitor.mobile}`,
    visitor.purpose    && `Purpose: ${visitor.purpose}`,
    visitor.residentName && `Visiting: ${visitor.residentName}`,
  ].filter(Boolean);

  const isConnecting = connecting || (!active && status && status.toLowerCase().includes('connect'));

  const eyebrow = isConnecting
    ? 'Connecting…'
    : status?.toLowerCase().includes('executing')
      ? 'Looking that up…'
      : 'Listening';

  const title = isConnecting
    ? 'One moment — I\'m getting ready.'
    : "I\'m listening — go ahead.";

  return (
    <ActionDock eyebrow={eyebrow} title={title}>
      {captured.length > 0 && (
        <div className="ui-tagrow">
          {captured.map(t => <Tag key={t}>{t}</Tag>)}
        </div>
      )}

      <div className="dock-waveform">
        <Waveform analyser={analyser} active={active} color="#C96342" />
      </div>

      <div className="ui-row">
        <Button
          variant="danger"
          size="lg"
          iconLeft={active ? MicOff01Icon : Mic01Icon}
          onClick={onStop}
          disabled={isConnecting && !active}
        >
          End conversation
        </Button>
      </div>
    </ActionDock>
  );
}
