import { PLANS } from "@/lib/pricing";

export type PlanKey = (typeof PLANS)[number]["key"];

/** The explicit transition a checkout request asks the server to validate. */
export type CheckoutIntent = "purchase" | "upgrade" | "renewal";

/** `GET /me/billing/status` (payment-spec §9.1). No Stripe ID, card or amount is ever part of it. */
export interface BillingStatus {
   premium: boolean;
   source: "none" | "manual" | "stripe";
   plan: "manual" | PlanKey | null;
   state: "none" | "pending" | "failed" | "active" | "canceling" | "past_due" | "expired" | "refunded" | "manual";
   active_until: string | null;
   grace_until: string | null;
   renews: boolean;
   dispute: "open" | "lost" | null;
   cancellation_pending: boolean;
   purchase_enabled: boolean;
   /** `true` only when billing is on and the server allows a Lifetime purchase (payment-spec §9.1). Additive: an older
       backend omits it, and the client normalizes the absence to `false` — closed is the safe reading. */
   lifetime_purchase_enabled: boolean;
}

/** The refusal codes the billing actions can return; anything else is "unknown". */
export type CheckoutRefusal = "billing_disabled" | "already_entitled" | "subscription_active" | "subscription_not_resumable" | "transition_not_available" | "validation_error" | "billing_unavailable" | "manual_grant_exists" | "payment_pending" | "payment_disputed" | "billing_rate_limited" | "lifetime_purchase_closed" | "unknown";

/** `GET /me/billing/export`: minimal local billing history. It carries no Stripe object ID, card, amount, email, name or address. */
export interface BillingPurchaseHistory {
   plan: PlanKey;
   status: "creating" | "open" | "expired" | "processing" | "failed" | "fulfilled";
   livemode: boolean;
   created_at: string | null;
   updated_at: string | null;
   paid_at: string | null;
   access_until: string | null;
   grace_until: string | null;
   subscription_status: string | null;
   cancel_at_period_end: boolean;
   refund_state: "none" | "partial" | "full";
   dispute_state: "none" | "open" | "won" | "lost";
}

export interface BillingExport {
   format_version: 1;
   exported_at: string;
   access: {
      source: "none" | "manual" | "stripe";
      plan: "manual" | PlanKey | null;
      premium: boolean;
      active_until: string | null;
      grace_until: string | null;
   };
   purchases: BillingPurchaseHistory[];
}

export type BillingResult<T> =
   | { status: "ok"; data: T }
   | { status: "unauthenticated" }
   | { status: "notFound" }
   | { status: "refused"; code: CheckoutRefusal; retryAfterSeconds?: number; required?: CheckoutIntent; current?: "manual" | PlanKey }
   | { status: "unavailable"; cause: "timeout" | "transport" | "upstream" | "malformed" };
