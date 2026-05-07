/**
 * kioskMachine — finite-state controller for the kiosk visitor flow.
 *
 * Implemented as a small dependency-free reducer (xstate-shaped) so we don't
 * pull in another runtime. Every screen in the redesign plan maps to ONE
 * state; transitions are dispatched as `{ type, payload? }` events.
 *
 *   States cover: idle/attract -> wake -> language -> consent -> mode ->
 *   live conversation -> resolution (confirm/disambig/notFound) ->
 *   capture (name/mobile/purpose/otp/group) -> biometric (frame/retake) ->
 *   notify -> awaiting -> granted/denied -> pass.
 *   Cross-cutting: keyboard fallback, panic, offline, error, idle timeout,
 *                  after-hours, admin overlay.
 */

export const STATES = Object.freeze({
  ATTRACT:        'attract',
  WAKE:           'wake',
  LANGUAGE:       'language',
  CONSENT:        'consent',
  MODE:           'mode',

  QR_SCAN:        'qr_scan',
  DELIVERY:       'delivery',
  CAB:            'cab',

  LIVE:           'live',
  KEYBOARD:       'keyboard',

  CONFIRM:        'confirm_resident',
  DISAMBIG:       'disambiguation',
  NOT_FOUND:      'resident_not_found',

  CAPTURE_NAME:   'capture_name',
  CAPTURE_MOBILE: 'capture_mobile',
  OTP:            'otp_verify',
  CAPTURE_PURPOSE:'capture_purpose',
  GROUP_SIZE:     'group_size',

  BIOMETRIC:      'biometric_capture',
  RETAKE:         'photo_retake',

  NOTIFY:         'sending_notification',
  AWAITING:       'awaiting_approval',
  GRANTED:        'access_granted',
  PASS:           'pass_card',
  POLITE_EXIT:    'polite_exit',

  AFTER_HOURS:    'after_hours',
  PANIC:          'panic',
  ERROR:          'error',
});

export const initialContext = Object.freeze({
  /** Visitor flow data */
  mode: null,             // 'visitor' | 'qr' | 'delivery' | 'cab' | null
  resident: null,         // { name, unit_id, member_id, ... }
  candidates: [],         // disambiguation list
  visitor: { name: '', mobile: '', purpose: '', groupSize: 1 },
  pass: null,             // { qr, validUntil, host, ... }

  /** UI overlays */
  panicOpen: false,
  adminOpen: false,
  consentVersion: null,   // null until accepted
  online: typeof navigator !== 'undefined' ? navigator.onLine : true,

  /** Diagnostics */
  lastError: null,
  retries: 0,
});

export const initialState = {
  current: STATES.ATTRACT,
  context: initialContext,
};

/**
 * Pure reducer. UI components dispatch domain-flavoured events; backend
 * tool-result handlers map to GO_ events.
 */
