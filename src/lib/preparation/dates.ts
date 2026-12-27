/**
 * The one date-comparison helper: `YYYY-MM-DD` of today in the answer's own timezone. The server compares
 * in the profile's timezone; a screen that compares in UTC alone is a day wrong for most of the world
 * (integrator review 8104847773). Null or an unparseable timezone falls back to UTC rather than failing.
 */
export function todayInTimezone(timezone: string | null | undefined, now: Date = new Date()): string {
   if (timezone) {
      try {
         const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
         const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
         return `${get("year")}-${get("month")}-${get("day")}`;
      } catch {
         // An unknown IANA name must never fail the screen: the UTC answer is the honest fallback.
      }
   }
   return now.toISOString().slice(0, 10);
}

/**
 * The `YYYY-MM-DD` of an ISO instant in the answer's own timezone — the one calendar for both the
 * comparison and the shown date (integrator review 8106291295): a revision due `2026-12-27T20:00:00Z`
 * is December 28 for a learner in Asia/Kolkata, and the list must say so. Null or unparseable timezone
 * falls back to the UTC date, exactly as `todayInTimezone` does.
 */
export function dateInTimezone(iso: string, timezone: string | null | undefined): string {
   return todayInTimezone(timezone, new Date(iso));
}
