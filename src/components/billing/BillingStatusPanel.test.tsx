import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BillingStatusPanel } from "./BillingStatusPanel";

// Most tests exercise the purchase-open paths, so the Lifetime gate reads open here exactly as it will once
// the document is approved; the closed-gate pin flips it off for itself. The gate's end-to-end closed wiring
// is also pinned on the pricing page tests.
const lifetimeGate = vi.hoisted(() => ({ open: true }));
vi.mock("@/lib/legal/legalDocuments", async (importOriginal) => {
   const mod = await importOriginal<typeof import("@/lib/legal/legalDocuments")>();
   return { ...mod, lifetimePurchaseOpen: () => lifetimeGate.open };
});
import type { BillingClient } from "@/lib/billing/client";
import type { BillingExport, BillingResult, BillingStatus } from "@/lib/billing/types";

const base: BillingStatus = {
   premium: false,
   source: "none",
   plan: null,
   state: "none",
   active_until: null,
   grace_until: null,
   renews: false,
   dispute: null,
   cancellation_pending: false,
   purchase_enabled: true,
      lifetime_purchase_enabled: false,
};

function setup(result: BillingResult<BillingStatus>, portalResult: BillingResult<{ portalUrl: string }> = { status: "unavailable", cause: "upstream" }) {
   const getStatus = vi.fn(async () => result);
   const startPortal = vi.fn(async () => portalResult);
   const getExport = vi.fn(async (): Promise<BillingResult<BillingExport>> => ({ status: "unavailable", cause: "upstream" }));
   const startCheckout = vi.fn(async (): Promise<BillingResult<{ checkoutUrl: string }>> => ({ status: "unavailable", cause: "upstream" }));
   const resumeRenewal = vi.fn(async (): Promise<BillingResult<BillingStatus>> => ({ status: "unavailable", cause: "upstream" }));
   const navigate = vi.fn();
   const client = { getStatus, confirm: vi.fn(), startCheckout, startPortal, getExport, resumeRenewal } as unknown as BillingClient;
   render(<BillingStatusPanel apiUrl="https://api.example.com" client={client} navigate={navigate} />);
   return { getStatus, startPortal, getExport, startCheckout, resumeRenewal, navigate };
}

const ok = (changes: Partial<BillingStatus>): BillingResult<BillingStatus> => ({ status: "ok", data: { ...base, ...changes } });
const heading = () => screen.getByRole("heading", { level: 1 });

afterEach(() => {
   vi.useRealTimers();
   vi.unstubAllEnvs();
   lifetimeGate.open = true;
});

