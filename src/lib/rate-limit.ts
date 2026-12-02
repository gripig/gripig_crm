// In-memory sliding-window rate limiting (single instance, ≤10 users).
// Durable evidence lives in LoginAttempt / IntegrationLog tables.

const WINDOW_MS = 15 * 60 * 1000
const MAX_LOGIN_FAILURES = 5

const loginFailures = new Map<string, number[]>()

function pruneTimestamps(timestamps: number[], now: number): number[] {
  return timestamps.filter((ts) => now - ts < WINDOW_MS)
}

export function loginKey(email: string, ip: string): string {
  return `${email.trim().toLowerCase()}|${ip}`
}

export function isLoginLocked(key: string): boolean {
  const now = Date.now()
  const fails = pruneTimestamps(loginFailures.get(key) ?? [], now)
  return fails.length >= MAX_LOGIN_FAILURES
}

export function recordLoginFailure(key: string): void {
  const now = Date.now()
  const fails = pruneTimestamps(loginFailures.get(key) ?? [], now)
  fails.push(now)
  loginFailures.set(key, fails)
}

export function clearLoginFailures(key: string): void {
  loginFailures.delete(key)
}

// ─── Generic limiter (integration endpoint, stage 7) ───

const genericCounters = new Map<string, number[]>()

export function isRateLimited(key: string, limitPerMinute: number, windowMs = 60_000): boolean {
  const now = Date.now()
  const hits = pruneTimestamps(genericCounters.get(key) ?? [], now)
  if (hits.length >= limitPerMinute) {
    genericCounters.set(key, hits)
    return true
  }
  hits.push(now)
  genericCounters.set(key, hits)
  return false
}
