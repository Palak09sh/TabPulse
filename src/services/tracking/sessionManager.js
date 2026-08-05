// Core session lifecycle.
//
// - One live session at a time: the domain being viewed in the active tab of
//   the focused window. tabId/windowId live only in this module's in-memory
//   state (for attribution) — they are never persisted; storage.js strips them
//   on every write.
// - Sessions split on DOMAIN change only (CLAUDE.md): switching between two
//   tabs of the same domain keeps one continuous session.
// - Idle / focus loss ends the live session with endedReason "idle"; the next
//   re-engagement starts a fresh session. The data model has no pause/resume,
//   so a coffee break is one ended session plus a new one — per-domain totals
//   are unaffected.
// - Startup reconciliation (recoverOrphanedSessions) is the piece that makes
//   tracking survive MV3 worker restarts: any persisted record missing an
//   `end` is closed with the current time and "worker-restart-recovered".

import { getSessions, replaceSessions, appendSession, updateSession } from '../storage.js'
import { isEngaged, handleWindowFocusChanged as forwardFocusToIdle } from './idle.js'

// In-memory state. Fresh per worker lifetime (an MV3 restart re-imports this
// module), so nothing here is relied on across restarts.
let activeSession = null // { id, domain, start, title, tabId, windowId }
let activeSessionPersisted = false // true once the live session's start is in storage
let focusedWindowId = null
let activeTabId = null

// ---- serialization ---------------------------------------------------------
// All handlers are async (they query chrome.tabs), so they run through this
// promise chain to keep state mutations from interleaving and corrupting
// attribution. A failure logs and the chain continues.
let queue = Promise.resolve()
function enqueue(task) {
  queue = queue.then(task).catch((err) => console.error('sessionManager:', err))
  return queue
}

// ---- helpers ---------------------------------------------------------------

/** Domain from a URL, or null for untrackable schemes (chrome://, about:, …). */
export function domainFromUrl(url) {
  try {
    const { protocol, hostname } = new URL(url)
    return protocol === 'http:' || protocol === 'https:' ? hostname : null
  } catch {
    return null
  }
}

async function getTabOrNull(tabId) {
  try {
    return await chrome.tabs.get(tabId)
  } catch {
    return null // tab closed between event and query
  }
}

/**
 * Start tracking the given tab. Uses the provided url when known (a
 * navigation already told us), otherwise queries the tab. Returns null when
 * the URL isn't trackable — no session for chrome:// or blank pages.
 */
async function startSessionForTab({ tabId, windowId, url }) {
  let domain = url ? domainFromUrl(url) : null
  let title
  const tab = await getTabOrNull(tabId)
  if (tab) {
    if (!domain) domain = domainFromUrl(tab.url)
    title = tab.title
  }
  if (!domain) return null

  activeSession = { id: crypto.randomUUID(), domain, start: Date.now(), tabId, windowId, title }
  activeSessionPersisted = false
  await appendSession(activeSession)
  activeSessionPersisted = true
  return activeSession
}

/** End the live session (if any) and persist the end timestamp. */
async function endActiveSession(endedReason) {
  if (!activeSession) return
  const { id } = activeSession
  activeSession = null
  activeSessionPersisted = false
  await updateSession(id, { end: Date.now(), endedReason })
}

// ---- event handlers (wired from background/index.js in Phase 4) -------------

export function handleTabActivated({ tabId, windowId }) {
  enqueue(async () => {
    if (windowId !== focusedWindowId) return // background window — not being viewed
    activeTabId = tabId
    const tab = await getTabOrNull(tabId)
    const domain = tab ? domainFromUrl(tab.url) : null
    if (activeSession && domain === activeSession.domain) {
      // Same domain (e.g. two tabs of x.com) — session continues; only the
      // attribution tabId changes. This is the "split on domain change ONLY" rule.
      activeSession.tabId = tabId
      return
    }
    await endActiveSession('navigated-away')
    await startSessionForTab({ tabId, windowId })
  })
}

