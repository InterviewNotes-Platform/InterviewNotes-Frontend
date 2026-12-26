import { safeCheckoutUrl, safePortalUrl } from "./checkout-url";
import type { BillingExport, BillingPurchaseHistory, BillingResult, BillingStatus, CheckoutIntent, CheckoutRefusal, PlanKey } from "./types";

export const BILLING_TIMEOUT_MS = 60_000;

export interface BillingClientConfig {
   /** The API origin as the browser reaches it. */
   baseUrl: string;
   /** The signed-in user's Supabase access token, or null. Called per request, never stored. */
   getAccessToken: () => Promise<string | null>;
   fetch?: typeof fetch;
   timeoutMs?: number;
}

const SOURCES = ["none", "manual", "stripe"];
const PLAN_VALUES = ["manual", "annual", "three_year", "lifetime"];
const STATES = ["none", "pending", "failed", "active", "canceling", "past_due", "expired", "refunded", "manual"];
const REFUSALS = ["billing_disabled", "already_entitled", "subscription_active", "subscription_not_resumable", "transition_not_available", "validation_error", "billing_unavailable", "manual_grant_exists", "payment_pending", "payment_disputed", "billing_rate_limited", "lifetime_purchase_closed"];
const SESSION_ID = /^cs_(test|live)_[A-Za-z0-9]+$/;
const PAID_PLANS = ["annual", "three_year", "lifetime"];
const PURCHASE_STATUSES = ["creating", "open", "expired", "processing", "failed", "fulfilled"];
const REFUND_STATES = ["none", "partial", "full"];
const DISPUTE_STATES = ["none", "open", "won", "lost"];
const STATUS_DISPUTES = ["open", "lost"];

function isRecord(value: unknown): value is Record<string, unknown> {
   return typeof value === "object" && value !== null && !Array.isArray(value);
}

const nullableText = (value: unknown) => value === null || typeof value === "string";

/** Strict on purpose: an unknown state or a missing field is a malformed answer, never a guess at success. */
export function isBillingStatus(body: unknown): body is BillingStatus {
   return (
      isRecord(body) &&
      typeof body.premium === "boolean" &&
      SOURCES.includes(body.source as string) &&
      (body.plan === null || PLAN_VALUES.includes(body.plan as string)) &&
      STATES.includes(body.state as string) &&
      nullableText(body.active_until) &&
      nullableText(body.grace_until) &&
      typeof body.renews === "boolean" &&
      (body.dispute === null || STATUS_DISPUTES.includes(body.dispute as string)) &&
      typeof body.cancellation_pending === "boolean" &&
      typeof body.purchase_enabled === "boolean" &&
      // Additive on the server (payment-spec §9.1): absent is tolerated and normalized to `false` by the reader;
      // present but not a boolean is a malformed answer, exactly like any other wrong-typed field.
      (!("lifetime_purchase_enabled" in body) || typeof body.lifetime_purchase_enabled === "boolean")
   );
}

export function isSessionId(value: string | null | undefined): value is string {
   return typeof value === "string" && value.length <= 255 && SESSION_ID.test(value);
}

function isPurchaseHistory(value: unknown): value is BillingPurchaseHistory {
   return (
      isRecord(value) &&
      PAID_PLANS.includes(value.plan as string) &&
      PURCHASE_STATUSES.includes(value.status as string) &&
      typeof value.livemode === "boolean" &&
      nullableText(value.created_at) &&
      nullableText(value.updated_at) &&
      nullableText(value.paid_at) &&
      nullableText(value.access_until) &&
      nullableText(value.grace_until) &&
      nullableText(value.subscription_status) &&
      typeof value.cancel_at_period_end === "boolean" &&
      REFUND_STATES.includes(value.refund_state as string) &&
      DISPUTE_STATES.includes(value.dispute_state as string)
   );
}

export function isBillingExport(body: unknown): body is BillingExport {
   if (!isRecord(body) || body.format_version !== 1 || typeof body.exported_at !== "string" || !Array.isArray(body.purchases)) return false;
   const access = body.access;
   return (
      isRecord(access) &&
      SOURCES.includes(access.source as string) &&
      (access.plan === null || PLAN_VALUES.includes(access.plan as string)) &&
      typeof access.premium === "boolean" &&
      nullableText(access.active_until) &&
      nullableText(access.grace_until) &&
      body.purchases.every(isPurchaseHistory)
   );
}

