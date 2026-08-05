// Background service worker entry — wires tracking together (Phase 4).
//
// Startup order matters:
//   1. Seed idle's engagement state (it returns a promise so we know the
//      REAL engagement before tracking anything).
//   2. bootstrap() reconciles orphans from any previous worker lifetime, then
//      (only if engaged) starts tracking the currently focused tab.
//   3. Wire the tab/window listeners to sessionManager.
//   4. Register a 1-minute keep-alive alarm — MV3 kills idle workers after
//      ~30s, so a periodic wake keeps session state in memory and the alarm
//      handler doubles as a safety-net flush.

import { initIdleDetection } from '../services/tracking/idle.js'
import { initTabEvents } from '../services/tracking/tabEvents.js'
import { initWindowEvents } from '../services/tracking/windowEvents.js'
import * as sessionManager from '../services/tracking/sessionManager.js'

const KEEPALIVE_ALARM = 'tabpulse-keepalive'

async function main() {
  // 1 + 2: reconcile, then start tracking if the user is actively engaged.
  await initIdleDetection({ onTransition: sessionManager.handleEngagementChanged })
  await sessionManager.bootstrap()

  // 3: wire events.
  initTabEvents({
    onTabActivated: sessionManager.handleTabActivated,
    onTabUrlChanged: sessionManager.handleTabUrlChanged,
    onTabRemoved: sessionManager.handleTabRemoved,
  })
  initWindowEvents({
    onWindowFocusChanged: sessionManager.handleWindowFocusChanged,
    onWindowRemoved: sessionManager.handleWindowRemoved,
  })

  // 4: keep-alive / flush alarm.
  chrome.alarms.create(KEEPALIVE_ALARM, { periodInMinutes: 1 })
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === KEEPALIVE_ALARM) sessionManager.onKeepAlivePulse()
  })
}

main().catch((err) => console.error('TabPulse background init failed:', err))
