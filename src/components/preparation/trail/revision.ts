import { dateInTimezone, todayInTimezone } from "@/lib/preparation/dates";
import type { RevisionScheduleEntry } from "@/lib/preparation/types";

export const REVISION_GAPS = [1, 3, 7, 14, 30] as const;

function utcDay(date: string): number {
   return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

function localParts(iso: string, timezone: string | null | undefined): { date: string; weekday: string; dayMonth: string } {
   const zone = timezone || "UTC";
   const date = new Date(iso);
   try {
      return {
         date: dateInTimezone(iso, zone),
         weekday: new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: zone }).format(date),
         dayMonth: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: zone }).format(date),
      };
   } catch {
      return {
         date: dateInTimezone(iso, null),
         weekday: new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(date),
         dayMonth: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(date),
      };
   }
}

/** The approved neutral revisit label: Today, Tomorrow, then the local date. Never “overdue”. */
export function revisitWhen(iso: string, timezone: string | null | undefined, now: Date = new Date()): string {
   const parts = localParts(iso, timezone);
   const difference = utcDay(parts.date) - utcDay(todayInTimezone(timezone, now));
   if (difference <= 0) return "Today";
   if (difference === 1) return "Tomorrow";
   if (difference < 7) return `${parts.weekday} ${parts.dayMonth}`;
   return parts.dayMonth;
}

/** The deterministic step represented by one schedule row's current interval. */
export function revisionStep(entry: RevisionScheduleEntry): number {
   const index = REVISION_GAPS.indexOf(entry.interval_days as (typeof REVISION_GAPS)[number]);
   return index === -1 ? 0 : index;
}

/** The fixed next gap for a successful answer at confidence 1–5. */
export function nextRevisionGap(entry: RevisionScheduleEntry, confidence: number): number {
   const step = revisionStep(entry);
   if (confidence <= 2) return REVISION_GAPS[0];
   if (confidence === 3) return REVISION_GAPS[step];
   return REVISION_GAPS[Math.min(step + 1, REVISION_GAPS.length - 1)];
}

/** A date-only preview of the server's exact response; the server remains authoritative after the write. */
export function previewGapDate(gapDays: number, timezone: string | null | undefined, now: Date = new Date()): string {
   return revisitWhen(new Date(now.getTime() + gapDays * 86_400_000).toISOString(), timezone, now);
}
