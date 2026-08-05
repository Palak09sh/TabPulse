// Aggregates persisted sessions into per-domain totals.
//
// getTodayTotals() sums the time each session contributed to the current
// LOCAL calendar day. A session counts by OVERLAP, not by its start date: a
// session that began yesterday and ended today contributes only the portion
// that fell today, and a live session (no `end`) is capped at "now". This
// keeps overnight and in-progress sessions from distorting the day's totals.

import { getSessions } from './storage.js'

/** Start of the current local calendar day, as epoch ms. */
function startOfToday() {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
}

/**
 * Today's per-domain totals, sorted descending by time.
 * @returns {Promise<Array<{domain: string, ms: number}>>}
 */
export async function getTodayTotals() {
  const sessions = await getSessions()
  const todayStart = startOfToday()
  const now = Date.now()

  const totals = new Map()
  for (const session of sessions) {
    // Defensive: skip malformed records.
    if (!session.domain || typeof session.start !== 'number') continue

    // Seconds this session contributed to today: the intersection of
    // [start, end] (end defaults to "now" for a live session) with
    // [todayStart, now].
    const overlap =
      Math.min(session.end ?? now, now) - Math.max(session.start, todayStart)
    if (overlap <= 0) continue

    totals.set(session.domain, (totals.get(session.domain) ?? 0) + overlap)
  }

  return [...totals.entries()]
    .map(([domain, ms]) => ({ domain, ms }))
    .sort((a, b) => b.ms - a.ms)
}