describe("BillingStatusPanel", () => {
   it("shows an active annual plan with renewal and cancellation terms", async () => {
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", active_until: "2027-11-10T09:30:00Z", renews: true }));
      await waitFor(() => expect(heading()).toHaveTextContent("Billing"));
      expect(screen.getByText("Premium is active")).toBeInTheDocument();
      expect(screen.getByText(/renews automatically/)).toHaveTextContent("November 10, 2027");
      expect(screen.getByText(/Cancellation stops the next renewal/)).toBeInTheDocument();
      expect(screen.getByText(/never shows or stores card numbers/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Manage billing" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Download billing history" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Continue reading" })).toHaveAttribute("href", "/tracks");
   });

   it("shows a support route rather than portal claims when billing management is stopped", async () => {
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true, purchase_enabled: false,
      lifetime_purchase_enabled: false }));
      await waitFor(() => expect(screen.getByText(/Billing management is temporarily stopped/)).toBeInTheDocument());
      expect(screen.getByRole("link", { name: "Contact billing support" })).toHaveAttribute("href", "mailto:support@interviewnotes.io");
      expect(screen.queryByRole("button", { name: "Manage billing" })).toBeNull();
      expect(document.body.textContent).not.toMatch(/secure billing portal hosts cancellation/i);
      expect(screen.getByText(/current paid access/)).toBeInTheDocument();
   });

   it("unlocks billing actions when the page is restored from the hosted portal", async () => {
      setup(
         ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true }),
         { status: "ok", data: { portalUrl: "https://billing.stripe.com/session/bps_test_fake" } },
      );
      await waitFor(() => expect(screen.getByRole("button", { name: "Manage billing" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Manage billing" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Opening billing…" })).toBeDisabled());
      const restored = new Event("pageshow") as PageTransitionEvent;
      Object.defineProperty(restored, "persisted", { value: true });
      window.dispatchEvent(restored);
      await waitFor(() => expect(screen.getByRole("button", { name: "Manage billing" })).toBeEnabled());
      expect(screen.getByRole("button", { name: "Download billing history" })).toBeEnabled();
   });

   it("reports a portal failure without treating it as a payment state", async () => {
      const { startPortal } = setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Manage billing" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Manage billing" }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Billing management is temporarily unavailable"));
      expect(startPortal).toHaveBeenCalledTimes(1);
      expect(screen.getByText("Premium is active")).toBeInTheDocument();
   });

   it("reports a rate-limited portal request without opening billing management", async () => {
      const { startPortal } = setup(
         ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true }),
         { status: "refused", code: "billing_rate_limited", retryAfterSeconds: 7 },
      );
      await waitFor(() => expect(screen.getByRole("button", { name: "Manage billing" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Manage billing" }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Please wait about 7 seconds before trying again"));
      expect(screen.getByRole("alert")).toHaveTextContent("did not open billing management");
      expect(startPortal).toHaveBeenCalledTimes(1);
   });

   it("reports an export failure without taking a payment action", async () => {
      const { getExport } = setup(ok({ premium: true, source: "stripe", plan: "lifetime", state: "active" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Download billing history" })).toBeInTheDocument());
      fireEvent.click(screen.getByRole("button", { name: "Download billing history" }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Billing history is temporarily unavailable"));
      expect(getExport).toHaveBeenCalledTimes(1);
   });

   it("offers explicit full-price upgrades from active Annual and sends the upgrade intent", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      const { startCheckout, navigate } = setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true, lifetime_purchase_enabled: true }));
      await waitFor(() => expect(screen.getByRole("heading", { name: "Upgrade or renew" })).toBeInTheDocument());
      expect(screen.getByText(/separate full-price payments/)).toBeInTheDocument();
      expect(screen.getByText(/No proration, credit or plan switch/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Renew 3-year/ })).toBeNull();
      startCheckout.mockResolvedValueOnce({ status: "ok", data: { checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_upgrade" } });
      fireEvent.click(screen.getByRole("button", { name: "Upgrade to Lifetime" }));
      await waitFor(() => expect(navigate).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_upgrade"));
      expect(startCheckout).toHaveBeenCalledExactlyOnceWith("lifetime", "upgrade");
   });

   it("keeps the Lifetime upgrade out when the server field closes it, even with the legal gate open", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      // The legal gate is open here (the suite default), so only the server's lifetime_purchase_enabled can be
      // what hides the upgrade: the same double gate as the Pricing button, a missing field closed (Devin Review).
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true, lifetime_purchase_enabled: false }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Upgrade to 3-year" })).toBeInTheDocument());
      expect(screen.queryByRole("button", { name: "Upgrade to Lifetime" })).not.toBeInTheDocument();
   });

   it("keeps the Lifetime upgrade out while its allowance terms are unreadable, leaving the other transitions", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      lifetimeGate.open = false;
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Upgrade to 3-year" })).toBeInTheDocument());
      expect(screen.queryByRole("button", { name: "Upgrade to Lifetime" })).not.toBeInTheDocument();
   });

   it("offers explicit renewal and Lifetime upgrade from active 3-year access", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      const { startCheckout, navigate } = setup(ok({ premium: true, source: "stripe", plan: "three_year", state: "active", active_until: "2029-01-01T00:00:00Z" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Renew 3-year access" })).toBeInTheDocument());
      expect(screen.getByText(/adds 36 months to the end/)).toBeInTheDocument();
      startCheckout.mockResolvedValueOnce({ status: "ok", data: { checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_renewal" } });
      fireEvent.click(screen.getByRole("button", { name: "Renew 3-year access" }));
      await waitFor(() => expect(navigate).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay/cs_test_renewal"));
      expect(startCheckout).toHaveBeenCalledExactlyOnceWith("three_year", "renewal");
   });

   it("hides paid transition controls when this build has purchase controls off", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "false");
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true }));
      await waitFor(() => expect(screen.getByText("Premium is active")).toBeInTheDocument());
      expect(screen.queryByRole("heading", { name: "Upgrade or renew" })).toBeNull();
      expect(screen.queryByRole("button", { name: /Upgrade to|Renew 3-year/ })).toBeNull();
      expect(screen.getByRole("button", { name: "Manage billing" })).toBeInTheDocument();
   });

   it("does not offer a transition from manual or Lifetime access", async () => {
      for (const changes of [
         { premium: true, source: "manual", plan: "manual", state: "manual" },
         { premium: true, source: "stripe", plan: "lifetime", state: "active" },
      ] as Partial<BillingStatus>[]) {
         document.body.innerHTML = "";
         setup(ok(changes));
         await waitFor(() => expect(screen.getByText("Premium is active")).toBeInTheDocument());
         expect(screen.queryByRole("heading", { name: "Upgrade or renew" })).toBeNull();
      }
   });

   it("reports a refused transition without claiming checkout started", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      const { startCheckout, navigate } = setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true, lifetime_purchase_enabled: true }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Upgrade to Lifetime" })).toBeInTheDocument());
      startCheckout.mockResolvedValueOnce({ status: "refused", code: "transition_not_available", required: "purchase" });
      fireEvent.click(screen.getByRole("button", { name: "Upgrade to Lifetime" }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("That billing change is not available"));
      expect(screen.getByRole("alert").textContent).not.toMatch(/checkout started|payment completed/i);
      expect(navigate).not.toHaveBeenCalled();
   });

   it("shows scheduled cancellation without asking for another cancellation", async () => {
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "canceling", active_until: "2027-01-05T00:00:00Z" }));
      await waitFor(() => expect(screen.getByText("Cancellation is scheduled")).toBeInTheDocument());
      expect(screen.getByText(/stays active until January 5, 2027/)).toBeInTheDocument();
      expect(screen.getByText(/already set not to renew/)).toBeInTheDocument();
   });

   it("resumes a scheduled Annual renewal and replaces the status with the server result", async () => {
      const { resumeRenewal } = setup(ok({ premium: true, source: "stripe", plan: "annual", state: "canceling", active_until: "2027-01-05T00:00:00Z" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Resume Annual renewal" })).toBeInTheDocument());
      resumeRenewal.mockResolvedValueOnce(ok({ premium: true, source: "stripe", plan: "annual", state: "active", active_until: "2027-01-05T00:00:00Z", renews: true }));
      fireEvent.click(screen.getByRole("button", { name: "Resume Annual renewal" }));
      await waitFor(() => expect(screen.getByText(/renews automatically/)).toBeInTheDocument());
      expect(resumeRenewal).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("button", { name: "Resume Annual renewal" })).toBeNull();
   });

   it("reports a non-resumable Annual renewal as a billing state problem, not a payment failure", async () => {
      const { resumeRenewal } = setup(ok({ premium: true, source: "stripe", plan: "annual", state: "canceling", active_until: "2027-01-05T00:00:00Z" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Resume Annual renewal" })).toBeInTheDocument());
      resumeRenewal.mockResolvedValueOnce({ status: "refused", code: "subscription_not_resumable" });
      fireEvent.click(screen.getByRole("button", { name: "Resume Annual renewal" }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Annual renewal cannot be resumed"));
      expect(screen.getByRole("alert").textContent).not.toMatch(/card|payment failed/i);
   });

   it("shows failed renewal as needing attention with the grace date and no card request", async () => {
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "past_due", active_until: "2027-01-05T00:00:00Z", grace_until: "2027-01-12T00:00:00Z" }));
      await waitFor(() => expect(screen.getByText("A renewal payment needs attention")).toBeInTheDocument());
      expect(screen.getByText(/until January 12, 2027/)).toBeInTheDocument();
      expect(document.body.textContent).toMatch(/never send card details by email/i);
      expect(screen.getByText(/renewal recovery period/)).toBeInTheDocument();
   });

   it.each<[Partial<BillingStatus>, string, string]>([
      [{ plan: "three_year", state: "active", premium: true, source: "stripe", active_until: "2029-01-01T00:00:00Z" }, "one-time payment and does not renew", "Your paid access ends January 1, 2029."],
      [{ plan: "lifetime", state: "active", premium: true, source: "stripe" }, "one-time payment and does not renew", "Your Premium access does not have an end date."],
      [{ plan: "manual", state: "manual", premium: true, source: "manual" }, "managed by InterviewNotes", "InterviewNotes has provided Premium on this account."],
   ])("explains the non-subscription plan correctly", async (changes, management, body) => {
      setup(ok(changes));
      await waitFor(() => expect(screen.getByText(body)).toBeInTheDocument());
      expect(screen.getByText(new RegExp(management, "i"))).toBeInTheDocument();
   });

   it("does not describe a manual row classified as Free as a Premium grant", async () => {
      setup(ok({ plan: "manual", state: "none", premium: false, source: "manual" }));
      await waitFor(() => expect(screen.getByText("Premium is not active")).toBeInTheDocument());
      expect(document.body.textContent).not.toMatch(/This Premium grant is managed by InterviewNotes/i);
      expect(screen.getByText("No active paid plan")).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/Manual Premium/i);
      expect(screen.getByText("No active subscription is available to manage.")).toBeInTheDocument();
   });

   it("shows pending, failed, expired, refunded and none without implying success", async () => {
      const cases: [BillingStatus["state"], string, boolean][] = [
         ["pending", "A payment is being confirmed", false],
         ["failed", "The payment did not complete", false],
         ["expired", "Premium has ended", false],
         ["refunded", "Premium has ended", false],
         ["none", "Premium is not active", true],
      ];
      for (const [state, text, action] of cases) {
         document.body.innerHTML = "";
         if (action) vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
         setup(ok({ state, source: state === "none" ? "none" : "stripe" }));
         await waitFor(() => expect(screen.getByText(text)).toBeInTheDocument());
         expect(document.body.textContent).not.toMatch(/Premium is active/i);
         if (action) expect(screen.getByRole("link", { name: "See plans" })).toHaveAttribute("href", "/pricing");
         vi.unstubAllEnvs();
      }
   });

   it("gives a refunded account a truthful repurchase and support path", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      setup(ok({ state: "refunded", source: "stripe", plan: "three_year" }));
      await waitFor(() => expect(screen.getByText(/processed refund ended this billing grant/)).toBeInTheDocument());
      expect(document.body.textContent).toMatch(/choose a plan again from Pricing/);
      expect(document.body.textContent).toContain("support@interviewnotes.io");
      expect(screen.getByRole("link", { name: "Contact billing support" })).toHaveAttribute("href", "mailto:support@interviewnotes.io");
      expect(screen.getByRole("link", { name: "See plans" })).toHaveAttribute("href", "/pricing");
   });

   it("does not invite repurchase while purchases are stopped after a refund", async () => {
      setup(ok({ state: "refunded", source: "stripe", plan: "three_year", purchase_enabled: false,
      lifetime_purchase_enabled: false }));
      await waitFor(() => expect(screen.getByText(/processed refund ended this billing grant/)).toBeInTheDocument());
      expect(document.body.textContent).not.toMatch(/choose a plan again/i);
      expect(document.body.textContent).toContain("support@interviewnotes.io");
      expect(screen.getByRole("link", { name: "Contact billing support" })).toHaveAttribute("href", "mailto:support@interviewnotes.io");
      expect(screen.queryByRole("link", { name: "See plans" })).toBeNull();
   });

   it("hides the purchase action when the backend says purchase is off", async () => {
      setup(ok({ purchase_enabled: false,
      lifetime_purchase_enabled: false }));
      await waitFor(() => expect(screen.getByText(/Nothing is for sale/)).toBeInTheDocument());
      expect(screen.queryByRole("link", { name: "See plans" })).toBeNull();
   });

   it("explains an open dispute as paused access and blocks repurchase", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      setup(ok({ state: "expired", source: "stripe", plan: "annual", dispute: "open" }));
      await waitFor(() => expect(screen.getAllByText("Payment under review").length).toBeGreaterThan(0));
      expect(screen.getByText(/affected Premium access is paused/)).toBeInTheDocument();
      expect(screen.getByText(/checkout is unavailable/)).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "See plans" })).toBeNull();
      expect(screen.getByRole("link", { name: "Contact billing support" })).toHaveAttribute("href", "mailto:support@interviewnotes.io");
   });

   it("keeps unaffected current access visible while an earlier dispute remains open and hides transitions", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      setup(ok({ premium: true, state: "active", source: "stripe", plan: "annual", active_until: "2027-11-10T09:30:00Z", renews: true, dispute: "open" }));
      await waitFor(() => expect(screen.getByText("Premium is active")).toBeInTheDocument());
      expect(screen.getByText(/current Premium access is shown above/)).toBeInTheDocument();
      expect(screen.getByText(/checkout is unavailable/)).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Upgrade or renew" })).toBeNull();
      expect(screen.getByRole("link", { name: "Continue reading" })).toHaveAttribute("href", "/tracks");
   });

   it("explains a lost dispute without calling it a refund", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      setup(ok({ state: "expired", source: "stripe", plan: "three_year", dispute: "lost" }));
      await waitFor(() => expect(screen.getByText("Payment dispute closed")).toBeInTheDocument());
      expect(screen.getByText(/dispute closed against this payment/)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/processed refund/i);
      expect(screen.getByRole("link", { name: "See plans" })).toHaveAttribute("href", "/pricing");
   });

   it.each([
      ["pending", "A payment is being confirmed"],
      ["failed", "The payment did not complete"],
   ] as const)("keeps the current %s payment state ahead of a lost older dispute", async (state, title) => {
      setup(ok({ state, source: "stripe", plan: "three_year", dispute: "lost" }));
      await waitFor(() => expect(screen.getByText(title)).toBeInTheDocument());
      expect(screen.queryByText(/The dispute outcome ended this billing grant/)).toBeNull();
      if (state === "pending") expect(document.body.textContent).not.toMatch(/You can choose a plan again from Pricing/);
   });

   it("does not describe unconfirmed cancellation or renewal-stop recovery as stopped billing", async () => {
      setup(ok({ premium: true, state: "active", source: "stripe", plan: "annual", active_until: "2027-11-10T09:30:00Z", renews: true, cancellation_pending: true }));
      await waitFor(() => expect(screen.getAllByText(/cancellation or renewal-stop recovery is still being confirmed/i).length).toBeGreaterThan(0));
      expect(screen.getByText(/may still renew until the payment provider confirms it/)).toBeInTheDocument();
      expect(screen.getByText("Renewal stop unconfirmed")).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/renews automatically|does not renew after that date/);
      expect(screen.getByRole("link", { name: "Contact billing support" })).toHaveAttribute("href", "mailto:support@interviewnotes.io");
   });

   it("does not offer resume while cancellation recovery is pending", async () => {
      setup(ok({ premium: true, state: "canceling", source: "stripe", plan: "annual", active_until: "2027-01-05T00:00:00Z", cancellation_pending: true }));
      await waitFor(() => expect(screen.getByText(/cancellation or renewal-stop recovery is still being confirmed/i)).toBeInTheDocument());
      expect(screen.queryByRole("button", { name: "Resume Annual renewal" })).toBeNull();
   });

   it("reports a payment dispute checkout refusal with a support route", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      const { startCheckout, navigate } = setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", renews: true, lifetime_purchase_enabled: true }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Upgrade to Lifetime" })).toBeInTheDocument());
      startCheckout.mockResolvedValueOnce({ status: "refused", code: "payment_disputed" });
      fireEvent.click(screen.getByRole("button", { name: "Upgrade to Lifetime" }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("A payment dispute is under review"));
      expect(screen.getByRole("alert")).toHaveTextContent("support@interviewnotes.io");
      expect(navigate).not.toHaveBeenCalled();
   });

   it("asks a signed-out reader to sign in", async () => {
      setup({ status: "unauthenticated" });
      await waitFor(() => expect(heading()).toHaveTextContent("Sign in to see billing"));
      expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?redirect=%2Faccount%2Fbilling");
   });

   it("does not treat malformed or upstream failure as a payment state and can retry", async () => {
      const getStatus = vi.fn()
         .mockResolvedValueOnce({ status: "unavailable", cause: "malformed" } as BillingResult<BillingStatus>)
         .mockResolvedValueOnce(ok({ premium: true, source: "stripe", plan: "lifetime", state: "active" }));
      const client = { getStatus, confirm: vi.fn(), startCheckout: vi.fn() } as unknown as BillingClient;
      render(<BillingStatusPanel apiUrl="https://api.example.com" client={client} />);
      await waitFor(() => expect(heading()).toHaveTextContent("temporarily unavailable"));
      expect(document.body.textContent).not.toMatch(/payment did not complete|Premium is active/i);
      fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      await waitFor(() => expect(screen.getByText("Premium is active")).toBeInTheDocument());
      expect(getStatus).toHaveBeenCalledTimes(2);
   });

   it("shows the cold-start waking message after eight seconds and still accepts a slow success", async () => {
      vi.useFakeTimers();
      let finish!: (result: BillingResult<BillingStatus>) => void;
      const getStatus = vi.fn(() => new Promise<BillingResult<BillingStatus>>((resolve) => {
         finish = resolve;
      }));
      const client = { getStatus, confirm: vi.fn(), startCheckout: vi.fn() } as unknown as BillingClient;
      render(<BillingStatusPanel apiUrl="https://api.example.com" client={client} />);

      expect(screen.getByRole("status")).toHaveTextContent("Reading your billing status…");
      act(() => vi.advanceTimersByTime(8_000));
      expect(screen.getByRole("status")).toHaveTextContent("Waking the billing service; the first read can take up to a minute…");
      act(() => vi.advanceTimersByTime(28_000));
      vi.useRealTimers();
      finish(ok({ premium: true, source: "stripe", plan: "lifetime", state: "active" }));
      await waitFor(() => expect(screen.getByText("Premium is active")).toBeInTheDocument());
      expect(screen.queryByText(/temporarily unavailable/)).toBeNull();
      expect(getStatus).toHaveBeenCalledTimes(1);
   });

   it("clears the cold-start timer when it unmounts", () => {
      vi.useFakeTimers();
      const getStatus = vi.fn(() => new Promise<BillingResult<BillingStatus>>(() => undefined));
      const client = { getStatus, confirm: vi.fn(), startCheckout: vi.fn() } as unknown as BillingClient;
      const { unmount } = render(<BillingStatusPanel apiUrl="https://api.example.com" client={client} />);
      expect(vi.getTimerCount()).toBe(1);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
      expect(getStatus).toHaveBeenCalledTimes(1);
   });

   it("without a public API URL it makes no request", () => {
      render(<BillingStatusPanel apiUrl={null} />);
      expect(heading()).toHaveTextContent("Billing status is not available");
   });

   it("loads and displays inline billing history on demand without calling export on mount", async () => {
      const { getExport } = setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", active_until: "2027-11-10T09:30:00Z", renews: true }));
      await waitFor(() => expect(screen.getByRole("button", { name: "View billing history" })).toBeInTheDocument());
      expect(getExport).not.toHaveBeenCalled();
      getExport.mockResolvedValueOnce({
         status: "ok",
         data: {
            format_version: 1,
            exported_at: "2026-12-10T00:00:00Z",
            access: { source: "stripe", plan: "annual", premium: true, active_until: "2027-11-10T09:30:00Z", grace_until: null },
            purchases: [
               {
                  plan: "annual",
                  status: "fulfilled",
                  livemode: false,
                  created_at: "2026-11-10T09:30:00Z",
                  updated_at: "2026-11-10T09:31:00Z",
                  paid_at: "2026-11-10T09:31:00Z",
                  access_until: "2027-11-10T09:30:00Z",
                  grace_until: null,
                  subscription_status: "active",
                  cancel_at_period_end: false,
                  refund_state: "none",
                  dispute_state: "none",
               },
            ],
         },
      });
      fireEvent.click(screen.getByRole("button", { name: "View billing history" }));
      await waitFor(() => expect(screen.getByText("Account billing history")).toBeInTheDocument());
      expect(screen.getByText("Confirmed")).toBeInTheDocument();
      expect(getExport).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("button", { name: "Hide billing history" }));
      expect(screen.queryByText("Account billing history")).toBeNull();
   });

   it("renders a dedicated failed-payment recovery callout for past_due accounts and shows grace_until as access cutoff", async () => {
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "past_due", active_until: "2027-01-05T00:00:00Z", grace_until: "2027-01-12T00:00:00Z" }));
      await waitFor(() => expect(screen.getByRole("heading", { name: "Failed-payment recovery" })).toBeInTheDocument());
      expect(document.querySelector('[data-payment-recovery="past_due"]')).not.toBeNull();
      expect(screen.getByText("Access through").nextElementSibling).toHaveTextContent("January 12, 2027");
   });

   it("points past_due recovery to billing support when portal management is disabled", async () => {
      setup(
         ok({
            premium: true,
            source: "stripe",
            plan: "annual",
            state: "past_due",
            active_until: "2027-01-05T00:00:00Z",
            grace_until: "2027-01-12T00:00:00Z",
            purchase_enabled: false,
      lifetime_purchase_enabled: false,
         }),
      );
      await waitFor(() => expect(screen.getByRole("heading", { name: "Failed-payment recovery" })).toBeInTheDocument());
      const callout = document.querySelector('[data-payment-recovery="past_due"]');
      expect(callout?.textContent).toMatch(/Contact billing support/i);
      expect(callout?.textContent).not.toMatch(/Open Manage billing/i);
   });

   it("does not label unfinished Lifetime checkouts as Permanent, leaks no provider IDs, and clears history cache on Refresh status", async () => {
      const { getExport } = setup(ok({ premium: true, source: "stripe", plan: "lifetime", state: "active", active_until: null, renews: false }));
      await waitFor(() => expect(screen.getByRole("button", { name: "View billing history" })).toBeInTheDocument());

      const payload: BillingExport = {
         format_version: 1,
         exported_at: "2026-12-10T00:00:00Z",
         access: { source: "stripe", plan: "lifetime", premium: true, active_until: null, grace_until: null },
         purchases: [
            {
               plan: "lifetime",
               status: "open",
               livemode: false,
               created_at: "2026-11-09T09:30:00Z",
               updated_at: "2026-11-09T09:30:00Z",
               paid_at: null,
               access_until: null,
               grace_until: null,
               subscription_status: null,
               cancel_at_period_end: false,
               refund_state: "none",
               dispute_state: "none",
            },
            {
               plan: "lifetime",
               status: "fulfilled",
               livemode: false,
               created_at: "2026-11-10T09:30:00Z",
               updated_at: "2026-11-10T09:31:00Z",
               paid_at: "2026-11-10T09:31:00Z",
               access_until: null,
               grace_until: null,
               subscription_status: null,
               cancel_at_period_end: false,
               refund_state: "partial",
               dispute_state: "open",
            },
         ],
      };

      getExport.mockResolvedValue({ status: "ok", data: payload });
      fireEvent.click(screen.getByRole("button", { name: "View billing history" }));
      await waitFor(() => expect(screen.getByText("Account billing history")).toBeInTheDocument());

      const table = document.querySelector("[data-billing-history-table]")!;
      expect(table.textContent).not.toMatch(/\b(cus_|sub_|cs_|in_)/);
      const rows = Array.from(table.querySelectorAll("tbody tr"));
      expect(rows).toHaveLength(2);
      expect(rows[0].textContent).not.toContain("Permanent");
      expect(rows[1].textContent).toContain("Permanent");
      expect(rows[1].textContent).toContain("Refund: partial · Dispute: open");
      expect(table.textContent).toContain("For refund, dispute or renewal questions, email support@interviewnotes.io");
      expect(table.textContent).toContain("never include card details");

      // Refresh status clears cached inline history so reopening re-fetches
      fireEvent.click(screen.getByRole("button", { name: "Refresh status" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "View billing history" })).toBeInTheDocument());
      expect(screen.queryByText("Account billing history")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "View billing history" }));
      await waitFor(() => expect(getExport).toHaveBeenCalledTimes(2));
   });

   it("paid Annual access without a live subscription shows the access end and no renewal claim", async () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      setup(ok({ premium: true, source: "stripe", plan: "annual", state: "active", active_until: "2027-11-10T09:30:00Z", renews: false, lifetime_purchase_enabled: true }));
      await waitFor(() => expect(heading()).toHaveTextContent("Billing"));
      const accessLine = screen.getAllByText(/paid Annual access runs until/)[0];
      expect(accessLine).toHaveTextContent("November 10, 2027");
      expect(accessLine).toHaveTextContent("No active subscription renews it");
      expect(screen.queryByText(/renews automatically/)).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Upgrade to 3-year" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Upgrade to Lifetime" })).toBeInTheDocument();
   });
});
