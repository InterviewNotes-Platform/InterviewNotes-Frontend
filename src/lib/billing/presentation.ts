import type { BillingStatus, PlanKey } from "@/lib/billing/types";
import { lifetimePurchaseOpen } from "@/lib/legal/legalDocuments";
import { PLANS } from "@/lib/pricing";

export type PremiumConceptId = "product-value" | "comparison" | "personalized" | "interview-prep";

export interface PremiumConceptMeta {
   id: PremiumConceptId;
   label: string;
   shortLabel: string;
   eyebrow: string;
   heading: string;
   lead: string;
}

export const PREMIUM_CONCEPTS: readonly PremiumConceptMeta[] = [
   {
      id: "product-value",
      label: "1. Product-value-led",
      shortLabel: "Product value",
      eyebrow: "Concept 1 · Product-value-led",
      heading: "Focused engineering study, with clear Free and Premium boundaries",
      lead: "Public InterviewNotes tracks, lessons, knowledge entries, and problems stay free. Premium opens the Lessons and Problem sections marked Premium, priced in plain US dollars with no hidden terms.",
   },
   {
      id: "comparison",
      label: "2. Feature-comparison-led",
      shortLabel: "Feature comparison",
      eyebrow: "Concept 2 · Feature-comparison-led",
      heading: "Compare Free, Annual, 3-year, and Lifetime side by side",
      lead: "Every plan unlocks the same Premium scope. Choose by how long you want access and whether you prefer automatic annual renewal or a one-time payment.",
   },
   {
      id: "personalized",
      label: "3. Personalized by learner needs",
      shortLabel: "Personalized",
      eyebrow: "Concept 3 · Personalized upgrade",
      heading: "Match a plan to your interview timeline and study focus",
      lead: "Answer two quick questions to highlight the approved plan duration that fits your schedule. All three plans unlock the exact same Premium content.",
   },
   {
      id: "interview-prep",
      label: "4. Technical & Behavioral prep",
      shortLabel: "Technical + Behavioral",
      eyebrow: "Concept 4 · Technical & Behavioral preparation",
      heading: "Structured preparation across technical design and behavioral stories",
      lead: "See what catalog content is free today, what Premium unlocks now, and how account entitlements govern future capabilities.",
   },
] as const;

export function isPremiumConceptId(value: string | null | undefined): value is PremiumConceptId {
   return value === "product-value" || value === "comparison" || value === "personalized" || value === "interview-prep";
}

export interface PlanDetail {
   key: PlanKey;
   name: string;
   amount: string;
   unit: string;
   duration: string;
   renewal: string;
   cancellation: string;
   upgradePath: string;
   bestFor: string;
   terms: readonly [string, string];
}

/** While the Lifetime purchase path is closed, plan and upgrade text must not offer an upgrade to
    Lifetime — 3-year only (owner decision, 2026-12-26). The gate is deployment-static, so the copy is
    chosen once here; wherever Lifetime is still described the finite AI allowance line stays. */
const lifetimeOpen = lifetimePurchaseOpen();
const annualUpgrade = lifetimeOpen
   ? "Eligible for separate full-price upgrades to 3-year or Lifetime from Account Billing."
   : "Eligible for a separate full-price upgrade to 3-year from Account Billing.";
const threeYearUpgrade = lifetimeOpen
   ? "Eligible for a manual 3-year renewal (+36 months) or a full-price upgrade to Lifetime from Account Billing."
   : "Eligible for a manual 3-year renewal (+36 months) from Account Billing.";

export const PLAN_DETAILS: readonly PlanDetail[] = [
   {
      ...PLANS[0],
      duration: "12 months per paid period",
      renewal: "Renews automatically every year unless canceled before period end.",
      cancellation: "Cancel anytime in the billing portal; access continues until the paid period ends, and you can resume before then.",
      upgradePath: annualUpgrade,
      bestFor: "Active interview loops over the next few months to one year.",
   },
   {
      ...PLANS[1],
      duration: "36 months from payment confirmation",
      renewal: "One-time payment. Does not renew automatically.",
      cancellation: "No automatic renewal to cancel.",
      upgradePath: threeYearUpgrade,
      bestFor: "Multi-cycle career progression, role switches, and steady reference.",
   },
   {
      ...PLANS[2],
      duration: "Permanent access (no end date)",
      renewal: "One-time payment. Does not renew.",
      cancellation: "No automatic renewal to cancel.",
      upgradePath: "Top plan — no further paid upgrade needed; duplicate purchases are blocked.",
      bestFor: "Long-term technical reference across multiple career stages.",
   },
] as const;

