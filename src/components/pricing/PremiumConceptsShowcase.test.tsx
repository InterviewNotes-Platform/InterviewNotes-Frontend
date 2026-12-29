import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PremiumConceptsShowcase } from "./PremiumConceptsShowcase";
import type { BillingClient } from "@/lib/billing/client";
import type { BillingResult, BillingStatus } from "@/lib/billing/types";

const FREE_STATUS: BillingStatus = {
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

const PREMIUM_ANNUAL: BillingStatus = {
   premium: true,
   source: "stripe",
   plan: "annual",
   state: "active",
   active_until: "2027-11-10T00:00:00Z",
   grace_until: null,
   renews: true,
   dispute: null,
   cancellation_pending: false,
   purchase_enabled: true,
      lifetime_purchase_enabled: false,
};

function mockClient(statusReply: BillingResult<BillingStatus>) {
   return {
      getStatus: vi.fn(async () => statusReply),
      startCheckout: vi.fn(async () => ({ status: "ok" as const, data: { checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_1" } })),
      confirm: vi.fn(),
      startPortal: vi.fn(),
      resumeRenewal: vi.fn(),
      getExport: vi.fn(),
   } as unknown as BillingClient;
}

describe("PremiumConceptsShowcase", () => {
   it("switches across all four interactive concepts via tabs and keyboard navigation", async () => {
      const client = mockClient({ status: "ok", data: FREE_STATUS });
      render(<PremiumConceptsShowcase initialConcept="product-value" apiUrl="https://api.example.com" purchaseOn={true} client={client} />);

      await waitFor(() => expect(screen.getByText("Current plan: Free")).toBeInTheDocument());

      // Concept 1: Product-value-led plan term inspector & honest copy boundaries
      expect(document.querySelector('[data-concept-panel="product-value"]')).not.toBeNull();
      expect(document.body.textContent).not.toMatch(
         /one Lesson|four sections|10 November 2026|small set|Premium previews|never paywalled|not paywalled|non-paywalled|independent of (buying )?Premium|practice-ready content stays Free|All supported (self-guided )?practice|Premium (unlocks|covers)[^.]*practice/i,
      );
      fireEvent.click(screen.getByRole("button", { name: "3-year · $100" }));
      expect(screen.getByText("36 months from payment confirmation")).toBeInTheDocument();

      // Keyboard ArrowRight -> Concept 2: Feature-comparison-led
      const tab1 = screen.getByRole("tab", { name: "1. Product-value-led" });
      fireEvent.keyDown(tab1, { key: "ArrowRight" });
      expect(document.querySelector('[data-concept-panel="comparison"]')).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "AI & voice (conditional)" }));
      expect(screen.getByText(/Conditional on release acceptance/)).toBeInTheDocument();

      // Click -> Concept 3: Personalized learner needs
      fireEvent.click(screen.getByRole("tab", { name: "3. Personalized by learner needs" }));
      expect(document.querySelector('[data-concept-panel="personalized"]')).not.toBeNull();
      expect(document.querySelector('[data-recommended-plan="annual"]')).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /Multi-year progression/ }));
      expect(document.querySelector('[data-recommended-plan="three_year"]')).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /Long-term Engineering Reference/ }));
      // The Lifetime purchase path is closed in this build, so a career-long fit recommends the
      // longest available duration — 3-year — never Lifetime (owner decision 2026-12-26; the
      // open-gate wording is pinned in lib/billing/presentation.test.ts).
      expect(document.querySelector('[data-recommended-plan="three_year"]')).not.toBeNull();
      expect(document.querySelector('[data-recommended-plan="lifetime"]')).toBeNull();

      // Click -> Concept 4: Technical & Behavioral prep + contextual prompt preview
      fireEvent.click(screen.getByRole("tab", { name: "4. Technical & Behavioral prep" }));
      expect(document.querySelector('[data-concept-panel="interview-prep"]')).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Behavioral Story Memory & Prep" }));
      expect(screen.getByText(/Behavioral story memory & full data control/)).toBeInTheDocument();
      expect(document.body.textContent).not.toContain("ai_not_entitled");
      fireEvent.click(screen.getByRole("button", { name: "Behavioral V2" }));
      expect(document.querySelector('[data-upgrade-prompt="behavioral"]')).not.toBeNull();
   });

   it("explains duplicate-purchase protection and links to Account Billing for existing Premium customers", async () => {
      const client = mockClient({ status: "ok", data: PREMIUM_ANNUAL });
      render(<PremiumConceptsShowcase initialConcept="product-value" apiUrl="https://api.example.com" purchaseOn={true} client={client} />);

      await waitFor(() => expect(screen.getByText("Annual · Active")).toBeInTheDocument());
      expect(screen.getByText(/Pricing blocks duplicate purchases/)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Manage in Account Billing" })).toHaveAttribute("href", "/account/billing");
   });

   it("includes all six commercial policy FAQ topics without forbidden promotional claims", () => {
      const client = mockClient({ status: "unauthenticated" });
      const { container } = render(
         <PremiumConceptsShowcase initialConcept="comparison" apiUrl="https://api.example.com" purchaseOn={false} client={client} />,
      );

      const faqSection = screen.getByRole("region", { name: "Before you buy: access, renewals, upgrades, and support" });
      expect(within(faqSection).getByRole("button", { name: /What am I buying/ })).toBeInTheDocument();
      expect(within(faqSection).getByRole("button", { name: /How long does my access last/ })).toBeInTheDocument();
      expect(within(faqSection).getByRole("button", { name: /What happens at renewal/ })).toBeInTheDocument();
      expect(within(faqSection).getByRole("button", { name: /How do upgrades and cancellation work/ })).toBeInTheDocument();
      expect(within(faqSection).getByRole("button", { name: /refund inquiries/ })).toBeInTheDocument();
      expect(within(faqSection).getByRole("button", { name: /Why is a duplicate purchase blocked/ })).toBeInTheDocument();

      // Must never claim coupons, promos, discounts, fake urgency, or guaranteed outcomes
      expect(container.textContent).not.toMatch(/coupon|promo code|discount|best value|save \d|offer letter|money-back guarantee/i);
   });
});
