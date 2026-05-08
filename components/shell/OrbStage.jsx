'use client';

import React from 'react';
import { Persona } from '@/components/ai-elements/persona';

/**
 * OrbStage
 * --------------------------------------------------------------------------
 * Drop-in alternative to AvatarStage. Renders the Vercel AI Elements
 * Persona in place of the TalkingHead avatar. Voice + tool pipeline is
 * unaffected; only the visual presence changes.
 *
 * State mapping → Rive state machine inputs
 *   offline                          → asleep
 *   idle / not active                → idle (default rest)
 *   start tapped, WS connecting      → thinking
 *   active, audio out from Priya     → speaking
 *   active, awaiting visitor speech  → listening
 *
 * Variant defaults to `obsidian` — deep monochrome, blends with the warm
 * dark-charcoal kiosk theme (no rainbow palette).
 *
 * Size defaults to ~42vmin so the orb sits roughly at half the available
 * stage area, leaving generous breathing room and keeping the right-hand
 * dock as the dominant interaction surface.
 */
export default function OrbStage({
  active = false,
  connecting = false,
  speaking = false,
  online = true,
  variant = 'obsidian',
  captionSlot,
  children,
}) {
  // Persona state is now driven by the assistant's actual lifecycle
  // refs (not derived from the mic volume), so the orb flips to
  // "speaking" the moment Priya starts emitting TTS audio frames.
  const personaState = !online
    ? 'asleep'
    : !active
      ? 'idle'
      : connecting
        ? 'thinking'
        : speaking
          ? 'speaking'
          : 'listening';

  return (
    <div className="stage stage--orb" role="presentation" aria-label="Receptionist orb">
      <div className="stage-avatar orb-slot">
        <Persona
          variant={variant}
          state={personaState}
          className="size-[38vmin] max-w-[440px] max-h-[440px] min-w-[220px] min-h-[220px]"
        />
      </div>
      {captionSlot}
      {children}
    </div>
  );
}
