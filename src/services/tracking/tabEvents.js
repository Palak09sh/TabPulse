// chrome.tabs event listeners. Plural file name — always the plural variant.
//
// Phase 1 registers the listeners and forwards raw events to handlers.
// Phase 4 wires those handlers to sessionManager.

/**
 * Registers the tab listeners.
 * Handlers are optional (no-op by default) so this module can be imported
 * before the background wiring exists.
 *
 * @param {object} [handlers]
 * @param {(info: {tabId: number, windowId: number}) => void} [handlers.onTabActivated]
 * @param {(info: {tabId: number, url: string}) => void} [handlers.onTabUrlChanged]
 * @param {(tabId: number) => void} [handlers.onTabRemoved]
 */
export function initTabEvents(handlers = {}) {
  const { onTabActivated = () => {}, onTabUrlChanged = () => {}, onTabRemoved = () => {} } = handlers

  // Fires when the active tab changes within a window: the user switches
  // tabs, opens a new tab (it becomes active), or closes the active tab so
  // another one takes focus. Receives { tabId, windowId }.
  chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
    onTabActivated({ tabId, windowId })
  })

  // Fires on many tab state changes (loading, title change, url change, …).
  // We only act on changeInfo.url, which fires when the tab navigates to a
  // new URL — typed address, clicked link, redirect, or reload.
  // Note: same-document (SPA pushState) navigations do NOT produce a url
  // change here; that's a deliberate v1 simplification — sessions split on
  // domain change only.
  chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.url) {
      onTabUrlChanged({ tabId, url: changeInfo.url })
    }
  })

  // Fires when a tab is removed from a window (closed by the user, or its
  // window closed). Lets sessionManager close the session with
  // endedReason "tab-closed" — closing the tab you're on is distinct from
  // navigating away from it.
  chrome.tabs.onRemoved.addListener((tabId) => {
    onTabRemoved(tabId)
  })
}
