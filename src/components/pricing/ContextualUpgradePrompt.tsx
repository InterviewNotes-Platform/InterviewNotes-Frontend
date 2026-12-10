import Link from "next/link";
import { PRICING_HREF } from "@/lib/primary-navigation";
import { purchaseEnabled } from "@/lib/purchase-flag";

export type UpgradePromptSurface = "catalog" | "technical-practice" | "behavioral" | "general";
export type UpgradePromptReason = "premium_content" | "ai_not_entitled";

/**
 * Guard for callers across Technical Practice and Behavioral V2: only verified entitlement
 * denials (`premium_content` or `ai_not_entitled`) may render an upgrade prompt.
 * Capacity (`ai_busy`), transport/5xx errors, and uncoded 403 responses must never trigger a paywall.
 */
export function isUpgradePromptReason(code: string | null | undefined): code is UpgradePromptReason {
   return code === "premium_content" || code === "ai_not_entitled";
}

export interface ContextualUpgradePromptProps {
   surface: UpgradePromptSurface;
   reason: UpgradePromptReason;
   /** Optional concise description of the specific action that needed Premium. */
   actionLabel?: string;
   /** Optional preservation reassurance; defaults to reassuring that existing data and free access remain intact. */
   preservationNote?: string;
   /** Override purchase availability for previews/tests; defaults to `purchaseEnabled()`. */
   purchaseAvailable?: boolean;
   /** Show a secondary link to `/account/billing` for readers who already hold Premium or want to verify status. */
   showBillingLink?: boolean;
   className?: string;
}

const SURFACE_EYEBROW: Record<UpgradePromptSurface, string> = {
   catalog: "Premium content",
   "technical-practice": "Technical Practice · Premium",
   behavioral: "Behavioral preparation · Premium",
   general: "Premium",
};

function defaultHeading(surface: UpgradePromptSurface, reason: UpgradePromptReason): string {
   if (reason === "ai_not_entitled") {
      return surface === "behavioral"
         ? "This part of AI help needs Premium"
         : "This AI capability needs Premium";
   }
   return "This content is part of Premium";
}

function defaultBody(surface: UpgradePromptSurface, reason: UpgradePromptReason, actionLabel?: string): string {
   if (reason === "ai_not_entitled") {
      const actionClause = actionLabel ? `, so we could not ${actionLabel}` : "";
      if (surface === "behavioral") {
         return `Your current account plan does not include this AI action${actionClause}. Nothing was saved or changed; your existing stories, exports, deletion controls, and manual preparation remain available.`;
      }
      if (surface === "technical-practice") {
         return `Your current account plan does not include this AI action${actionClause}. Self-guided practice, your workspace, and your existing attempt history remain available.`;
      }
      return `Your current account plan does not include this AI action${actionClause}. Your existing information and free access remain available.`;
   }
   return "Public InterviewNotes tracks, lessons, knowledge entries, and problems remain free. Premium unlocks the Lessons and Problem sections marked Premium across the library.";
}

/**
 * Shared contextual upgrade prompt owned by the billing/pricing lane.
 * - Never embeds plan prices inside feature workspaces; routes through `/pricing` and `/account/billing`.
 * - Always preserves non-destructive reassurance (never implies data loss).
 * - Respects `purchaseEnabled()` so purchase-off environments never show dead purchase CTAs.
 */
export function ContextualUpgradePrompt({
   surface,
   reason,
   actionLabel,
   preservationNote,
   purchaseAvailable,
   showBillingLink = true,
   className,
}: ContextualUpgradePromptProps) {
   const canPurchase = purchaseAvailable ?? purchaseEnabled();
   const heading = defaultHeading(surface, reason);
   const body = defaultBody(surface, reason, actionLabel);

   return (
      <aside
         role="status"
         data-upgrade-prompt={surface}
         data-upgrade-reason={reason}
         className={`rounded-lg border border-border bg-surface p-5 ${className ?? ""}`.trim()}
      >
         <p className="m-0 text-xs font-semibold tracking-[0.12em] text-premium uppercase">{SURFACE_EYEBROW[surface]}</p>
         <h3 className="m-0 mt-2 text-subsection text-foreground">{heading}</h3>
         <p className="mt-2 mb-0 text-body text-pretty text-muted-foreground">{body}</p>
         {preservationNote ? (
            <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">{preservationNote}</p>
         ) : null}
         <div className="mt-4 flex flex-wrap items-center gap-4">
            {canPurchase ? (
               <Link
                  href={PRICING_HREF}
                  prefetch={false}
                  className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-micro hover:opacity-90"
               >
                  Review Premium plans
               </Link>
            ) : (
               <p className="m-0 text-supporting font-medium text-foreground">Paid access is not available yet.</p>
            )}
            {showBillingLink ? (
               <Link
                  href="/account/billing"
                  prefetch={false}
                  className="inline-flex min-h-11 items-center text-supporting font-medium text-foreground underline underline-offset-4"
               >
                  Check account billing
               </Link>
            ) : null}
         </div>
      </aside>
   );
}