export function kioskReducer(state, event) {
  const { current, context } = state;
  const t = event?.type;

  // --- Cross-cutting events fire from any state -----------------------------
  if (t === 'NETWORK_OFFLINE')  return { current, context: { ...context, online: false } };
  if (t === 'NETWORK_ONLINE')   return { current, context: { ...context, online: true } };
  if (t === 'PANIC')            return { current, context: { ...context, panicOpen: true } };
  if (t === 'PANIC_DISMISS')    return { current, context: { ...context, panicOpen: false } };
  if (t === 'ADMIN_OPEN')       return { current, context: { ...context, adminOpen: true } };
  if (t === 'ADMIN_CLOSE')      return { current, context: { ...context, adminOpen: false } };
  if (t === 'ERROR') {
    return { current: STATES.ERROR, context: { ...context, lastError: event.payload || 'Unknown' } };
  }
  if (t === 'RESET') return { ...initialState, context: { ...initialContext, online: context.online } };

  // --- State-specific transitions -------------------------------------------
  switch (current) {
    case STATES.ATTRACT:
      // Single-tap entry: visitor flow only. Wake/Language/Consent/Mode
      // exist in code but are bypassed in the visible flow per product spec.
      if (t === 'APPROACH') {
        return { current: STATES.LIVE, context: { ...context, mode: 'visitor', consentVersion: 'implicit' } };
      }
      if (t === 'SHIFT_END') return { current: STATES.AFTER_HOURS, context };
      break;

    case STATES.WAKE:
      if (t === 'CONTINUE') return { current: STATES.LANGUAGE, context };
      if (t === 'LEAVE')    return { current: STATES.ATTRACT, context };
      break;

    case STATES.LANGUAGE:
      if (t === 'PICK_LANG') return { current: STATES.CONSENT, context };
      break;

    case STATES.CONSENT:
      if (t === 'ACCEPT') {
        return { current: STATES.MODE, context: { ...context, consentVersion: event.payload || 'v1' } };
      }
      if (t === 'DECLINE') return { current: STATES.ATTRACT, context: initialContext };
      break;

    case STATES.MODE:
      if (t === 'PICK_MODE') {
        const m = event.payload;
        if (m === 'qr')       return { current: STATES.QR_SCAN, context: { ...context, mode: m } };
        if (m === 'delivery') return { current: STATES.DELIVERY, context: { ...context, mode: m } };
        if (m === 'cab')      return { current: STATES.CAB, context: { ...context, mode: m } };
        return { current: STATES.LIVE, context: { ...context, mode: 'visitor' } };
      }
      break;

    case STATES.QR_SCAN:
      if (t === 'QR_OK')   return { current: STATES.GRANTED, context: { ...context, pass: event.payload } };
      if (t === 'QR_FAIL') return { current: STATES.LIVE,    context };
      break;

    case STATES.DELIVERY:
      if (t === 'DELIVERY_DONE') return { current: STATES.NOTIFY, context };
      break;

    case STATES.CAB:
      if (t === 'CAB_DONE') return { current: STATES.GRANTED, context };
      break;

    case STATES.LIVE:
      if (t === 'KEYBOARD_OPEN')   return { current: STATES.KEYBOARD, context };
      // Bot handles confirmation verbally — never block the live screen with a
      // ConfirmResident card. Just record the resident in context so the
      // dock can surface the "Visiting: <name>" tag.
      if (t === 'RESIDENT_FOUND')  return { current: STATES.LIVE,     context: { ...context, resident: event.payload } };
      if (t === 'RESIDENT_MULTI')  return { current: STATES.DISAMBIG, context: { ...context, candidates: event.payload || [] } };
      if (t === 'RESIDENT_MISS')   return { current: STATES.NOT_FOUND, context };
      if (t === 'GO_BIOMETRIC')    return { current: STATES.BIOMETRIC, context: { ...context, visitor: { ...context.visitor, ...(event.payload || {}) } } };
      break;

    case STATES.KEYBOARD:
      if (t === 'KEYBOARD_CLOSE') return { current: STATES.LIVE, context };
      break;

    case STATES.CONFIRM:
      if (t === 'CONFIRM_OK')  return { current: STATES.LIVE, context };
      if (t === 'CONFIRM_NO')  return { current: STATES.LIVE, context: { ...context, resident: null } };
      break;

    case STATES.DISAMBIG:
      // Picking returns straight to LIVE — the bot is already asking the
      // next question (name / mobile) so the UI must not stall on a confirm
      // screen. The resolved resident appears as a tag inside LiveVoice.
      if (t === 'DISAMBIG_PICK') {
        return { current: STATES.LIVE, context: { ...context, resident: event.payload, candidates: [] } };
      }
      if (t === 'DISAMBIG_CANCEL') return { current: STATES.LIVE, context: { ...context, candidates: [] } };
      // Re-search: when the visitor says "these aren't right, I meant ..."
      // and the bot calls find_member again, we must REPLACE the candidates
      // shown — not stack the old ones. Three sub-cases:
      if (t === 'RESIDENT_MULTI') {
        // Different name returned multiple matches — refresh the picker.
        return { current: STATES.DISAMBIG, context: { ...context, candidates: event.payload || [], resident: null } };
      }
      if (t === 'RESIDENT_FOUND') {
        // Different name resolved cleanly — drop the picker, mark resident.
        return { current: STATES.LIVE, context: { ...context, resident: event.payload, candidates: [] } };
      }
      if (t === 'RESIDENT_MISS') {
        return { current: STATES.NOT_FOUND, context: { ...context, candidates: [] } };
      }
      break;

    case STATES.NOT_FOUND:
      if (t === 'NF_SPELL')     return { current: STATES.KEYBOARD, context };
      if (t === 'NF_UNIT')      return { current: STATES.KEYBOARD, context };
      if (t === 'NF_CONCIERGE') return { current: STATES.POLITE_EXIT, context };
      break;

    case STATES.BIOMETRIC:
      if (t === 'CAPTURED')   return { current: STATES.RETAKE, context };
      if (t === 'CAPTURE_OK') return { current: STATES.NOTIFY, context };
      break;

    case STATES.RETAKE:
      if (t === 'RETAKE_OK')    return { current: STATES.NOTIFY, context };
      if (t === 'RETAKE_AGAIN') return { current: STATES.BIOMETRIC, context };
      break;

    case STATES.NOTIFY:
      if (t === 'NOTIFY_DONE') return { current: STATES.AWAITING, context };
      break;

    case STATES.AWAITING:
      if (t === 'APPROVED') return { current: STATES.GRANTED, context: { ...context, pass: event.payload } };
      if (t === 'DENIED')   return { current: STATES.POLITE_EXIT, context };
      break;

    case STATES.GRANTED:
      if (t === 'SHOW_PASS') return { current: STATES.PASS, context };
      if (t === 'DONE')      return { ...initialState, context: { ...initialContext, online: context.online } };
      break;

    case STATES.PASS:
      if (t === 'DONE') return { ...initialState, context: { ...initialContext, online: context.online } };
      break;

    case STATES.POLITE_EXIT:
      if (t === 'DONE') return { ...initialState, context: { ...initialContext, online: context.online } };
      break;

    case STATES.AFTER_HOURS:
      if (t === 'SHIFT_START') return { current: STATES.ATTRACT, context };
      break;

    case STATES.ERROR:
      if (t === 'RETRY')   return { ...initialState, context: { ...initialContext, online: context.online } };
      if (t === 'DISMISS') return { ...initialState, context: { ...initialContext, online: context.online } };
      break;

    default: break;
  }

  return state;
}

/** Idle-timeout helper: returns ms until auto-reset for a given state. */
export function idleTimeoutFor(stateName) {
  switch (stateName) {
    case STATES.WAKE:
    case STATES.LANGUAGE:
    case STATES.CONSENT:
    case STATES.MODE:        return 90_000;
    case STATES.LIVE:        return 180_000;
    case STATES.CONFIRM:
    case STATES.DISAMBIG:
    case STATES.NOT_FOUND:   return 120_000;
    case STATES.AWAITING:    return 240_000;
    case STATES.GRANTED:
    case STATES.PASS:        return 30_000;
    case STATES.POLITE_EXIT: return 20_000;
    default:                 return 0;
  }
}
