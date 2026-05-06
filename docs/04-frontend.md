# 04 — Frontend reference

> *The complete map of the React side of the project. Use this as a lookup
> when you need to find the right file or understand an existing one.*

**Type:** Reference · **Audience:** Frontend devs + AI agents

---

## Files at a glance

```
frontend/src/
├── App.jsx                         # Top-level orchestrator (state + render)
├── main.jsx                        # ReactDOM bootstrap (StrictMode wrapped)
├── index.css                       # Pre-redesign global CSS (legacy)
├── App.css                         # Imports tokens.css + globals.css
│
├── api/                            # Plain HTTP wrappers, no UI
│   ├── client.js                   # base URL helpers, fetch wrapper
│   ├── chat.js                     # POST /chat
│   └── visitor.js                  # uploadVisitorImage, createVisitorEntry,
│                                   # addVisitorLog, sendFcmNotification
│
├── design/                         # The design system (CSS + theme provider)
│   ├── tokens.css                  # Every CSS variable in the system
│   ├── globals.css                 # Resets + kiosk-specific rules
│   ├── theme.jsx                   # KioskThemeProvider + useTheme hook
│   └── icons.js                    # HugeIcons re-exports
│
├── state/
│   └── kioskMachine.js             # The xstate-shaped reducer + STATES constants
│
├── features/
│   ├── auth/
│   │   ├── Login.jsx               # Login screen (warm, Linear-inspired)
│   │   └── Login.css
│   └── assistant/
│       └── useAssistant.js         # The voice pipeline (mic ↔ Gemini ↔ avatar)
│
├── components/
│   ├── Avatar.jsx                  # 3D avatar — DO NOT MODIFY
│   ├── Avatar.css
│   ├── Waveform.jsx                # Audio visualiser — DO NOT MODIFY
│   ├── Waveform.css
│   ├── shell/                      # Top-level frame components
│   │   ├── KioskShell.jsx
│   │   ├── StatusRail.jsx
│   │   ├── AvatarStage.jsx
│   │   ├── ActionDock.jsx
│   │   ├── TrustFooter.jsx
│   │   ├── CaptionStream.jsx
│   │   └── shell.css               # All shell styling
│   ├── ui/
│   │   ├── index.jsx               # All UI primitives
│   │   └── ui.css
│   └── screens/                    # One file per logical group of screens
│       ├── PreEngagement.jsx       # Idle, Wake, LangPicker, Consent, ModeGrid
│       ├── Conversation.jsx        # LiveVoice
│       ├── Resolution.jsx          # ConfirmResident, Disambiguation, NotFound
│       ├── Capture.jsx             # ProgressiveField, OtpVerify, GroupStepper,
│       │                           # BiometricFrame, PhotoRetake
│       ├── Finalize.jsx            # NotificationSending, AwaitingApproval,
│       │                           # AccessGranted, PoliteExit, QrPassCard
│       └── Edge.jsx                # OfflineBanner, ErrorCard, PanicConfirm,
│                                   # AfterHoursAttract, AdminOverlay, etc.
│
└── talkinghead/                    # Vendored 3D avatar lib — DO NOT MODIFY
```

> **Hard rule for AI agents and humans alike:** the existing `Avatar`,
> `Waveform`, and `talkinghead/` code are **not** to be modified. They
> work. The redesign deliberately wrapped them rather than touching them.

---

## Design system (`design/`)

### `tokens.css`

The single source of truth for all visual properties. Every component
reads from these variables; nothing should hard-code colours, font
sizes, spacing, or motion timings.

**Type stacks**

| Token | Stack | Used for |
|---|---|---|
| `--font-display` | Fraunces, Tiempos Headline, GT Sectra, Georgia, serif | Dock titles, hero copy |
| `--font-sans` | Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif | Body, buttons, captions |
| `--font-mono` | JetBrains Mono, Geist Mono, ui-monospace, Consolas, monospace | Eyebrow labels, codes |

Google Fonts are imported at the top of `tokens.css` (Inter, Fraunces
opsz 9–144 weights 300–500, JetBrains Mono 400–500).

**Type scale**

Fluid `clamp()` based — tuned for portrait kiosks at 1080×1920 but
graceful at all sizes:
`--fs-mono`, `--fs-label`, `--fs-body`, `--fs-caption`, `--fs-h3`,
`--fs-h2`, `--fs-h1`, `--fs-hero`.