/** A typed client for `/me/billing`. It sends the bearer token only, never an amount, price or URL, and stores nothing. */
export function createBillingClient(config: BillingClientConfig) {
   const base = config.baseUrl.replace(/\/$/, "");
   const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
   const timeoutMs = config.timeoutMs ?? BILLING_TIMEOUT_MS;

   /** Only idempotent reads pass `retryRead`; a timed-out mutation may already have reached the provider. */
   async function call<T>(method: "GET" | "POST", path: string, body: unknown, read: (json: unknown) => T | null, retryRead = false): Promise<BillingResult<T>> {
      const attempt = async (): Promise<BillingResult<T>> => {
         const token = await config.getAccessToken().catch(() => null);
         if (!token) return { status: "unauthenticated" };
         const controller = new AbortController();
         let timedOut = false;
         const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
         }, timeoutMs);
         try {
            const response = await doFetch(`${base}/me/billing${path}`, {
               method,
               headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
               body: body === undefined ? undefined : JSON.stringify(body),
               cache: "no-store",
               credentials: "omit",
               signal: controller.signal,
            });
            return await interpret(response, read);
         } catch {
            return { status: "unavailable", cause: timedOut ? "timeout" : "transport" };
         } finally {
            clearTimeout(timer);
         }
      };
      const first = await attempt();
      if (!retryRead || first.status !== "unavailable" || (first.cause !== "timeout" && first.cause !== "transport")) return first;
      return attempt();
   }

   async function interpret<T>(response: Response, read: (json: unknown) => T | null): Promise<BillingResult<T>> {
      if (response.status === 401) return { status: "unauthenticated" };
      if (response.status === 404) return { status: "notFound" };
      let json: unknown = null;
      try {
         json = await response.json();
      } catch {
         json = null;
      }
      if ([403, 409, 422, 429, 503].includes(response.status)) {
         const code = isRecord(json) && REFUSALS.includes(json.code as string) ? (json.code as CheckoutRefusal) : "unknown";
         if (response.status === 503) return { status: "unavailable", cause: "upstream" };
         const retry = isRecord(json) ? json.retry_after_seconds : null;
         const required: CheckoutIntent | undefined = isRecord(json) && (json.required === "purchase" || json.required === "upgrade" || json.required === "renewal") ? json.required : undefined;
         const current = isRecord(json) && PLAN_VALUES.includes(json.current as string) ? (json.current as "manual" | PlanKey) : undefined;
         const refusal = { status: "refused" as const, code, ...(required ? { required } : {}), ...(current ? { current } : {}) };
         return typeof retry === "number" && Number.isInteger(retry) && retry >= 1
            ? { ...refusal, retryAfterSeconds: retry }
            : refusal;
      }
      if (!response.ok) return { status: "unavailable", cause: "upstream" };
      const data = read(json);
      return data === null ? { status: "unavailable", cause: "malformed" } : { status: "ok", data };
   }

   const status = (json: unknown): BillingStatus | null => (isBillingStatus(json) ? { ...json, lifetime_purchase_enabled: json.lifetime_purchase_enabled ?? false } : null);

   return {
      /** Asks the backend to create the hosted session for a plan key. Resolves only a URL that passed `safeCheckoutUrl`. */
      startCheckout: (plan: PlanKey, intent: CheckoutIntent = "purchase"): Promise<BillingResult<{ checkoutUrl: string }>> =>
         call("POST", "/checkout", intent === "purchase" ? { plan } : { plan, intent }, (json) => {
            const url = isRecord(json) ? safeCheckoutUrl(json.checkout_url) : null;
            return url ? { checkoutUrl: url } : null;
         }),
      /** Asks the backend to create a hosted Customer Portal session for this account. */
      startPortal: (): Promise<BillingResult<{ portalUrl: string }>> =>
         call("POST", "/portal", undefined, (json) => {
            const url = isRecord(json) ? safePortalUrl(json.portal_url) : null;
            return url ? { portalUrl: url } : null;
         }),
      /** Asks the backend to verify the returned session with Stripe. The id selects what the backend checks; it proves nothing. */
      confirm: (sessionId: string): Promise<BillingResult<BillingStatus>> => call("POST", "/checkout/confirm", { session_id: sessionId }, status),
      getStatus: (): Promise<BillingResult<BillingStatus>> => call("GET", "/status", undefined, status, true),
      /** Clears a scheduled Annual end-of-period cancellation. No new payment is created. */
      resumeRenewal: (): Promise<BillingResult<BillingStatus>> => call("POST", "/subscription/resume", undefined, status),
      getExport: (): Promise<BillingResult<BillingExport>> => call("GET", "/export", undefined, (json) => (isBillingExport(json) ? json : null), true),
   };
}

export type BillingClient = ReturnType<typeof createBillingClient>;
