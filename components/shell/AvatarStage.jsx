'use client';

import React from 'react';
import Avatar from '../Avatar';

/**
 * AvatarStage
 * --------------------------------------------------------------------------
 * Wraps the existing TalkingHead `<Avatar>` (which is intentionally NOT
 * modified) and adds:
 *   • a warm radial halo behind the avatar (pure CSS, theme-aware)
 *   • lower-third caption mounting slot (children)
 * The avatar component itself, /public/New_bg.png, and the TalkingHead
 * runtime are untouched.
 */
const AvatarStage = React.forwardRef(function AvatarStage(
  { onInit, avatarOptions, children, captionSlot },
  ref
) {
  return (
    <main className="stage" role="main" aria-label="Receptionist avatar">
      <div className="stage-halo" />
      <div className="stage-avatar">
        <Avatar ref={ref} onInit={onInit} avatarOptions={avatarOptions} />
      </div>
      {captionSlot}
      {children}
    </main>
  );
});

export default AvatarStage;
