import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AccountEntitlementBanner } from "./AccountEntitlementBanner";
import type { BillingClient } from "@/lib/billing/client";
import type { BillingStatus } from "@/lib/billing/types";

type StatusResult = Awaited<ReturnType<BillingClient["getStatus"]>>;

function makeClient(result: StatusResult): BillingClient {
   const unavailable = { status: "unavailable", cause: "upstream" } as const;
   return {
      getStatus: vi.fn(async () => result),
      startCheckout: vi.fn(async () => unavailable),
      confirm: vi.fn(async () => unavailable),
      startPortal: vi.fn(async () => unavailable),
      resumeRenewal: vi.fn(async () => unavailable),
      getExport: vi.fn(async () => unavailable),
   };
}

function ok(overrides: Partial<BillingStatus>): StatusResult {
   return {
      status: "ok",
      data: {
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
         ...overrides,
      },
   };
}

describe("AccountEntitlementBanner", () => {
   it("defaults signed-out guest sign-in redirect to /pricing (never /pricing/concepts)", async () => {
      render(<AccountEntitlementBanner apiUrl="http://api.test" client={makeClient({ status: "unauthenticated" })} />);
      const link = await screen.findByRole("link", { name: "Sign in" });
      expect(link).toHaveAttribute("href", "/login?redirect=%2Fpricing");
   });

   it("uses an explicit signInRedirect when provided by /pricing/concepts", async () => {
      render(
         <AccountEntitlementBanner
            apiUrl="http://api.test"
            client={makeClient({ status: "unauthenticated" })}
            signInRedirect="/pricing/concepts"
         />,
      );
      const link = await screen.findByRole("link", { name: "Sign in" });
      expect(link).toHaveAttribute("href", "/login?redirect=%2Fpricing%2Fconcepts");
   });

   it("renders launch-accurate Free copy without claiming default-off practice or behavioral features", async () => {
      render(<AccountEntitlementBanner apiUrl="http://api.test" client={makeClient(ok({}))} />);
      await waitFor(() => expect(screen.getByText("Current plan: Free")).toBeInTheDocument());
      expect(screen.getByText(/all published content not marked Premium/i)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/behavioral story memory|self-guided practice/i);
   });

   it("renders active Annual, canceling, pending, and manual Premium states with duplicate-purchase guidance", async () => {
      const states: Array<{ status: Partial<BillingStatus>; badge: string; attr: string }> = [
         {
            status: { premium: true, source: "stripe", plan: "annual", state: "active", active_until: "2027-11-10T00:00:00Z", renews: true },
            badge: "Annual · Active",
            attr: "active",
         },
         {
            status: { premium: true, source: "stripe", plan: "annual", state: "canceling", active_until: "2027-11-10T00:00:00Z", renews: false },
            badge: "Cancellation scheduled",
            attr: "canceling",
         },
         {
            status: { premium: false, source: "stripe", plan: null, state: "pending" },
            badge: "Payment confirming",
            attr: "pending",
         },
         {
            status: { premium: true, source: "manual", plan: "manual", state: "manual" },
            badge: "Manual Premium · Active",
            attr: "manual",
         },
      ];

      for (const entry of states) {
         const { unmount } = render(<AccountEntitlementBanner apiUrl="http://api.test" client={makeClient(ok(entry.status))} />);
         await waitFor(() => expect(screen.getByText(entry.badge)).toBeInTheDocument());
         expect(document.querySelector(`[data-account-entitlement="${entry.attr}"]`)).not.toBeNull();
         expect(screen.getByRole("link", { name: "Manage in Account Billing" })).toHaveAttribute("href", "/account/billing");
         unmount();
      }
   });

   it("explains an open dispute without inviting another purchase", async () => {
      render(<AccountEntitlementBanner apiUrl="http://api.test" client={makeClient(ok({ source: "stripe", plan: "annual", state: "expired", dispute: "open" }))} />);
      await waitFor(() => expect(screen.getByText("Payment under review")).toBeInTheDocument());
      expect(screen.getByText(/checkout is unavailable while the review is unresolved/)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/Choose any plan below/);
      expect(screen.getByRole("link", { name: "Account Billing" })).toHaveAttribute("href", "/account/billing");
   });

   it("shows unconfirmed renewal-stop recovery without claiming billing stopped", async () => {
      render(
         <AccountEntitlementBanner
            apiUrl="http://api.test"
            client={makeClient(ok({ premium: true, source: "stripe", plan: "annual", state: "active", active_until: "2027-11-10T00:00:00Z", renews: true, cancellation_pending: true }))}
         />,
      );
      await waitFor(() => expect(screen.getByText("Renewal stop pending")).toBeInTheDocument());
      expect(screen.getByText(/may still renew until confirmation/)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/billing has stopped|does not renew/i);
   });

   it("shows the grace-period end date as the access cutoff for past_due accounts", async () => {
      render(
         <AccountEntitlementBanner
            apiUrl="http://api.test"
            client={makeClient(
               ok({
                  premium: true,
                  source: "stripe",
                  plan: "annual",
                  state: "past_due",
                  active_until: "2027-01-05T00:00:00Z",
                  grace_until: "2027-01-12T00:00:00Z",
                  renews: true,
               }),
            )}
         />,
      );
      await waitFor(() => expect(screen.getByText("Renewal payment needs attention")).toBeInTheDocument());
      expect(screen.getByText("Grace access until January 12, 2027")).toBeInTheDocument();
      expect(screen.queryByText(/January 5, 2027/)).toBeNull();
   });

   it("handles past_due with null grace_until without falling back to stale active_until and keeps recovery guidance", async () => {
      render(
         <AccountEntitlementBanner
            apiUrl="http://api.test"
            client={makeClient(
               ok({
                  premium: true,
                  source: "stripe",
                  plan: "annual",
                  state: "past_due",
                  active_until: "2027-01-05T00:00:00Z",
                  grace_until: null,
                  renews: true,
               }),
            )}
         />,
      );
      await waitFor(() => expect(screen.getByText("Renewal payment needs attention")).toBeInTheDocument());
      expect(screen.getByText("Grace period active")).toBeInTheDocument();
      expect(screen.getByText(/Update your payment method in Account Billing/)).toBeInTheDocument();
      expect(screen.queryByText(/Current period ends/i)).toBeNull();
      expect(screen.queryByText(/January 5, 2027/)).toBeNull();
   });

   it("describes paid Annual access without a live subscription as running access, not an active subscription", async () => {
      render(<AccountEntitlementBanner apiUrl="http://api.test" client={makeClient(ok({ premium: true, source: "stripe", plan: "annual", state: "active", active_until: "2027-11-10T00:00:00Z", renews: false }))} />);
      await waitFor(() => expect(screen.getByText(/paid Annual access/)).toBeInTheDocument());
      expect(screen.getByText(/paid Annual access/).textContent).toContain("November 10, 2027");
      expect(screen.getByText(/paid Annual access/).textContent).toContain("no active subscription renews it");
      expect(screen.getByText(/paid Annual access/).textContent).not.toContain("active Annual subscription");
   });
});
