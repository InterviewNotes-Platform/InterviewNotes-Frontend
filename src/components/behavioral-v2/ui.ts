import type { ClaimKind, ExperienceKind } from "@/lib/behavioral-v2/types";
import type { BehavioralResult } from "@/lib/behavioral-v2/client";

/** A native select styled like `Input`, so Field can wire its label and description. */
export const SELECT =
   "border-input dark:bg-input/30 h-11 w-full min-w-0 rounded-md border bg-transparent px-3 text-base shadow-xs outline-none md:h-9 md:text-sm " +
   "focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50";

/** A card-like panel in the Prepare palette. */
export const PANEL = "rounded-xl border border-border bg-card p-4 md:p-5";

/** Stable programmatic-focus targets keep a keyboard-visible indicator after destructive actions. */
export const FOCUS_VISIBLE_RING = "outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** Move focus after React renders; async removals can commit after the first frame, so look again at the second.
 * Never steal focus out of an editable element: by the time the deferred focus fires, the user may already
 * be typing in a field, and yanking focus back mid-entry drops or misdirects their input. The deferred focus
 * exists to catch focus stranded on a launcher, button or body when new UI appears, so skipping it in that
 * case never loses the intended move. */
const isEditable = (node: Element | null): boolean =>
   node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement || node instanceof HTMLSelectElement ||
   (node instanceof HTMLElement && node.isContentEditable);

export const focusSoon = (element: HTMLElement | null | (() => HTMLElement | null)) =>
   requestAnimationFrame(() =>
      requestAnimationFrame(() => {
         if (isEditable(document.activeElement)) return;
         (typeof element === "function" ? element() : element)?.focus();
      }),
   );

export const EXPERIENCE_KIND_LABEL: Record<ExperienceKind, string> = {
   role: "Role",
   project: "Project",
   incident: "Incident",
   initiative: "Initiative",
   learning: "Learning",
};

export const CLAIM_KIND_LABEL: Record<ClaimKind, string> = {
   responsibility: "Responsibility",
   action: "Action",
   result: "Result",
   metric: "Metric",
   scope: "Scope",
   lesson: "Lesson",
};

/** `YYYY-MM-DD` as "Jan 30, 2026"; formatted in UTC so server and browser agree. */
export function dateLabel(date: string | null): string {
   if (!date) return "No date set";
   const [y, m, d] = date.split("-").map(Number);
   return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** `YYYY-MM` as "Mar 2024"; formatted in UTC so server and browser agree. */
export function monthLabel(month: string | null): string {
   if (!month) return "Present";
   const [y, m] = month.split("-").map(Number);
   return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

const REASON: Record<string, string> = {
   required: "is required",
   too_long: "is too long",
   too_short: "is too short",
   invalid_format: "has the wrong format",
   invalid_value: "is not allowed",
   invalid: "was not accepted",
   unknown_field: "is not accepted",
   not_confirmed: "must be confirmed facts only",
};

/** What a failed call means for the user. A failed write is never reported as saved. */
export function failureText(result: Exclude<BehavioralResult<unknown>, { status: "ok" }>): string {
   switch (result.status) {
      case "unauthenticated":
         return "Your session has ended. Sign in again to continue; nothing was saved.";
      case "notFound":
         return "That item no longer exists, or this part of the service is not available yet. Nothing was saved.";
      case "invalid": {
         const attestation = result.fields.find((f) => f.field === "attestation");
         if (attestation?.reason === "required") return "Not saved: this AI suggestion is missing its verification. Generate the suggestion again, then save it without editing.";
         if (attestation?.reason === "invalid") return "Not saved: this AI suggestion could not be verified. It may have been edited, or the service may have rotated its verification key. Generate the suggestion again, then save it without editing.";
         return `Not saved: ${result.fields.map((f) => `${f.field} ${REASON[f.reason] ?? "was refused"}`).join("; ")}.`;
      }
      case "entitlement":
         return "This feature needs Premium. Nothing was saved or changed; your existing information remains available. Review plans if you want to upgrade.";
      case "ai_error": {
         const info = result.info ?? {};
         switch (result.code) {
            case "ai_consent_required":
               return "AI help needs your consent first, so nothing was sent. Review and accept the AI use terms, then try again. Nothing was saved.";
            case "ai_disabled":
               return "AI help isn't available for your account right now. Nothing was saved.";
            case "ai_input_too_large":
               return "This is too long for AI help to read. Shorten the text and try again. Nothing was saved.";
            case "ai_quota_exhausted":
               return `You've used ${info.window === "month" ? "this month's" : info.window === "day" ? "today's" : "your"} AI help. Nothing was saved.`;
            case "ai_busy":
               return `AI help is busy right now. Try again ${info.retryAfterSeconds ? `in about ${info.retryAfterSeconds} seconds` : "in a moment"}. Nothing was saved.`;
            case "ai_unavailable":
               return "AI help is unavailable right now. Nothing was saved. You can try again later.";
         }
      }
      case "conflict":
         return "This changed somewhere else. The latest version is loaded; review it and try again.";
      case "unavailable":
         return result.cause === "timeout"
            ? "The server took too long to answer. Reload before retrying: the change may or may not have been saved."
            : "We could not confirm the change was saved. Reload before retrying.";
   }
}
