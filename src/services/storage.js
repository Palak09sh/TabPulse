// THE single storage layer for the whole project.
// All persistence goes through chrome.storage.local via this module —
// never localStorage/sessionStorage, and never a second storage file.
// Phase 1 implements get/set/append helpers for session records.