export type ComparisonCategory = "all" | "content" | "ai" | "billing";

export interface ComparisonRow {
   id: string;
   category: Exclude<ComparisonCategory, "all">;
   label: string;
   detail: string;
   free: string;
   premium: string;
}

export const COMPARISON_ROWS: readonly ComparisonRow[] = [
   {
      id: "free-catalog",
      category: "content",
      label: "Public technical content and Premium labels",
      detail: "Public Lessons, Knowledge entries, and Problems remain free to read. Public catalog labels identify which Lessons and Problem sections require Premium.",
      free: "Included",
      premium: "Included",
   },
   {
      id: "behavioral-memory",
      category: "content",
      label: "Behavioral story memory, export, and deletion (when available)",
      detail: "When Behavioral preparation is available, existing stories, exports, deletion, and manual preparation remain available without Premium.",
      free: "Preserved when available",
      premium: "Preserved when available",
   },
   {
      id: "premium-catalog",
      category: "content",
      label: "All content marked Premium",
      detail: "Opens the Lessons and Problem sections marked Premium across the catalog; labels show exactly what is included.",
      free: "Not included (labels shown)",
      premium: "Included (all plans)",
   },
   {
      id: "ai-allowances",
      category: "ai",
      label: "AI technical and behavioral interview allowances & evaluation",
      detail: "Not part of launch availability until release acceptance. Trial quantities and quota limits are decided later from measured AI cost.",
      free: "Not available until validated",
      premium: "Conditional on release acceptance",
   },
   {
      id: "voice-prep",
      category: "ai",
      label: "Limited voice interview practice",
      detail: "Conditional capability — unavailable until voice readiness and release acceptance are approved.",
      free: "Not included",
      premium: "Conditional when ready",
   },
   {
      id: "duplicate-protection",
      category: "billing",
      label: "Duplicate-purchase protection",
      detail: "Checkout refuses overlapping purchases when Premium is active, pending, manually granted, or a payment dispute is unresolved.",
      free: "N/A",
      premium: "Enforced server-side",
   },
   {
      id: "portal-export",
      category: "billing",
      label: "Hosted billing portal and minimal local history export",
      detail: "Manage renewals, payment methods, and invoices in the hosted portal; export minimal JSON history anytime.",
      free: "Export available",
      premium: "Portal + export",
   },
] as const;

export interface PolicyFaqItem {
   id: string;
   question: string;
   answer: string;
}

export const COMMERCIAL_POLICY_FAQ: readonly PolicyFaqItem[] = [
   {
      id: "what-you-buy",
      question: "What am I buying, and what features do I receive?",
      answer: "Public Tracks, Lessons, Knowledge entries, and Problems not marked Premium are free to read, and catalog labels show exactly which Lessons and Problem sections require Premium. Buying Premium unlocks all Lessons and Problem sections marked Premium. Self-guided practice terms will be shown here when Practice launches; when Behavioral preparation is available, existing stories, export, deletion, and manual access stay available. Planned AI interview allowances, advanced evaluation within limits, and limited voice practice are conditional on release acceptance and measured AI cost — they are not represented as available before release acceptance.",
   },
   {
      id: "access-duration",
      question: "How long does my access last?",
      answer: "Annual ($50 USD/year) provides access through the end of each paid 12-month period. 3-year ($100 USD one-time) provides 36 months of access from confirmation. Lifetime ($150 USD one-time) provides permanent access with no end date.",
   },
   {
      id: "renewal",
      question: "What happens at renewal?",
      answer: "Annual renews automatically each year unless you cancel beforehand in the hosted billing portal. If an Annual renewal payment needs attention, access continues during the grace period while you update your payment method in the portal. 3-year and Lifetime are one-time payments and never auto-renew; 3-year holders can choose a manual 3-year renewal from Account Billing to add 36 months to their end date.",
   },
   {
      id: "upgrades-cancellation",
      question: "How do upgrades and cancellation work?",
      answer: lifetimeOpen
         ? "Upgrades (Annual to 3-year or Lifetime, or 3-year to Lifetime) and 3-year renewals are separate full-price payments initiated from Account Billing — no proration, credit, or automatic plan switch is applied. Canceling an Annual plan stops the next renewal while keeping Premium active until the current paid period ends, and you can resume renewal before that date."
         : "Upgrades (Annual to 3-year) and 3-year renewals are separate full-price payments initiated from Account Billing — no proration, credit, or automatic plan switch is applied. Canceling an Annual plan stops the next renewal while keeping Premium active until the current paid period ends, and you can resume renewal before that date.",
   },
   {
      id: "refunds-support",
      question: "How are billing support and refund inquiries handled?",
      answer: "Commercial refund and tax terms are not promised on this page. Send billing or refund inquiries to support@interviewnotes.io (never send card details by email).",
   },
   {
      id: "duplicate-blocked",
      question: "Why is a duplicate purchase blocked?",
      answer: "To prevent accidental double billing, Pricing checkout refuses new purchase requests when your account already has active Premium, an active Annual subscription, a manual Premium grant, a payment still being confirmed, or an unresolved payment dispute. Existing Premium holders should use Account Billing for eligible upgrades, renewals, or portal management.",
   },
] as const;