Line heights: `--lh-tight: 1.15`, `--lh-normal: 1.45`, `--lh-loose: 1.6`.
Letter spacing: `--tracking-mono: 0.12em`, `--tracking-display: -0.02em`.

**Spacing (4px scale)**

`--sp-1` … `--sp-9` → `4, 8, 12, 16, 24, 40, 64, 96, 160px`.

**Radii**

`--r-card: 12px`, `--r-sheet: 20px`, `--r-pill: 999px`,
`--r-input: 10px`.

**Touch targets** (kiosk-grade)

`--hit-min: 64px`, `--hit-large: 88px`, `--hit-cta: 72px`.

**Motion**

| Token | Value |
|---|---|
| `--ease-linear` / `--ease-smooth` | cubic-bezier curves |
| `--dur-instant` | `120ms` |
| `--dur-fast` | `180ms` |
| `--dur-base` | `240ms` |
| `--dur-slow` | `420ms` |
| `--dur-breath` | `4000ms` (avatar halo breathing) |

`@media (prefers-reduced-motion: reduce)` zeroes durations and stops the
breathing animation (`--dur-breath: 9999s`).

**Colours**

The palette is intentionally **theme-invariant for accent colours** and
**theme-variant for surfaces**.

Accents (always the same):
- `--accent: #C96342` — terracotta. The hero colour of the kiosk.
- `--accent-hover`, `--accent-soft`, `--accent-ring`, `--accent-glow`.
- `--trust-1` / `--trust-2` / `--trust-grad` — purple gradient (Stripe-ish).
- `--success`, `--warning`, `--critical`.

Surfaces switch based on `[data-theme="day"|"night"]` on `<html>`:
`--bg-base`, `--bg-elevated`, `--bg-recessed`, `--bg-overlay`,
`--bg-scrim`; `--fg-strong`, `--fg`, `--fg-muted`, `--fg-faint`,
`--fg-on-accent`; `--border-strong`, `--border-soft`; `--shadow-1` …
`--shadow-3`.

Accessibility overrides: `[data-contrast="high"]` boosts muted text and
border colours; `[data-text="large"]` increases body, caption, h1 and h2
font sizes.

Layout: `--rail-h: 72px`, `--footer-h: 52px`, `--dock-min-h: 32vh`,
`--safe-x: 24px`.

### `theme.jsx`

```jsx
import { KioskThemeProvider, useTheme } from './design/theme';

<KioskThemeProvider defaultLang="en">
  <App />
</KioskThemeProvider>
```

**Hook return value:**

```js
const {
  theme, setTheme, cycleTheme,           // 'day' | 'night'
  contrast, setContrast, toggleContrast, // 'normal' | 'high'
  text, setText, toggleLargeText,        // 'normal' | 'large'
  mode, setMode,                         // 'default' | 'wheelchair' | 'audio-only'
  lang, setLang,                         // 'en' (others reserved, see LANGUAGES)
} = useTheme();
```

**Side effects on `<html>`:**

```html
<html data-theme="day"
      data-contrast="normal"
      data-text="normal"
      data-mode="default"
      data-lang="en">
```

All UI styling reads from these attributes. To preview night mode in
DevTools, just edit the `data-theme` attribute on the `<html>` element.

**Auto theme:** `computeAutoTheme()` returns `'day'` between 7:00 and 18:59,
`'night'` otherwise. The provider polls every 5 minutes and updates
unless the user has manually cycled (which sets
`localStorage.setItem('kiosk:theme:locked', '1')`).

**`LANGUAGES`** is exported for completeness but currently the StatusRail
**does not** show a language picker. English is the only flow per product
spec.

### `globals.css`

- Box-sizing reset; HTML/body fill the viewport, `overflow: hidden`,
  `touch-action: manipulation`, no tap highlight.
- `user-select: none` on the body; `text` enabled for inputs/textareas.
- Buttons inherit font; focus ring uses `--accent-ring`.
- Keyframes: `kioskFadeIn`, `kioskSlideUp`, `kioskHaloBreathe`,
  `kioskPulse`, `kioskShimmer`.
- Utilities: `.display` (display font), `.mono-label`.

### `icons.js`

Centralised re-exports of HugeIcons. We use `@hugeicons/react`'s
`HugeiconsIcon` component plus icons from `@hugeicons/core-free-icons`.
The wrapper is so the rest of the app does not have to remember the
two-package split.

