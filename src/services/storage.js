// THE single storage layer for the whole project.
//
// - All persistence goes through chrome.storage.local. Never use the web
//   Storage APIs (local/session), and never create another storage module.
// - The background worker keeps no durable state in memory, so anything
//   that must survive a worker restart lives here.
// - Persisted session record shape (see CLAUDE.md):
//     { id, domain, start, end, endedReason, title? }
//   tabId/windowId are tracked only in sessionManager's in-memory state and
//   are STRIPPED here on every write — this module is the enforcement point
//   for that invariant, so no caller can ever leak them into storage.

export const SESSIONS_KEY = 'sessions'

// Promise wrappers over chrome.storage.local (MV3 supports promises natively).
const storageGet = (keys) => chrome.storage.local.get(keys)
const storageSet = (values) => chrome.storage.local.set(values)

/** Drop fields that must never be persisted (tabId/windowId). */
function stripInternalFields(session) {
  const persisted = { ...session }
  delete persisted.tabId
  delete persisted.windowId
  return persisted
}

/** Read all session records. Returns [] when nothing is stored yet. */
export async function getSessions() {
  const stored = await storageGet(SESSIONS_KEY)
  return Array.isArray(stored[SESSIONS_KEY]) ? stored[SESSIONS_KEY] : []
}

/** Append one session record (tabId/windowId are stripped on write). */
export async function appendSession(session) {
  const sessions = await getSessions()
  sessions.push(stripInternalFields(session))
  await storageSet({ [SESSIONS_KEY]: sessions })
}

/**
 * Merge `patch` into the session with the given id.
 * Returns false (and writes nothing) if no such session exists.
 */
export async function updateSession(id, patch) {
  const sessions = await getSessions()
  const index = sessions.findIndex((s) => s.id === id)
  if (index === -1) return false
  sessions[index] = { ...sessions[index], ...stripInternalFields(patch) }
  await storageSet({ [SESSIONS_KEY]: sessions })
  return true
}

/** Replace the entire session list (used by startup reconciliation). */
export async function replaceSessions(sessions) {
  await storageSet({ [SESSIONS_KEY]: sessions.map(stripInternalFields) })
}
