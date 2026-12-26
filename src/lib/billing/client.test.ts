import { describe, expect, it, vi } from "vitest";
import { BILLING_TIMEOUT_MS, createBillingClient, isBillingExport, isBillingStatus, isSessionId } from "./client";
import type { BillingExport, BillingStatus } from "./types";

const STATUS: BillingStatus = { premium: false, source: "none", plan: null, state: "none", active_until: null, grace_until: null, renews: false, dispute: null, cancellation_pending: false, purchase_enabled: true,
      lifetime_purchase_enabled: false };
const EXPORT: BillingExport = {
   format_version: 1,
   exported_at: "2026-12-07T00:00:00Z",
   access: { source: "stripe", plan: "annual", premium: true, active_until: "2027-12-01T00:00:00Z", grace_until: null },
   purchases: [{ plan: "annual", status: "fulfilled", livemode: false, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", paid_at: "2026-12-01T00:00:00Z", access_until: "2027-12-01T00:00:00Z", grace_until: null, subscription_status: "active", cancel_at_period_end: false, refund_state: "none", dispute_state: "none" }],
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function setup(reply: () => Response | Promise<Response>, token: string | null = "tok") {
   const fetchMock = vi.fn<typeof fetch>(async () => reply());
   const client = createBillingClient({ baseUrl: "https://api.example.com/", getAccessToken: async () => token, fetch: fetchMock, timeoutMs: 50 });
   return { client, fetchMock };
}

describe("billing client", () => {
   it("posts exactly the plan key with the bearer token and nothing else", async () => {
      const { client, fetchMock } = setup(() => json(200, { checkout_url: "https://checkout.stripe.com/c/pay/cs_test_1" }));
      expect(await client.startCheckout("three_year")).toEqual({ status: "ok", data: { checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_1" } });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.example.com/me/billing/checkout");
      expect(init).toMatchObject({ method: "POST", cache: "no-store", credentials: "omit", body: '{"plan":"three_year"}' });
      expect(init?.headers).toEqual({ Authorization: "Bearer tok", Accept: "application/json", "Content-Type": "application/json" });
   });

   it("a missing lifetime_purchase_enabled reads as closed, a served one survives, a wrong-typed one is malformed", async () => {
      // Older backend: the field is absent, and the answer still parses — normalized to false, never malformed.
      const absent = { ...STATUS } as Record<string, unknown>;
      delete absent.lifetime_purchase_enabled;
      const first = setup(() => json(200, absent));
      expect(await first.client.getStatus()).toEqual({ status: "ok", data: { ...STATUS, lifetime_purchase_enabled: false } });
      // Newer backend: the served true survives.
      const second = setup(() => json(200, { ...STATUS, lifetime_purchase_enabled: true }));
      expect(await second.client.getStatus()).toEqual({ status: "ok", data: { ...STATUS, lifetime_purchase_enabled: true } });
      // Present but wrong-typed is a malformed answer, exactly like any other wrong-typed field.
      const third = setup(() => json(200, { ...STATUS, lifetime_purchase_enabled: "yes" }));
      expect(await third.client.getStatus()).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it("makes no request without a session", async () => {
      const { client, fetchMock } = setup(() => json(200, STATUS), null);
      expect(await client.startCheckout("annual")).toEqual({ status: "unauthenticated" });
      expect(await client.getStatus()).toEqual({ status: "unauthenticated" });
      expect(fetchMock).not.toHaveBeenCalled();
   });

   it("never resolves an unsafe or missing checkout URL", async () => {
      for (const body of [{ checkout_url: "https://evil.example/pay" }, { checkout_url: "javascript:1" }, { url: "https://checkout.stripe.com/" }, "x", null]) {
         const { client } = setup(() => json(200, body));
         expect(await client.startCheckout("annual")).toEqual({ status: "unavailable", cause: "malformed" });
      }
   });

   it("refuses a loopback checkout URL even when the API itself is on loopback", async () => {
      const client = createBillingClient({ baseUrl: "http://127.0.0.1:4100", getAccessToken: async () => "tok", fetch: async () => json(200, { checkout_url: "http://127.0.0.1:4100/__test-checkout" }) });
      expect(await client.startCheckout("annual")).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it("maps the documented refusals and keeps unknown ones generic", async () => {
      const cases: [number, unknown, unknown][] = [
         [401, { code: "unauthenticated" }, { status: "unauthenticated" }],
         [403, { code: "billing_disabled" }, { status: "refused", code: "billing_disabled" }],
         [409, { code: "already_entitled", current: "lifetime" }, { status: "refused", code: "already_entitled", current: "lifetime" }],
         [409, { code: "already_entitled", current: "annual" }, { status: "refused", code: "already_entitled", current: "annual" }],
         [409, { code: "already_entitled", current: "garbage" }, { status: "refused", code: "already_entitled" }],
         [409, { code: "subscription_active" }, { status: "refused", code: "subscription_active" }],
         [409, { code: "manual_grant_exists" }, { status: "refused", code: "manual_grant_exists" }],
         [409, { code: "payment_pending" }, { status: "refused", code: "payment_pending" }],
         [409, { code: "payment_disputed" }, { status: "refused", code: "payment_disputed" }],
         [409, { code: "transition_not_available", required: "upgrade" }, { status: "refused", code: "transition_not_available", required: "upgrade" }],
         [409, { code: "subscription_not_resumable" }, { status: "refused", code: "subscription_not_resumable" }],
         [422, { code: "validation_error" }, { status: "refused", code: "validation_error" }],
         [429, { code: "billing_rate_limited", retry_after_seconds: 7 }, { status: "refused", code: "billing_rate_limited", retryAfterSeconds: 7 }],
         [429, { code: "billing_rate_limited", retry_after_seconds: 0 }, { status: "refused", code: "billing_rate_limited" }],
         [409, { code: "something_new" }, { status: "refused", code: "unknown" }],
         [503, { code: "billing_unavailable" }, { status: "unavailable", cause: "upstream" }],
         [500, {}, { status: "unavailable", cause: "upstream" }],
      ];
      for (const [status, body, expected] of cases) expect(await setup(() => json(status, body)).client.startCheckout("annual")).toEqual(expected);
   });

   it("uses a timeout that covers a cold start", () => {
      expect(BILLING_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);
   });

   it("never retries mutations after transport failure or timeout", async () => {
      const mutations: [string, (client: ReturnType<typeof createBillingClient>) => Promise<unknown>][] = [
         ["startCheckout", (client) => client.startCheckout("annual")],
         ["startPortal", (client) => client.startPortal()],
         ["confirm", (client) => client.confirm("cs_test_abc")],
         ["resumeRenewal", (client) => client.resumeRenewal()],
      ];
      for (const [name, mutate] of mutations) {
         const failing = setup(() => Promise.reject(new TypeError("network")));
         expect(await mutate(failing.client), name).toEqual({ status: "unavailable", cause: "transport" });
         expect(failing.fetchMock, name).toHaveBeenCalledTimes(1);
      }

      const hangingFetch = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))));
      const slow = createBillingClient({
         baseUrl: "https://api.example.com",
         getAccessToken: async () => "tok",
         fetch: hangingFetch,
         timeoutMs: 20,
      });
      expect(await slow.confirm("cs_test_abc")).toEqual({ status: "unavailable", cause: "timeout" });
      expect(hangingFetch).toHaveBeenCalledTimes(1);
   });

   it("retries a status or export read once after transport failure, never more", async () => {
      const failingThenOk = setup(() => Promise.reject(new TypeError("network")));
      failingThenOk.fetchMock.mockRejectedValueOnce(new TypeError("network")).mockResolvedValueOnce(json(200, STATUS));
      expect(await failingThenOk.client.getStatus()).toEqual({ status: "ok", data: STATUS });
      expect(failingThenOk.fetchMock).toHaveBeenCalledTimes(2);

      const failingTwice = setup(() => Promise.reject(new TypeError("network")));
      expect(await failingTwice.client.getExport()).toEqual({ status: "unavailable", cause: "transport" });
      expect(failingTwice.fetchMock).toHaveBeenCalledTimes(2);
   });

   it("retries a status read once after a timeout", async () => {
      const hangingThenOk = vi.fn<typeof fetch>();
      hangingThenOk
         .mockImplementationOnce((_input, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))))
         .mockResolvedValueOnce(json(200, STATUS));
      const slow = createBillingClient({
         baseUrl: "https://api.example.com",
         getAccessToken: async () => "tok",
         fetch: hangingThenOk,
         timeoutMs: 20,
      });
      expect(await slow.getStatus()).toEqual({ status: "ok", data: STATUS });
      expect(hangingThenOk).toHaveBeenCalledTimes(2);
   });

   it("returns a genuine read timeout after exactly one retry", async () => {
      const hanging = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))));
      const slow = createBillingClient({
         baseUrl: "https://api.example.com",
         getAccessToken: async () => "tok",
         fetch: hanging,
         timeoutMs: 20,
      });
      expect(await slow.getStatus()).toEqual({ status: "unavailable", cause: "timeout" });
      expect(hanging).toHaveBeenCalledTimes(2);
   });

   it("confirm sends only the session id; status is a GET without a body", async () => {
      const confirm = setup(() => json(200, STATUS));
      expect(await confirm.client.confirm("cs_test_abc")).toEqual({ status: "ok", data: STATUS });
      expect(confirm.fetchMock.mock.calls[0][0]).toBe("https://api.example.com/me/billing/checkout/confirm");
      expect(confirm.fetchMock.mock.calls[0][1]?.body).toBe('{"session_id":"cs_test_abc"}');
      const status = setup(() => json(200, STATUS));
      await status.client.getStatus();
      expect(status.fetchMock.mock.calls[0][1]).toMatchObject({ method: "GET", body: undefined });
      expect(await setup(() => json(404, { code: "not_found" })).client.confirm("cs_test_x")).toEqual({ status: "notFound" });
   });

   it("treats an unknown or incomplete status as malformed, never as a state", async () => {
      for (const body of [{ ...STATUS, state: "paid" }, { ...STATUS, premium: "true" }, { ...STATUS, source: "card" }, { ...STATUS, plan: "monthly" }, { ...STATUS, dispute: "won" }, { ...STATUS, cancellation_pending: "true" }, { premium: true }, [], null]) {
         expect(await setup(() => json(200, body)).client.getStatus()).toEqual({ status: "unavailable", cause: "malformed" });
      }
   });

   it("posts no body for a portal session and accepts only Stripe hosted portal URLs", async () => {
      const portal = setup(() => json(200, { portal_url: "https://billing.stripe.com/session/bps_1" }));
      expect(await portal.client.startPortal()).toEqual({ status: "ok", data: { portalUrl: "https://billing.stripe.com/session/bps_1" } });
      expect(portal.fetchMock.mock.calls[0][0]).toBe("https://api.example.com/me/billing/portal");
      expect(portal.fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", body: undefined });
      for (const body of [{ portal_url: "https://evil.example/session" }, { portal_url: "https://checkout.stripe.com/session" }, { portal_url: 1 }]) {
         expect(await setup(() => json(200, body)).client.startPortal()).toEqual({ status: "unavailable", cause: "malformed" });
      }
   });

   it("passes an explicit transition intent to checkout", async () => {
      const { client, fetchMock } = setup(() => json(200, { checkout_url: "https://checkout.stripe.com/c/pay/cs_test_2" }));
      expect(await client.startCheckout("lifetime", "upgrade")).toEqual({ status: "ok", data: { checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_2" } });
      expect(fetchMock.mock.calls[0][1]?.body).toBe('{"plan":"lifetime","intent":"upgrade"}');
   });

   it("posts no body to resume Annual renewal and parses the updated status", async () => {
      const resumed = setup(() => json(200, { ...STATUS, premium: true, source: "stripe", plan: "annual", state: "active", renews: true }));
      expect(await resumed.client.resumeRenewal()).toEqual({ status: "ok", data: { ...STATUS, premium: true, source: "stripe", plan: "annual", state: "active", renews: true } });
      expect(resumed.fetchMock.mock.calls[0][0]).toBe("https://api.example.com/me/billing/subscription/resume");
      expect(resumed.fetchMock.mock.calls[0][1]).toMatchObject({ method: "POST", body: undefined });
   });

   it("gets the minimal billing export and treats an incomplete export as malformed", async () => {
      const exported = setup(() => json(200, EXPORT));
      expect(await exported.client.getExport()).toEqual({ status: "ok", data: EXPORT });
      expect(exported.fetchMock.mock.calls[0][0]).toBe("https://api.example.com/me/billing/export");
      expect(exported.fetchMock.mock.calls[0][1]).toMatchObject({ method: "GET", body: undefined });
      expect(isBillingExport(EXPORT)).toBe(true);
      for (const body of [{ ...EXPORT, format_version: 2 }, { ...EXPORT, purchases: [{ plan: "manual" }] }, { ...EXPORT, access: null }, null]) {
         expect(isBillingExport(body)).toBe(false);
         expect(await setup(() => json(200, body)).client.getExport()).toEqual({ status: "unavailable", cause: "malformed" });
      }
   });
});

describe("guards", () => {
   it("accepts every documented state and plan", () => {
      for (const state of ["none", "pending", "failed", "active", "canceling", "past_due", "expired", "refunded", "manual"]) expect(isBillingStatus({ ...STATUS, state })).toBe(true);
      for (const plan of [null, "manual", "annual", "three_year", "lifetime"]) expect(isBillingStatus({ ...STATUS, plan })).toBe(true);
      for (const dispute of [null, "open", "lost"]) expect(isBillingStatus({ ...STATUS, dispute })).toBe(true);
      expect(isBillingStatus({ ...STATUS, cancellation_pending: true })).toBe(true);
   });

   it("matches the session id pattern the backend uses", () => {
      expect(isSessionId("cs_test_a1B2")).toBe(true);
      expect(isSessionId("cs_live_a1B2")).toBe(true);
      for (const value of ["cs_dev_a", "cs_test_", "cs_test_a b", "../cs_test_a", `cs_test_${"a".repeat(260)}`, "", null, undefined]) expect(isSessionId(value)).toBe(false);
   });
});