Icons in active use include:
`Globe02Icon`, `Wifi01Icon`, `WifiOffIcon`, `Clock01Icon`, `AccessIcon`,
`Sun03Icon`, `Moon02Icon`, `TextWrapIcon`, `UserIcon`, `UserGroupIcon`,
`QrCode01Icon`, `PackageIcon`, `CarIcon`, `Mic01Icon`, `MicOff01Icon`,
`KeyboardIcon`, `Camera01Icon`, `Image01Icon`, `Search01Icon`,
`Building01Icon`, `Building03Icon`, `PhoneOff01Icon`, `CallIcon`,
`Tick02Icon`, `Cancel01Icon`, `ArrowLeft01Icon`, `ArrowRight01Icon`,
`ArrowUp01Icon`, `PlusSignIcon`, `MinusSignIcon`, `ShieldKeyIcon`,
`LockIcon`, `InformationCircleIcon`, `HelpCircleIcon`, `Alert01Icon`,
`CheckmarkCircle02Icon`, `AlertCircleIcon`, `ClockIcon`, `Loading03Icon`,
`Settings02Icon`, `Logout01Icon`, `Video01Icon`, `EarIcon`.

> **History:** the project initially used Lucide; it migrated to HugeIcons
> per product direction. A few HugeIcons names did not match the obvious
> guess (`AccessibilityIcon` → `AccessIcon`, `Keyboard01Icon` →
> `KeyboardIcon`, `Lock01Icon` → `LockIcon`). If you are adding a new
> icon, run a quick `node --input-type=module -e "import('@hugeicons/core-free-icons').then(m => console.log(Object.keys(m).filter(k => k.includes('YourGuess'))))"`
> to verify the name before importing.

---

## State machine (`state/kioskMachine.js`)

A pure JavaScript reducer in xstate-shape. Three exports:

- `STATES` — frozen object of state name constants
- `initialState`, `initialContext`
- `kioskReducer(state, event)`
- `idleTimeoutFor(stateName)` — for the auto-reset timer

### State catalogue

| State | UI screen | Used in current visitor flow? |
|---|---|---|
| `ATTRACT` | `IdleAttract` | ✅ entry point |
| `WAKE` | `ApproachWake` | ❌ component exists, never reached |
| `LANGUAGE` | `LanguagePicker` | ❌ bypassed (English only) |
| `CONSENT` | `ConsentSheet` | ❌ bypassed (implicit consent) |
| `MODE` | `ModeGrid` | ❌ bypassed (visitor only) |
| `QR_SCAN` / `DELIVERY` / `CAB` | (Edge.jsx) | ❌ not yet wired |
| `LIVE` | `LiveVoice` | ✅ active conversation |
| `KEYBOARD` | (removed) | ❌ keyboard fallback dropped per spec |
| `CONFIRM` | `ConfirmResident` | ❌ skipped (bot confirms verbally) |
| `DISAMBIG` | `Disambiguation` | ✅ when multiple matches |
| `NOT_FOUND` | `ResidentNotFound` | ✅ when no match |
| `CAPTURE_NAME` / `_MOBILE` / `_PURPOSE` | `ProgressiveField` | ❌ voice handles these now |
| `OTP` | `OtpVerify` | ❌ not in current flow |
| `GROUP_SIZE` | `GroupStepper` | ❌ not in current flow |
| `BIOMETRIC` | overlay via `BiometricFrame` | ⚠️ overlay used, FSM state not entered |
| `RETAKE` | `PhotoRetake` | ❌ not yet wired |
| `NOTIFY` | `NotificationSending` | ⚠️ dispatched but transition is no-op (stays LIVE) |
| `AWAITING` | `AwaitingApproval` | ⚠️ dispatched but transition is no-op |
| `GRANTED` | `AccessGranted` | ❌ not yet wired |
| `PASS` | `QrPassCard` | ❌ not yet wired |
| `POLITE_EXIT` | `PoliteExit` | ❌ not yet wired |
| `AFTER_HOURS` | `AfterHoursAttract` | ❌ stub only |
| `PANIC` (overlay flag) | `PanicConfirm` | ✅ via TrustFooter |
| `ERROR` | `ErrorCard` | ✅ via cross-cutting `ERROR` event |

> **Important:** *"❌ component exists, never reached"* is an intentional
> result of the streamlined visitor-only flow. The components are kept
> in the codebase because the **state machine still models the full
> kiosk lifecycle** for future re-enablement (delivery, cab, OTP, etc.).
> Don't delete them. See [09 — Context for agents](./09-context-for-agents.md).

