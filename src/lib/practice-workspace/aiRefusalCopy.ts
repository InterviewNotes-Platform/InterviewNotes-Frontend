import type { PracticeResult } from "./client";

function resetWhen(iso: string | undefined): string | null {
   if (!iso) return null;
   const time = Date.parse(iso);
   if (!Number.isFinite(time)) return null;
   return new Date(time).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** P9-R-ENT-07: capacity, weekly allowance and attempt ceiling are different learner states; self-guided work continues. */
export function quotaMessage(result: PracticeResult<unknown>): string {
   if (result.status !== "failed") return "You have reached this AI practice allowance. Your written work and self-guided tools remain available.";
   const when = resetWhen(result.resetsAt);
   if (result.window === "week") return `Your weekly AI practice allowance is used.${when ? ` It resets on ${when}.` : ""} Self-guided practice continues.`;
   if (result.window === "day") return `Your daily AI practice allowance is used.${when ? ` It resets on ${when}.` : ""} Self-guided practice continues.`;
   if (result.window === "month") return `Your monthly AI practice allowance is used.${when ? ` It resets on ${when}.` : ""} Self-guided practice continues.`;
   if (result.window === "attempt") return "This attempt's AI practice allowance is used. Your written work and self-guided tools remain available.";
   return "You have reached this AI practice allowance. Your written work and self-guided tools remain available.";
}

export const AI_BUSY_MESSAGE = "AI capacity is limited right now and may return. Self-guided practice continues.";