export type LearnerTimeline = "near_term" | "multi_season" | "career_long";
export type LearnerFocus = "tracks" | "interview_prep" | "reference";

export interface PlanRecommendation {
   plan: PlanKey;
   headline: string;
   rationale: string;
   durationNote: string;
}

export function recommendPlan(timeline: LearnerTimeline, focus: LearnerFocus): PlanRecommendation {
   if (timeline === "career_long" || focus === "reference") {
      if (lifetimeOpen) {
         return {
            plan: "lifetime",
            headline: "Lifetime ($150 USD, one payment)",
            rationale: "Fits long-term technical and interview reference across multiple career stages without tracking renewal dates.",
            durationNote: "One-time payment. Permanent access. Does not renew.",
         };
      }
      // While the Lifetime purchase path is closed the longest available duration takes its place —
      // never an unavailable plan, and never a fall-through to Annual for a career-long fit.
      return {
         plan: "three_year",
         headline: "3-year ($100 USD, one payment)",
         rationale: "The longest available duration for long-term technical and interview reference, extendable by 36 months in Account Billing.",
         durationNote: "One-time payment for 36 months. Can be extended by 36 months in Account Billing.",
      };
   }
   if (timeline === "multi_season") {
      return {
         plan: "three_year",
         headline: "3-year ($100 USD, one payment)",
         rationale: "Covers multi-year preparation or more than one recruiting cycle with a single fixed payment and no automatic renewal.",
         durationNote: lifetimeOpen
            ? "One-time payment for 36 months. Can be extended by 36 months or upgraded to Lifetime later in Account Billing."
            : "One-time payment for 36 months. Can be extended by 36 months in Account Billing.",
      };
   }
   return {
      plan: "annual",
      headline: "Annual ($50 USD per year)",
      rationale: "Fits an active interview cycle over the next few months to one year, with the lowest upfront payment and portal cancellation anytime.",
      durationNote: "Renews automatically each year unless canceled; access lasts through the end of the paid period.",
   };
}

function formatBillingDate(value: string | null): string | null {
   if (!value) return null;
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return null;
   return new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(date);
}

export function duplicatePurchaseExplanation(status: BillingStatus): string {
   if (status.state === "pending") {
      return "A payment is still being confirmed on this account, so starting another checkout is blocked to avoid double billing.";
   }
   if (status.plan === "manual" && status.premium) {
      return "Your Premium access is managed directly by InterviewNotes, so duplicate checkout is blocked.";
   }
   if (status.plan === "lifetime" && status.premium) {
      return "Your account already has permanent Lifetime Premium, so no further purchase is needed and duplicate checkout is blocked.";
   }
   if (status.plan === "annual" && status.premium) {
      if (!status.renews && status.state === "active") {
         const end = formatBillingDate(status.active_until);
         return `Your paid Annual access${end ? ` runs until ${end}` : " is running"}, and no active subscription renews it. Pricing blocks duplicate purchases; use Account Billing if you want an explicit full-price upgrade to 3-year${lifetimeOpen ? " or Lifetime" : ""}.`;
      }
      return `You already have an active Annual subscription. Pricing blocks duplicate purchases; use Account Billing if you want an explicit full-price upgrade to 3-year${lifetimeOpen ? " or Lifetime" : ""}.`;
   }
   if (status.plan === "three_year" && status.premium) {
      return `You already have active 3-year Premium access. Pricing blocks duplicate purchases; use Account Billing to add a 3-year renewal (+36 months)${lifetimeOpen ? " or upgrade to Lifetime" : ""}.`;
   }
   return "Duplicate purchases are blocked whenever an account already has active or pending Premium access.";
}