### Transitions

The reducer handles **cross-cutting events** from any state:

| Event | Effect |
|---|---|
| `NETWORK_OFFLINE` / `NETWORK_ONLINE` | toggles `context.online` |
| `PANIC` / `PANIC_DISMISS` | toggles `context.panicOpen` |
| `ADMIN_OPEN` / `ADMIN_CLOSE` | toggles `context.adminOpen` |
| `ERROR` | → `STATES.ERROR`, sets `lastError` from payload |
| `RESET` | back to `initialState` (preserves `context.online`) |

State-specific transitions (only the visitor-flow-relevant ones shown;
full table in source):

| Current | Event | Next |
|---|---|---|
| `ATTRACT` | `APPROACH` | `LIVE` (sets `mode: 'visitor'`, `consentVersion: 'implicit'`) |
| `LIVE` | `RESIDENT_FOUND` | `LIVE` (no transition; just stores resident) |
| `LIVE` | `RESIDENT_MULTI` | `DISAMBIG` (with `candidates: payload`) |
| `LIVE` | `RESIDENT_MISS` | `NOT_FOUND` |
| `DISAMBIG` | `DISAMBIG_PICK` | `LIVE` (with resident set, candidates cleared) |
| `DISAMBIG` | `DISAMBIG_CANCEL` | `LIVE` (candidates cleared) |
| `NOT_FOUND` | `NF_CONCIERGE` | `POLITE_EXIT` |

Note: `ConfirmResident` is **deliberately skipped** in the new flow. The
bot confirms verbally, the dock shows a `Visiting: …` tag, and we go
back to `LIVE` directly. See [09 — Context for agents](./09-context-for-agents.md).

### `idleTimeoutFor(stateName)`

Returns milliseconds until auto-reset. Called from `App.jsx` to set up a
single timer that fires `RESET` when the visitor walks away.

```
WAKE/LANGUAGE/CONSENT/MODE → 90_000
LIVE                        → 180_000
CONFIRM/DISAMBIG/NOT_FOUND  → 120_000
AWAITING                    → 240_000
GRANTED/PASS                → 30_000
POLITE_EXIT                 → 20_000
otherwise                   → 0 (no timeout)
```

---

## Shell components (`components/shell/`)

### `KioskShell.jsx`

The top-level frame. Renders the universal background (`/public/New_bg.png`),
sets `data-state` on `<html>` for screen-aware CSS, and composes:

```
StatusRail (top, fixed)
  └─ children (avatar stage + dock + overlays + caption)
TrustFooter (bottom, fixed)
```

Props: `state`, `online`, `onOpenAdmin`, `onOpenSecretLogin`, `onHelp`,
`onPanic`, `children`.

### `StatusRail.jsx`

Top bar. Brand mark on the left (triple-tap → `onOpenAdmin`, five-tap →
`onOpenSecretLogin`), clock in centre (auto-updates every 30 s, AM/PM
format), accessibility cluster on the right:

- Mode cycle (`default` → `wheelchair` → `audio-only`)
- Large text toggle
- Theme cycle (locks the auto-day/night switch)
- Online indicator

> Language picker was **removed** per product spec (English only).

### `AvatarStage.jsx`

`React.forwardRef` wrapper that renders `<Avatar>` (the unmodified 3D
component) inside `.stage > .stage-avatar`, with a warm radial halo
(`.stage-halo`).

```jsx
<AvatarStage ref={avatarRef} onInit={handleInit} avatarOptions={...}>
  {isCapturing && <BiometricFrame ... />}
</AvatarStage>
```

