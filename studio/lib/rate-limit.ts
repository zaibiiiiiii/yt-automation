/**
 * Best-effort in-memory limiter for login attempts. On serverless hosts each
 * instance keeps its own counters, so this slows brute force but is not a
 * substitute for a shared store (Redis/Upstash) once you sell this as a service.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const attempts = new Map<string, { count: number; resetAt: number }>();

export function clientKey(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip") || "unknown";
}

export function checkLoginAllowed(key: string, now = Date.now()): { allowed: boolean; retryAfterSec: number } {
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) return { allowed: true, retryAfterSec: 0 };
  if (entry.count >= MAX_ATTEMPTS) return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(key: string, now = Date.now()): void {
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= now) attempts.set(key, { count: 1, resetAt: now + WINDOW_MS });
  else entry.count += 1;
  if (attempts.size > 5000) for (const [k, v] of attempts) if (v.resetAt <= now) attempts.delete(k);
}

export function clearLoginFailures(key: string): void {
  attempts.delete(key);
}
