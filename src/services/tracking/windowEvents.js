// chrome.windows event listeners. Plural file name — this is windowEvents,
// never windowEvent.
//
// Phase 1 registers the listeners and forwards raw events to handlers.
// Phase 2 combines this focus signal with chrome.idle for full idle detection.

/**
 * Registers the window focus listener.
 * Handlers are optional (no-op by default) so this module can be imported
 * before the background wiring exists.
 *
 * @param {object} [handlers]
 * @param {(windowId: number) => void} [handlers.onWindowFocusChanged]
 * @param {(windowId: number) => void} [handlers.onWindowRemoved]
 */
export function initWindowEvents(handlers = {}) {
  const { onWindowFocusChanged = () => {}, onWindowRemoved = () => {} } = handlers

  // Fires when the focused window changes. Receives the id of the window
  // that gained focus, or chrome.windows.WINDOW_ID_NONE (-1) when Chrome
  // itself lost OS focus (user switched to another application).
  // The -1 case is a first-class signal here — it's half of the idle
  // detection story (the other half is chrome.idle in Phase 2).
  chrome.windows.onFocusChanged.addListener((windowId) => {
    onWindowFocusChanged(windowId)
  })

  // Fires when a window is closed. Lets sessionManager close the session for
  // that window with endedReason "window-closed".
  chrome.windows.onRemoved.addListener((windowId) => {
    onWindowRemoved(windowId)
  })
}
