/**
 * Whole-mock clock helpers (the mock-rounds contract amendment): one continuous clock runs from the
 * first activation across every gap between rounds. Zero only means time is up — nothing is blocked,
 * nothing auto-starts, and the learner is never interrupted.
 */

/** Whole minutes and seconds left, never negative — the clock past zero reads as time up, not negative time. */
export function clockParts(remainingMs: number): { minutes: number; seconds: number; up: boolean } {
   if (remainingMs <= 0) return { minutes: 0, seconds: 0, up: true };
   const totalSeconds = Math.floor(remainingMs / 1000);
   return { minutes: Math.floor(totalSeconds / 60), seconds: totalSeconds % 60, up: false };
}

/** `12:34` while time remains; `0:00` once it is up. */
export function clockText(remainingMs: number): string {
   const parts = clockParts(remainingMs);
   return `${parts.minutes}:${String(parts.seconds).padStart(2, "0")}`;
}

/** Milliseconds left against the live clock — expires_at is the only authority; the read's remaining_ms is a snapshot. */
export function remainingNow(expiresAt: string | null, now: number): number | null {
   if (!expiresAt) return null;
   const end = new Date(expiresAt).getTime();
   if (Number.isNaN(end)) return null;
   return end - now;
}