export function handleTabUrlChanged({ tabId, url }) {
  enqueue(async () => {
    if (tabId !== activeTabId) return // not the tab being viewed
    const domain = domainFromUrl(url)
    if (activeSession && domain === activeSession.domain) return // same domain, no split
    await endActiveSession('navigated-away')
    await startSessionForTab({ tabId, windowId: focusedWindowId, url })
  })
}

export function handleTabRemoved(tabId) {
  enqueue(async () => {
    if (tabId === activeTabId) activeTabId = null
    if (activeSession && activeSession.tabId === tabId) {
      await endActiveSession('tab-closed')
    }
  })
}

export function handleWindowFocusChanged(windowId) {
  forwardFocusToIdle(windowId) // keep idle's engagement signal in sync
  enqueue(async () => {
    if (windowId === chrome.windows.WINDOW_ID_NONE) {
      // Chrome lost OS focus — a direct "not engaged" trigger (idle also emits
      // a transition; endActiveSession is idempotent, so only one writes).
      focusedWindowId = chrome.windows.WINDOW_ID_NONE
      activeTabId = null
      await endActiveSession('idle')
      return
    }
    if (windowId === focusedWindowId) return // focus restored to the same window
    focusedWindowId = windowId
    activeTabId = null
    await endActiveSession('navigated-away') // previous window is no longer viewed
    const [tab] = await chrome.tabs.query({ active: true, windowId })
    if (tab) {
      activeTabId = tab.id
      await startSessionForTab({ tabId: tab.id, windowId })
    }
  })
}

export function handleWindowRemoved(windowId) {
  enqueue(async () => {
    if (activeSession && activeSession.windowId === windowId) {
      await endActiveSession('window-closed')
    }
  })
}

export function handleEngagementChanged({ engaged }) {
  enqueue(async () => {
    if (!engaged) {
      activeTabId = null
      await endActiveSession('idle')
      return
    }
    if (activeSession) return // already tracking
    // Re-engaged: resume tracking whichever tab the user is now looking at.
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
    if (!tab) return
    focusedWindowId = tab.windowId
    activeTabId = tab.id
    await startSessionForTab({ tabId: tab.id, windowId: tab.windowId })
  })
}

// ---- startup ----------------------------------------------------------------

/**
 * THE most important piece (CLAUDE.md): on worker startup, any persisted
 * record missing an `end` is an orphan from a worker killed mid-session.
 * Close it with the current time and endedReason "worker-restart-recovered",
 * then write the corrected list back.
 */
export async function recoverOrphanedSessions() {
  const sessions = await getSessions()
  let changed = false
  const now = Date.now()
  for (const session of sessions) {
    if (session.end == null) {
      session.end = now
      session.endedReason = 'worker-restart-recovered'
      changed = true
    }
  }
  if (changed) await replaceSessions(sessions)
}

/**
 * Runs once at worker startup, after idle has seeded its engagement state:
 * reconcile first, then (only if the user is actively engaged) start tracking
 * the currently focused tab so a restart doesn't silently drop live tracking.
 */
export async function bootstrap() {
  await recoverOrphanedSessions()
  if (!isEngaged()) return
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  if (!tab) return
  focusedWindowId = tab.windowId
  activeTabId = tab.id
  await startSessionForTab({ tabId: tab.id, windowId: tab.windowId })
}

/** Public view of the live session for the popup — no internal fields leak. */
export function getActiveSession() {
  return activeSession
    ? { id: activeSession.id, domain: activeSession.domain, start: activeSession.start, title: activeSession.title }
    : null
}

/**
 * Called by the keep-alive alarm. All session writes are eager, so this is
 * normally a no-op — it only re-persists the live session if its original
 * append failed (e.g. a storage write error). Makes the alarm a safety-net
 * flush as well as a worker keep-alive.
 */
export async function onKeepAlivePulse() {
  if (activeSession && !activeSessionPersisted) {
    await appendSession(activeSession)
    activeSessionPersisted = true
  }
}
