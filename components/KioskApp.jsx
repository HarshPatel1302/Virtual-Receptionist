'use client';

import React, {
  useRef, useState, useEffect, useCallback, useReducer,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';

import Login from '@/components/features/auth/Login';
import { useAssistant } from '@/lib/hooks/useAssistant';
import {
  uploadVisitorImage,
  createVisitorEntry,
  addVisitorLog,
  sendFcmNotification,
} from '@/lib/api/visitor';

import { KioskThemeProvider } from '@/lib/design/theme';
import KioskShell from '@/components/shell/KioskShell';
import AvatarStage from '@/components/shell/AvatarStage';
import OrbStage from '@/components/shell/OrbStage';
import SettingsModal from '@/components/SettingsModal';
import CaptionStream from '@/components/shell/CaptionStream';

import { kioskReducer, initialState, STATES, idleTimeoutFor } from '@/lib/state/kioskMachine';

import { IdleAttract } from '@/components/screens/PreEngagement';
import { LiveVoice } from '@/components/screens/Conversation';
import { ConfirmResident, Disambiguation, ResidentNotFound } from '@/components/screens/Resolution';
import { BiometricFrame, PhotoRetake } from '@/components/screens/Capture';
import { NotificationSending, AwaitingApproval, AccessGranted, PoliteExit, QrPassCard, LobbyHandoffSplash } from '@/components/screens/Finalize';
import {
  OfflineBanner, ErrorCard, PanicConfirm, AfterHoursAttract, AdminOverlay,
} from '@/components/screens/Edge';

// app.css is loaded via layout.jsx in Next.js;

/* ----------------------------------------------------------------------------
 * Ordinal intent detection.
 * Returns a 0-based candidate index if the visitor's utterance contains a
 * positional phrase ("second", "the third one", "option 2", "number two"…),
 * else -1. We deliberately scan only the LAST sentence so an old "first" from
 * earlier in the conversation can't bleed into a later pick.
 * -------------------------------------------------------------------------- */
const ORDINAL_WORDS = {
  // word        → 0-based index
  first:  0, '1st': 0, one: 0, 'number one': 0, 'option one': 0, 'option 1': 0,
  second: 1, '2nd': 1, two: 1, 'number two': 1, 'option two': 1, 'option 2': 1,
  third:  2, '3rd': 2, three: 2, 'number three': 2, 'option three': 2, 'option 3': 2,
  fourth: 3, '4th': 3, four: 3, 'number four': 3, 'option four': 3, 'option 4': 3,
  fifth:  4, '5th': 4, five: 4, 'number five': 4, 'option five': 4, 'option 5': 4,
};

function detectOrdinalIndex(utterance, max) {
  if (!utterance || max <= 0) return -1;
  // Last ~140 chars only, to keep "first" from an earlier sentence from leaking in.
  const tail = utterance.slice(-140).toLowerCase();

  /** Scan every phrase in the dictionary, find the LATEST occurrence in the
   *  tail. Self-correction ("first... no, second") therefore resolves to
   *  "second" — the bot does the same thing implicitly. */
  let bestPos = -1;
  let bestIdx = -1;
  for (const p of Object.keys(ORDINAL_WORDS)) {
    const re = new RegExp(`\\b${p.replace(/\s+/g, '\\s+')}\\b`, 'g');
    let m;
    while ((m = re.exec(tail)) !== null) {
      if (m.index >= bestPos) {
        const idx = ORDINAL_WORDS[p];
        if (idx < max) { bestPos = m.index; bestIdx = idx; }
      }
    }
  }

  // Bare-digit fallback ("yeah, 2") — same latest-wins rule. The "option" /
  // "number" / "the" preamble or ordinal suffix avoids matching phone digits.
  const digitRe = /(?:^|\s)(?:option\s+|number\s+|the\s+)?([1-5])(?:\b|st|nd|rd|th)/g;
  let dm;
  while ((dm = digitRe.exec(tail)) !== null) {
    if (dm.index >= bestPos) {
      const idx = parseInt(dm[1], 10) - 1;
      if (idx >= 0 && idx < max) { bestPos = dm.index; bestIdx = idx; }
    }
  }
  return bestIdx;
}

function AppInner() {
  // ------------------------------------------------------------------ STATE
  const [authenticated, setAuthenticated] = useState(!!localStorage.getItem('authToken'));
  // 'avatar' (TalkingHead) or 'orb' (audio-reactive WebGL). Persisted across
  // reloads so the kiosk operator's choice survives a session end.
  const [uiMode, setUiMode] = useState(() => localStorage.getItem('kioskUiMode') === 'orb' ? 'orb' : 'avatar');
  const [settingsOpen, setSettingsOpen] = useState(false);
  // True for the brief moment just after a session-end reload, so we can
  // mask the attract screen with a loader instead of flashing it. Cleared
  // ~600 ms after mount once React has settled.
  const [showResetMask, setShowResetMask] = useState(() =>
    typeof window !== 'undefined' && sessionStorage.getItem('kioskResetting') === '1'
  );
  useEffect(() => {
    if (!showResetMask) return;
    const t = setTimeout(() => {
      try { sessionStorage.removeItem('kioskResetting'); } catch {}
      setShowResetMask(false);
    }, 600);
    return () => clearTimeout(t);
  }, [showResetMask]);
  const [machine, dispatch] = useReducer(kioskReducer, initialState);
  const { current, context } = machine;
  /** Mirror of `machine` so async tool-result handlers can read fresh state
   *  without being stale-closure'd. */
  const machineRef = useRef(machine);
  useEffect(() => { machineRef.current = machine; }, [machine]);
  /** Track which candidate (if any) was just auto-picked, so the UI can
   *  visually flash that row before the disambiguation list slides away. */
  const [autoPickedKey, setAutoPickedKey] = useState(null);
  /** When the visitor verbally picks an ordinal ("second one") during a
   *  DISAMBIG screen, we record the picked candidate here. The handler for
   *  `update_visitor_info` later prefers this to its name-based heuristic
   *  so identical-name candidates still resolve correctly. */
  const ordinalPickRef = useRef(null);

  const [loading, setLoading] = useState(true);
  const [, setError] = useState(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureCount, setCaptureCount] = useState(0);
  const [thumbUrl, setThumbUrl] = useState(null);
  const [visitorData, setVisitorData] = useState({ residentName: '', visitorName: '', mobile: '', purpose: '' });

  const avatarRef = useRef(null);
  const videoRef  = useRef(null);
  const canvasRef = useRef(null);
  const currentHeadRef = useRef(null);
  const idleTimerRef = useRef(null);
  // Single-fire guard for the post-lobby auto-close.
  const sessionEndingRef = useRef(false);
  // Goes true once handleRegistration has finished ALL the post-capture
  // network work (image upload + DB writes + FCM notification). Critical:
  // we must NOT reload until this is true, otherwise the in-flight FCM /
  // SMS request gets aborted and the host never receives the notification.
  // The bot says "wait in the lobby" before any of that is done — so the
  // closing-phrase fail-safe waits for this flag (or a 15 s grace).
  const photoFlowDoneRef = useRef(false);
  // Splash visibility: true when handleRegistration has finished and we're
  // showing the "Thank you, please wait in the lobby" screen with the 5 s
  // visible countdown. Drives the LobbyHandoffSplash.
  const [showLobbySplash, setShowLobbySplash] = useState(false);
  // Ref mirror for the assistant so handleRegistration (useCallback with
  // empty deps) can call the latest assistant.stop() without rebuilding.
  const assistantRef = useRef(null);

  /**
   * endSession — single source of truth for ending the visitor session.
   * Idempotent; the second caller becomes a no-op.
   *
   * The hard rule: we MUST NOT call window.location.reload() while photo
   * upload / FCM is still in flight, or the host never gets notified.
   * So this runs in two phases:
   *   1) Wait for photoFlowDoneRef (or 15 s grace if it never lands) —
   *      this is the "everything that needed to happen, happened" gate.
   *   2) Show the LobbyHandoffSplash (premium thank-you + 5 s countdown
   *      ring). The splash itself calls back when the countdown ends, at
   *      which point we stop() and reload().
   */
  const endSession = useCallback((reason) => {
    if (sessionEndingRef.current) return;
    sessionEndingRef.current = true;
    console.log('[App] endSession requested:', reason);

    const showSplashAndReload = () => {
      setShowLobbySplash(true);
      // Belt-and-suspenders: even if the splash's onComplete somehow
      // doesn't fire (component unmount, render error), guarantee a reload
      // 6 s after we showed the splash. The splash's own visible timer is
      // 5 s — this is just a safety net.
      setTimeout(() => {
        try { assistantRef.current?.stop?.(); } catch (e) { /* best effort */ }
        // Mark the reset so the next page-load shows the loader
        // overlay instead of flashing through to the attract screen,
        // and inject the overlay now so the brief blank-page moment
        // during reload isn't a jarring white flash.
        try {
          sessionStorage.setItem('kioskResetting', '1');
          const overlay = document.createElement('div');
          overlay.className = 'kiosk-reset-overlay';
          overlay.innerHTML = '<div class="ring"></div><div>Preparing for the next visitor</div>';
          document.body.appendChild(overlay);
        } catch (e) { /* best effort */ }
        window.location.reload();
      }, 6000);
    };

    if (photoFlowDoneRef.current) {
      showSplashAndReload();
      return;
    }
    // Photo flow still running — poll briefly. Cap at 15 s so a stuck
    // backend can't hang the kiosk.
    const startedAt = Date.now();
    const poll = () => {
      if (photoFlowDoneRef.current) {
        console.log('[App] photo flow complete; showing splash');
        showSplashAndReload();
        return;
      }
      if (Date.now() - startedAt >= 15000) {
        console.warn('[App] photo flow grace expired (15s); showing splash anyway');
        showSplashAndReload();
        return;
      }
      setTimeout(poll, 250);
    };
    setTimeout(poll, 250);
  }, []);

  // ------------------------------------------------------------------ HELPERS
  const armIdleTimer = useCallback(() => {
    clearTimeout(idleTimerRef.current);
    const ms = idleTimeoutFor(current);
    if (!ms) return;
    idleTimerRef.current = setTimeout(() => dispatch({ type: 'RESET' }), ms);
  }, [current]);

  useEffect(() => { armIdleTimer(); return () => clearTimeout(idleTimerRef.current); }, [armIdleTimer]);

  // Online/offline tracking
  useEffect(() => {
    const on  = () => dispatch({ type: 'NETWORK_ONLINE' });
    const off = () => dispatch({ type: 'NETWORK_OFFLINE' });
    window.addEventListener('online',  on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online',  on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // ------------------------------------------------------------------ REGISTRATION FLOW (preserved)
  const handleRegistration = useCallback(async (toolResult) => {
    try {
      setIsCapturing(true);
      const v = toolResult.visitor_info || {};
      const m = toolResult.member_info  || {};

      setVisitorData({
        visitorName:  v.name    || '',
        mobile:       v.mobile  || '',
        purpose:      v.purpose || '',
        residentName: m.name    || '',
      });

      // Move state machine into BIOMETRIC so the BiometricFrame overlay is
      // the canonical "now capturing" UI (rather than just isCapturing).
      // After capture we dispatch CAPTURE_OK to transition into NOTIFY,
      // which renders the LobbyHandoffSplash with its 5 s countdown.
      dispatch({ type: 'GO_BIOMETRIC', payload: v });

      currentHeadRef.current?.playGesture?.('thumbup', 3);

      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try { await videoRef.current.play(); } catch (e) { /* ignore play interruption */ }
      }

      // Countdown 5 → 4 → 3 → 2 → 1 (purely visual exposure wait)
      for (let n = 5; n >= 1; n--) {
        setCaptureCount(n);
        await new Promise(r => setTimeout(r, 1000));
      }
      setCaptureCount(0);

      const canvas = canvasRef.current;
      const video  = videoRef.current;
      if (canvas && video) {
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      }
      stream?.getTracks?.().forEach(t => t.stop());
      setIsCapturing(false);

      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.9));
      if (!blob) throw new Error('Failed to capture image');
      try { setThumbUrl(URL.createObjectURL(blob)); } catch {}

      console.log('[App] uploading visitor image…');
      const filePath = await uploadVisitorImage(blob, v.mobile);
      console.log('[App] image uploaded:', filePath);

      const memberDetails = [{
        name:           m.name           || '',
        unit_id:        m.unit_id        || '',
        member_id:      m.member_id      || m.member_ids || '',
        member_ids:     m.member_ids     || m.member_id  || '',
        building_unit:  m.building_unit  || m.unit_id    || '',
        mobile_number:  m.mobile_number  || m.member_mobile_number || '',
      }];

      console.log('[App] creating visitor entry…');
      const visitorId = await createVisitorEntry({
        visitor_name:   v.name,
        visitor_mobile: v.mobile,
        file_path:      filePath,
        coming_from:    v.coming_from || 'Guest',
        purpose:        v.purpose,
      });
      console.log('[App] visitor entry created:', visitorId);

      console.log('[App] writing visitor log…');
      const logData = await addVisitorLog({
        visitor_id:     visitorId,
        visitor_name:   v.name,
        visitor_mobile: v.mobile,
        purpose:        v.purpose,
        coming_from:    v.coming_from || 'Guest',
        member_details: memberDetails,
      });
      console.log('[App] visitor log written');

      console.log('[App] sending FCM/SMS notification to host…');
      await sendFcmNotification({
        ...logData,
        visitor_id:     visitorId,
        visitor_name:   v.name,
        visitor_mobile: v.mobile,
        member_details: memberDetails,
      });
      console.log('[App] FCM/SMS notification dispatched');

      // Mark photo flow complete BEFORE transitioning state — endSession's
      // poll will see this and proceed without waiting the full 15 s grace.
      photoFlowDoneRef.current = true;

      dispatch({ type: 'CAPTURE_OK' });
      // Route through endSession() so the closing-phrase watcher can't
      // double-schedule. Whichever path arrives first wins.
      endSession('photo capture + uploads + FCM all succeeded');
    } catch (err) {
      console.error('Registration error:', err);
      dispatch({ type: 'ERROR', payload: err.message || 'Registration failed' });
      setIsCapturing(false);
    }
  }, [endSession]);

  // ------------------------------------------------------------------ TOOL RESULT BRIDGE
  const handleToolResult = useCallback((toolName, result) => {
    if (toolName === 'find_member' && result.success) {
      if (result.multiple) {
        dispatch({ type: 'RESIDENT_MULTI', payload: result.data || [] });
      } else {
        const r = result.data || { name: result.name };
        dispatch({ type: 'RESIDENT_FOUND', payload: r });
        setVisitorData(prev => ({ ...prev, residentName: r.name || '' }));
      }
    }

    if (toolName === 'update_visitor_info' && result.success) {
      currentHeadRef.current?.playGesture?.('nod', 1);
      const d = result.data;
      setVisitorData(prev => ({
        ...prev,
        visitorName:  d.visitor_name   || prev.visitorName,
        mobile:       d.visitor_mobile || prev.mobile,
        purpose:      d.purpose        || prev.purpose,
        residentName: d.resident_name  || prev.residentName,
      }));

      // -------- AUTO-RESOLVE DISAMBIGUATION --------------------------------
      // If we're sitting on the disambiguation list and the bot has just
      // resolved a resident, advance the state machine so the UI doesn't
      // stall on the picker while the bot is already asking the next
      // question (name / mobile).
      if (machineRef.current.current === STATES.DISAMBIG && d.resident_name) {
        const cands = machineRef.current.context.candidates || [];
        const wanted = d.resident_name.trim().toLowerCase();
        const lower = (s) => String(s || '').toLowerCase();
        const candStr = (c) => `${lower(c.name)} ${lower(c.tower)} ${lower(c.building)} ${lower(c.building_unit)}`;

        // PRIORITY 1: ordinal the visitor actually spoke ("second one").
        //   This is the only way to disambiguate identical-name candidates.
        let target = ordinalPickRef.current;

        // PRIORITY 2: bot's name string is unambiguous on its own.
        if (!target) {
          const exactByName = cands.filter(c => lower(c.name) === wanted);
          if (exactByName.length === 1) {
            target = exactByName[0];
          } else {
            const richer = cands.filter(c => candStr(c).includes(wanted));
            if (richer.length === 1) target = richer[0];
          }
        }

        // PRIORITY 3: fall back to the first candidate so the UI never
        //   stalls. (Rare; bot still gets the right one server-side.)
        if (!target && cands.length > 0) target = cands[0];

        if (target) {
          const key = target.member_id || target.unit_id || target.name;
          setAutoPickedKey(key);
          setTimeout(() => {
            dispatch({ type: 'DISAMBIG_PICK', payload: target });
            setAutoPickedKey(null);
            ordinalPickRef.current = null;
          }, 550);
        }
      }
    }

    if (toolName === 'register_visitor' && result.success) {
      handleRegistration(result);
    }
  }, [handleRegistration]);

  // ------------------------------------------------------------------ ASSISTANT
  const assistant = useAssistant(
    process.env.NEXT_PUBLIC_GEMINI_API_KEY,
    currentHeadRef,
    handleToolResult,
  );
  // Sync assistantRef (declared up top alongside endSession) with the live
  // assistant object so the closure in endSession() always sees the current
  // session.
  useEffect(() => { assistantRef.current = assistant; }, [assistant]);

  // Fail-safe (NOT eager): the bot says "wait in the lobby" within ~3 s of
  // register_visitor returning success — but at that point handleRegistration
  // hasn't even finished the photo countdown, let alone uploaded the image
  // or sent FCM. If we end the session immediately we abort all those
  // requests and the host never gets the notification.
  //
  // So this watcher SCHEDULES a delayed fail-safe (15 s after first detection).
  // In the happy path, handleRegistration completes its API calls and calls
  // endSession() itself, which sessionEndingRef-guards out the fail-safe
  // when it fires. In the failure path (camera denied, upload 5xx, FCM 4xx),
  // the fail-safe rescues the kiosk after 15 s.
  const closingPhraseTimerRef = useRef(null);
  useEffect(() => {
    if (sessionEndingRef.current) return;
    if (closingPhraseTimerRef.current) return; // already armed
    if (!assistant.caption) return;
    if (/\bwait in the lobby\b/i.test(assistant.caption)
        || /\bnotifying your host\b/i.test(assistant.caption)) {
      console.log('[App] Closing phrase detected; arming 15 s fail-safe');
      closingPhraseTimerRef.current = setTimeout(() => {
        if (!sessionEndingRef.current) {
          endSession('closing-phrase fail-safe (handleRegistration did not complete in 15 s)');
        }
      }, 15000);
    }
  }, [assistant.caption, endSession]);

  // Auth expiry → drop to Login
  useEffect(() => {
    const handleAuthExpired = () => {
      assistant.stop();
      setAuthenticated(false);
    };
    window.addEventListener('auth:expired', handleAuthExpired);
    return () => window.removeEventListener('auth:expired', handleAuthExpired);
  }, [assistant.stop]);

  // ----------------- DISAMBIGUATION: detect ordinal in user speech ----------
  // When the visitor says "the second one" / "option 2" while looking at the
  // picker, we resolve the index from THEIR speech (deterministic) rather
  // than waiting for the bot to relay a unique name (which fails when both
  // candidates are e.g. "Tanaji"). We only RECORD here — the actual state
  // dispatch happens when `update_visitor_info` confirms the bot picked too,
  // so the UI doesn't jump ahead of the assistant.
  useEffect(() => {
    if (current !== STATES.DISAMBIG) {
      ordinalPickRef.current = null;
      return;
    }
    const cands = context.candidates || [];
    if (cands.length < 2) return;
    const idx = detectOrdinalIndex(assistant.userUtterance, cands.length);
    if (idx >= 0) {
      const target = cands[idx];
      ordinalPickRef.current = target;
      // Pre-flash the row so the visitor sees their voice was understood,
      // even before the bot's tool-call lands.
      const key = target.member_id || target.unit_id || target.name;
      setAutoPickedKey(key);
    }
  }, [assistant.userUtterance, current, context.candidates]);

  // When assistant goes active, do the friendly handup gesture once
  useEffect(() => {
    if (assistant.active && currentHeadRef.current) {
      const id = setTimeout(() => currentHeadRef.current?.playGesture('handup', 3), 2000);
      return () => clearTimeout(id);
    }
    if (!assistant.active) {
      setVisitorData({ residentName: '', visitorName: '', mobile: '', purpose: '' });
    }
  }, [assistant.active]);

  // ------------------------------------------------------------------ AVATAR INIT
  const handleInit = async (head) => {
    currentHeadRef.current = head;
    try {
      setLoading(true);
      await head.showAvatar({
        url: '/avatars/avaturn.glb',
        body: 'F',
        avatarMood: 'neutral',
        lipsyncLang: 'en',
        modelMovementFactor: 0,
      });
      head.start();
    } catch (err) {
      setError('Failed to load avatar: ' + err.message);
    } finally {
      setLoading(false);
    }
  };

  // ------------------------------------------------------------------ FLOW HELPERS
  /**
   * Kick off the assistant. We deliberately defer the heavy audio + WS work
   * by ~one animation frame so the React state transition (e.g. ATTRACT →
   * LIVE) paints first — otherwise getUserMedia + AudioWorklet boot blocks
   * the main thread for ~150-300ms and the dock swap visibly stutters.
   * The `start()` call is itself idempotent inside useAssistant.
   */
  const startConversation = useCallback(() => {
    if (assistant.active || assistant.connecting) return;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => { assistant.start(); });
    });
  }, [assistant]);

  const goLive = () => {
    dispatch({ type: 'PICK_MODE', payload: 'visitor' });
    startConversation();
  };

  // ------------------------------------------------------------------ RENDER LOGIN
  if (!authenticated) {
    return <Login onLoginSuccess={() => setAuthenticated(true)} />;
  }

  // ------------------------------------------------------------------ RENDER DOCK BY STATE
  const renderDock = () => {
    if (!context.online && current === STATES.ATTRACT) {
      return <OfflineBanner />;
    }

    switch (current) {
      case STATES.ATTRACT:
        return (
          <IdleAttract
            onApproach={() => {
              dispatch({ type: 'APPROACH' });
              startConversation();
            }}
          />
        );

      case STATES.LIVE:
        return (
          <LiveVoice
            active={assistant.active}
            connecting={assistant.connecting}
            status={assistant.status}
            analyser={assistant.analyser}
            visitor={visitorData}
            onStop={() => { assistant.stop(); dispatch({ type: 'RESET' }); }}
          />
        );

      case STATES.CONFIRM:
        return (
          <ConfirmResident
            resident={context.resident}
            onYes={() => dispatch({ type: 'CONFIRM_OK' })}
            onNo={() => dispatch({ type: 'CONFIRM_NO' })}
          />
        );

      case STATES.DISAMBIG:
        return (
          <Disambiguation
            candidates={context.candidates}
            autoPickedKey={autoPickedKey}
            onPick={(r) => dispatch({ type: 'DISAMBIG_PICK', payload: r })}
            onCancel={() => dispatch({ type: 'DISAMBIG_CANCEL' })}
          />
        );

      case STATES.NOT_FOUND:
        return (
          <ResidentNotFound
            onTryAgain={() => dispatch({ type: 'DISAMBIG_CANCEL' })}
            onConcierge={() => dispatch({ type: 'NF_CONCIERGE' })}
          />
        );

      case STATES.BIOMETRIC:
        // Biometric capture screen — lives in the dock (right column) so
        // the avatar (left column) and rail/dock layout aren't disturbed.
        // The hidden <video> in BiometricFrame uses videoRef set up in
        // handleRegistration; the visible 3-2-1 is driven by captureCount.
        return (
          <BiometricFrame
            videoRef={videoRef}
            count={captureCount}
            caption="Look at me — capturing in"
          />
        );

      case STATES.RETAKE:
        return (
          <PhotoRetake
            thumbUrl={thumbUrl}
            onAccept={() => dispatch({ type: 'RETAKE_OK' })}
            onRetake={() => { setThumbUrl(null); dispatch({ type: 'RETAKE_AGAIN' }); }}
          />
        );

      case STATES.NOTIFY:
        // The premium "Thank you, please wait in the lobby" splash with the
        // visible 5 s countdown ring. onComplete fires once the ring hits
        // zero — at which point we stop() and reload(). Two safety nets:
        // endSession's own 6 s belt-and-suspenders timer, and the splash's
        // internal countdown, are aligned so the visitor gets exactly one
        // graceful close.
        return (
          <LobbyHandoffSplash
            visitorName={visitorData.visitorName}
            hostName={visitorData.residentName}
            durationMs={5000}
            onComplete={() => {
              try { assistantRef.current?.stop?.(); } catch (e) { /* best effort */ }
              window.location.reload();
            }}
          />
        );

      case STATES.AWAITING:
        return <AwaitingApproval residentName={visitorData.residentName} />;

      case STATES.GRANTED:
        return (
          <AccessGranted
            host={visitorData.residentName}
            directions={{ tower: 'B', floor: 12, walkSec: 120, summary: 'Lifts to your right' }}
            onPass={() => dispatch({ type: 'SHOW_PASS' })}
          />
        );

      case STATES.PASS:
        return (
          <QrPassCard
            pass={{
              visitor: visitorData.visitorName,
              host: visitorData.residentName,
              code: 'CYB-' + Math.random().toString(36).slice(2, 8).toUpperCase(),
              validUntil: new Date(Date.now() + 8*3600*1000).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' }),
            }}
            onDone={() => { assistant.stop(); dispatch({ type: 'DONE' }); }}
          />
        );

      case STATES.POLITE_EXIT:
        return (
          <PoliteExit
            host={visitorData.residentName}
            onLeaveMessage={() => dispatch({ type: 'DONE' })}
            onReschedule={() => dispatch({ type: 'DONE' })}
            onConcierge={() => dispatch({ type: 'DONE' })}
            onDone={() => dispatch({ type: 'DONE' })}
          />
        );

      case STATES.AFTER_HOURS:
        return <AfterHoursAttract onCallSecurity={() => dispatch({ type: 'PANIC' })} />;

      case STATES.ERROR:
        return null; // surfaced via <ErrorCard /> sheet below

      default:
        return null;
    }
  };

  // ------------------------------------------------------------------ MAIN UI
  return (
    <>
    {showResetMask && (
      <div className="kiosk-reset-overlay" aria-hidden="true">
        <div className="ring" />
        <div>Preparing for the next visitor</div>
      </div>
    )}
    <KioskShell
      state={current}
      online={context.online}
      uiMode={uiMode}
      onOpenAdmin={() => dispatch({ type: 'ADMIN_OPEN' })}
      onOpenSecretLogin={() => {
        assistant.stop();
        localStorage.removeItem('authToken');
        localStorage.removeItem('companyId');
        setAuthenticated(false);
      }}
      onHelp={() => dispatch({ type: 'NF_CONCIERGE' })}
      onPanic={() => dispatch({ type: 'PANIC' })}
      onSettings={() => setSettingsOpen(true)}
    >
      {/* Hidden capture canvas (kept off-screen) */}
      <canvas
        ref={canvasRef}
        width="640"
        height="480"
        className="kiosk-canvas-hidden"
        aria-hidden="true"
      />

      {/* Avatar is mounted ALWAYS — even in orb mode — because Priya's TTS
          audio stream flows through TalkingHead's streamAudio() pipeline.
          Unmounting it would silence her. In orb mode the avatar is
          visually hidden via CSS (data-ui-mode="orb"); the Rive orb
          overlays it as the visible presence. */}
      <AvatarStage
        ref={avatarRef}
        onInit={handleInit}
        avatarOptions={{ cameraView: 'upper', lipsyncModules: ['en'] }}
      />

      {uiMode === 'orb' && (
        <OrbStage
          active={assistant.active}
          connecting={assistant.connecting}
          speaking={assistant.speaking}
          online={context.online !== false}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        uiMode={uiMode}
        onChangeUiMode={setUiMode}
      />

      {/* Premium screen transitions. Cross-fade (no `mode="wait"`) — the
          new screen mounts immediately while the old one fades out, so a
          tap on "Let's begin" feels instant instead of waiting ~300 ms for
          the exit.
          IMPORTANT: each motion.div is `position: absolute; inset: 0`. The
          dock screens inside use `.action-dock { position: absolute }`,
          and since framer-motion applies a `transform` during animation it
          creates a new containing block — so the wrapper MUST cover the
          full shell or the dock collapses to a 0-size box (the bug we just
          fixed where the right column vanished entirely). Multiple motion
          divs stack on top of each other during the cross-fade, exactly
          what we want. */}
      <AnimatePresence initial={false}>
        <motion.div
          key={current}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'auto',
            willChange: 'opacity',
          }}
        >
          {renderDock()}
        </motion.div>
      </AnimatePresence>

      {/* Caption rendered at shell level (NOT inside AvatarStage) so it's
          always anchored to the full viewport — independent of any layout
          that scopes the avatar to half the screen (landscape, etc.). */}
      <CaptionStream text={assistant.caption} />

      {current === STATES.ERROR && (
        <ErrorCard
          message={context.lastError}
          onRetry={() => dispatch({ type: 'RETRY' })}
          onConcierge={() => dispatch({ type: 'NF_CONCIERGE' })}
          onDismiss={() => dispatch({ type: 'DISMISS' })}
        />
      )}

      {context.panicOpen && (
        <PanicConfirm
          onConfirm={() => dispatch({ type: 'PANIC_DISMISS' })}
          onCancel={() => dispatch({ type: 'PANIC_DISMISS' })}
        />
      )}

      <AdminOverlay
        open={context.adminOpen}
        sessionId={assistant.sessionId}
        onClose={() => dispatch({ type: 'ADMIN_CLOSE' })}
        onEndSession={() => { assistant.stop(); dispatch({ type: 'RESET' }); dispatch({ type: 'ADMIN_CLOSE' }); }}
        onReprintPass={() => dispatch({ type: 'ADMIN_CLOSE' })}
        onMute={() => dispatch({ type: 'ADMIN_CLOSE' })}
        onLogout={() => {
          assistant.stop();
          localStorage.removeItem('authToken');
          localStorage.removeItem('companyId');
          setAuthenticated(false);
          dispatch({ type: 'ADMIN_CLOSE' });
        }}
      />
    </KioskShell>
    </>
  );
}

export default function App() {
  return (
    <KioskThemeProvider>
      <AppInner />
    </KioskThemeProvider>
  );
}
