// Core session lifecycle: start/stop on domain change, in-memory
// active-session tracking (tabId/windowId, never persisted), and the
// startup reconciliation that recovers orphaned sessions
// (endedReason "worker-restart-recovered"). Phase 3 — read line-by-line.