`captionSlot` prop existed initially but is now **unused** — the caption
is rendered at the shell level, not inside the stage. See
[09 — Context for agents](./09-context-for-agents.md#why-the-caption-moved-out-of-avatarstage).

### `ActionDock.jsx`

Bottom contextual area. Reusable shell for any screen:

```jsx
<ActionDock eyebrow="Listening" title="I'm listening — go ahead.">
  <Tag>Visiting: Tanaji</Tag>
  <Waveform analyser={...} active color="#C96342" />
  <Button variant="danger" iconLeft={MicOff01Icon}>End conversation</Button>
</ActionDock>
```

Props: `eyebrow`, `title`, `sub`, `children`, `dense`.

CSS notes (`shell.css`):

- `position: absolute`, anchored to `bottom: var(--footer-h)`.
- Cross-fade animation (`dockFadeIn`, 180 ms) on every screen swap.
  **Not** a slide-up — slide-up replays on every state transition and
  caused the stutter described in the redesign history.
- `align-items: center; text-align: center` plus a max-width on internal
  blocks for proper centering.

### `TrustFooter.jsx`

Persistent bottom strip. Trust badge ("Encrypted end-to-end"), Help
button, SOS button. The previous "DPDP Act" badge was removed per spec.

### `CaptionStream.jsx`

Movie-subtitle-style streaming caption.

- Mounted **at the shell level** (sibling to `KioskShell`'s children),
  not inside `AvatarStage`.
- `position: fixed`, `left: 10px`, `right: 10px` (near full-width).
- `MAX_CHARS = 110` tail-window: only the most recent 110 chars are
  rendered, cut on word boundaries. Older words drop off the left.
- 2-line cap is enforced by an **inner div** with
  `max-height: line-height × font-size × 2; overflow: hidden`.
  This guarantees a 3rd line is **mathematically impossible** to peek
  through.
- Filters: `isCleanCaption()` rejects strings starting with `{` / `[`,
  `functionCall` / `toolCall` / `tool_call` substrings, and lines that
  look like JSON `"key":` patterns.
- Hidden entirely when `data-mode="audio-only"`.

---

## UI primitives (`components/ui/index.jsx`)

| Export | Key props |
|---|---|
| `Button` | `variant: 'default' \| 'primary' \| 'ghost' \| 'danger'`, `size: 'md' \| 'lg'`, `iconLeft`, `iconRight`, `block` |
| `Pill` | `active`, `onClick`, `children` |
| `Card` | `as`, `icon`, `title`, `sub`, `onClick` (interactive if set), `children` |
| `Field` | `label`, `hint`, `...inputProps` |
| `Choice` | `index`, `name`, `meta`, `selected`, `onClick` (with `.is-selected` flash animation when `selected: true`) |
| `ChoiceList` | wrapper |
| `Stepper` | `value`, `min`, `max`, `onChange` |
| `OtpInput` | `length`, `value`, `onChange` |
| `Tag` | `children`, optional `onClick` |
| `Progress` | indeterminate bar |
| `PulseDot` | small live indicator |
| `TouchKeyboard` | `value`, `onChange`, `onSubmit`, `numericOnly` (currently unused) |
| `Sheet` | `onDismiss`, `dismissable`, `title`, `eyebrow`, `children` |
| `IdleDots` | three-dot loading affordance |

All primitives read from the design tokens. Don't introduce new
hard-coded colours or spacing — extend the tokens instead.

---

## Screen catalogue (`components/screens/`)

### `PreEngagement.jsx`

| Export | Purpose | Used? |
|---|---|---|
| `IdleAttract({ onApproach })` | Idle "Tap to begin" CTA | ✅ |
| `ApproachWake({ onContinue, onLeave })` | Wake gate | ❌ |
| `LanguagePicker({ onPick })` | Language selection | ❌ |
| `ConsentSheet({ onAccept, onDecline })` | Privacy consent | ❌ |
| `ModeGrid({ onPick })` | Visitor / QR / Delivery / Cab / Group | ❌ |

### `Conversation.jsx`

| Export | Purpose |
|---|---|
| `LiveVoice({ active, connecting, status, analyser, visitor, onStop })` | The listening screen. Single-state UI: while `connecting`, eyebrow says *"Connecting…"*; when `active`, says *"Listening"*. Always shows the End-conversation button. |

`KeyboardFallback` was removed entirely.

### `Resolution.jsx`

| Export | Purpose |
|---|---|
| `ConfirmResident({ resident, onYes, onNo })` | Single-match confirmation (currently unreachable — see state-machine notes) |
| `Disambiguation({ candidates, autoPickedKey, onPick, onCancel })` | Multi-match list. Each row labelled "Option N · …". `autoPickedKey` flashes the row terracotta when set. |
| `ResidentNotFound({ onTryAgain, onConcierge })` | No-match screen. *Spell* / *Enter unit* options removed (voice-first only). |

`meta(r)` helper builds the location label from `r.tower` / `r.building`,
**deliberately ignoring `unit_id`** per product spec. `optionLabel(idx)`
returns `"Option N"`.

### `Capture.jsx`

| Export | Purpose | Used? |
|---|---|---|
| `ProgressiveField({ visitor, onNext, onBack })` | Generic capture-name / mobile / purpose | ❌ |
| `OtpVerify` | OTP input | ❌ |
| `GroupStepper` | Group-size stepper | ❌ |
| `BiometricFrame({ videoRef, count, caption })` | Camera overlay during photo capture | ✅ (used as overlay, not as a state-machine screen) |
| `PhotoRetake` | Retake / accept | ❌ |

### `Finalize.jsx`

| Export | Purpose | Used? |
|---|---|---|
| `NotificationSending` | "Notifying your host…" | ❌ |
| `AwaitingApproval` | "Waiting for approval…" | ❌ |
| `AccessGranted` | Success + directions | ❌ |
| `PoliteExit` | Graceful close-out | ❌ |
| `QrPassCard` | QR access pass | ❌ |

### `Edge.jsx`

| Export | Purpose | Used? |
|---|---|---|
| `OfflineBanner` | Shown in dock when offline + ATTRACT | ✅ |
| `ErrorCard({ message, onRetry, onConcierge, onDismiss })` | Error overlay | ✅ |
| `PanicConfirm({ onConfirm, onCancel })` | SOS confirmation sheet | ✅ |
| `AfterHoursAttract({ onCallSecurity })` | Out-of-hours attract | ❌ |
| `AdminOverlay({ open, onClose, onLogout, ... })` | Admin overlay (triple-tap brand) | ✅ |
| `IdleTimeoutBanner`, `QrScanScreen`, `DeliveryScreen`, `CabScreen` | reserved | ❌ |

---

## `App.jsx` — the orchestrator

`App.jsx` is the **only** place that reaches across boundaries. It owns:

1. **The state machine** (`useReducer(kioskReducer, initialState)`).
2. **The assistant hook** (`useAssistant(VITE_GEMINI_API_KEY, headRef, handleToolResult)`).
3. **Visitor capture state** (`visitorData`, `isCapturing`, `captureCount`).
4. **The render switch** (`renderDock()` chooses the dock screen by current state).

### Key flows

**Tool-result bridge** (`handleToolResult(toolName, result)`):

| Tool | Action |
|---|---|
| `find_member` (single) | `dispatch({ type: 'RESIDENT_FOUND', payload: r })` + `setVisitorData({ residentName: r.name })` |
| `find_member` (multiple) | `dispatch({ type: 'RESIDENT_MULTI', payload: result.data })` |
| `update_visitor_info` | nod gesture; merge fields into `visitorData`; if `current === DISAMBIG`, run the **3-tier auto-resolve** (see below) |
| `register_visitor` (success) | invokes `handleRegistration(result)` — camera capture + CubeOne API chain |

**Disambiguation auto-resolve** — see [05 — Voice & AI](./05-voice-and-ai.md#disambiguation-by-ordinal)
for the full story. Priority order:

1. `ordinalPickRef` (set by `useEffect` watching `assistant.userUtterance`)
2. Unique candidate match by name OR by combined name + tower string
3. First candidate (last-resort fallback)

After a 550ms terracotta flash on the chosen row, dispatches
`DISAMBIG_PICK`.

**Smooth transitions** — `startConversation()` defers `assistant.start()`
by two `requestAnimationFrame`s so the React render commits **before**
`getUserMedia` and the AudioWorklet boot. This eliminates the pre-redesign
stutter when going from idle → live.

**Idle reset** — `useEffect` schedules a single `setTimeout(RESET,
idleTimeoutFor(current))` whenever `current` changes.

---

## Pitfalls to avoid

- **Do not** modify `Avatar.jsx`, `Waveform.jsx`, or `talkinghead/`.
- **Do not** introduce hard-coded colours, font sizes, or spacing —
  extend the tokens.
- **Do not** put network calls in screen components — go through `api/`.
- **Do not** put React state in `state/kioskMachine.js` — it is a pure
  reducer.
- **Do not** restore the slide-up animation on `.action-dock` — the
  cross-fade is intentional, slide-up restored the stutter.
- **Do not** change `CaptionStream` to `display: -webkit-box;
  -webkit-line-clamp: 2` — that adds a horizontal "…" mid-word. Keep the
  inner-div + `max-height` approach.

For the **why** behind these rules, read [09 — Context for agents](./09-context-for-agents.md).
