// Idle detection — combines two independent signals into one "engaged" state.
//
// Rule from CLAUDE.md: chrome.idle alone misses "switched to another app but
// didn't go idle", so Chrome losing OS focus is also a first-class trigger.
// The user is engaged only when BOTH hold:
//   - chrome.idle reports 'active' (not 'idle'/'locked'), AND
//   - Chrome holds OS focus (focused window !== chrome.windows.WINDOW_ID_NONE)
//
// Registration split: chrome.idle is owned here; chrome.windows events stay
// owned by windowEvents.js (single registrant). Background wiring (Phase 4)
// feeds windowEvents' handler into handleWindowFocusChanged() below.

/** chrome.idle's onStateChanged/queryState detection threshold, in seconds. */
const DETECTION_INTERVAL_SECONDS = 60

// In-memory signal state. MV3 workers restart fresh, so listeners re-register
// on every start and queryState seeds the initial value (onStateChanged only
// fires on *changes*, so a restart while idle would otherwise start "active").
let idleState = 'active'
let focusLost = false
let engaged = true
let notifyTransition = () => {}

function evaluate() {
  const nextEngaged = idleState === 'active' && !focusLost
  if (nextEngaged !== engaged) {
    engaged = nextEngaged
    notifyTransition({ engaged, idleState, focusLost })
  }
}

/**
 * Feed a window-focus event into the combination. Called by the background
 * wiring with the raw windowId from windowEvents.js. The WINDOW_ID_NONE case
 * is the "switched to another app" trigger that chrome.idle can miss.
 */
export function handleWindowFocusChanged(windowId) {
  focusLost = windowId === chrome.windows.WINDOW_ID_NONE
  evaluate()
}

/** Current derived engagement state (for sessionManager lookups). */
export function isEngaged() {
  return engaged
}

/**
 * Register chrome.idle and begin combining signals.
 * @param {{ onTransition?: (info: {engaged: boolean, idleState: string, focusLost: boolean}) => void }} [handlers]
 */
export function initIdleDetection(handlers = {}) {
  notifyTransition = handlers.onTransition ?? (() => {})

  // Set the idle threshold explicitly (matches the queryState seed below).
  chrome.idle.setDetectionInterval(DETECTION_INTERVAL_SECONDS)

  // Trigger A — "went idle": keyboard/mouse input stops, or screen locks.
  chrome.idle.onStateChanged.addListener((state) => {
    idleState = state
    evaluate()
  })

  // Seed current state in case the worker restarted while idle/locked.
  // Returning the promise lets background init await the seed, so
  // sessionManager.bootstrap() consults the REAL engagement state and never
  // starts tracking a session the user isn't actually looking at.
  return chrome.idle.queryState(DETECTION_INTERVAL_SECONDS).then((state) => {
    idleState = state
    evaluate()
  })
}
