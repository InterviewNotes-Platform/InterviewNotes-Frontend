import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PricingPage from "./page";
import { PLANS, PRICING_COPY } from "@/lib/pricing";

afterEach(() => vi.unstubAllEnvs());

// Words the launch offer must not carry (P8-D-026, D-031, D-033, P8-PREM-01, claims list 13–16, 19–20, 24).
// Refund/tax terms are explicitly disclaimed (not promised) on /pricing; forbid any policy or guarantee claim.
const FORBIDDEN_PAGE = /discord|priority|coupon|promo|discount|trial|\d+-day refund|money[- ]back|refund guarantee|refund policy|guarantee|tax[- ](included|exempt|deductible)|unlimited|gpt|openai|groq|accura|offer letter|stripe|best value|save \d/i;
const FORBIDDEN_STATIC_DATA = /discord|priority|coupon|promo|discount|trial|refund|guarantee|tax|unlimited|gpt|openai|groq|accura|offer letter|stripe|best value|save \d/i;
const STALE_BASELINE = /one Lesson|four sections|10 November 2026|small set/i;
const PRACTICE_ACCESS_CLAIM = /never paywalled|not paywalled|non-paywalled|independent of (buying )?Premium|practice-ready content stays Free|All supported (self-guided )?practice|Premium (unlocks|covers)[^.]*practice|selected self-guided practice/i;

describe("/pricing", () => {
   it("shows the three plans with the accepted amounts, currency and billing terms", () => {
      render(<PricingPage />);
      const plans = within(screen.getByRole("list", { name: "Premium plans" })).getAllByRole("listitem", { name: "" }).filter((li) => li.hasAttribute("data-plan"));
      expect(plans.map((li) => li.getAttribute("data-plan"))).toEqual(["annual", "three_year", "lifetime"]);
      expect(plans.map((li) => li.textContent)).toEqual([
         "Annual$50USD per yearRenews automatically every year.Access lasts to the end of the period you have paid for.",
         "3-year$100USD, one paymentOne-time payment. It does not renew.Access lasts 36 months.",
         // The owner-decided AI-allowance notice sits directly under "Permanent access." (no number, never "unlimited").
         "Lifetime$150USD, one paymentOne-time payment. It does not renew.Permanent access.Lifetime covers learning content permanently. AI features have a finite allowance. ",
      ]);
      expect(PLANS.map((p) => p.amount)).toEqual(["$50", "$100", "$150"]);
   });

   it("with purchase off has no operative control and says purchase is not available", () => {
      render(<PricingPage />);
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
      expect(screen.getByText(PRICING_COPY.unavailable)).toBeInTheDocument();
      const main = screen.getByRole("main");
      expect(within(main).queryAllByRole("button")).toEqual([]);
      expect(main.querySelector("form, input, select, textarea")).toBeNull();
      // The allowance notice links to the Lifetime terms' AI-allowances section from the card and the renewal paragraph.
      // While the Lifetime document is incomplete the allowance sentence renders WITHOUT its link — never a dead link to a 404.
      expect(within(main).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/tracks"]);
      expect(main.textContent).toContain("Lifetime covers learning content permanently. AI features have a finite allowance.");
      expect(main.querySelector('[data-purchase-entry="off"]')).not.toBeNull();
   });

   it("with purchase on shows one plan-specific buy action per accepted plan, in the plan order", () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      render(<PricingPage />);
      const main = screen.getByRole("main");
      expect(main.querySelector('[data-purchase-entry="on"]')).not.toBeNull();
      expect(screen.queryByText(PRICING_COPY.unavailable)).toBeNull();
      expect(within(main).getAllByRole("button").map((b) => b.textContent)).toEqual([
         "Buy Annual, $50 USD per year",
         "Buy 3-year, $100 USD, one payment",
         "Buy Lifetime, $150 USD, one payment",
      ]);
      expect(main.querySelector("form")).toBeNull();
      // While the Lifetime document is incomplete the allowance sentence renders WITHOUT its link — never a dead link to a 404.
      expect(within(main).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/tracks"]);
      expect(main.textContent).toContain("Lifetime covers learning content permanently. AI features have a finite allowance.");
   });

   it("with purchase on, the Lifetime buy action stays disabled while the allowance terms cannot be read", () => {
      // The allowance wording is present, but the Lifetime document is incomplete and legal pages are off,
      // so the purchase path stays closed until the terms behind it are actually readable (design re-check).
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      render(<PricingPage />);
      const lifetime = screen.getAllByRole("button", { name: /Buy Lifetime/ })[0];
      expect(lifetime).toHaveAttribute("aria-disabled", "true");
   });

   it("the other plans' buy actions are unaffected by the Lifetime gate", () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "true");
      render(<PricingPage />);
      expect(screen.getAllByRole("button", { name: /Buy Annual/ })[0]).not.toHaveAttribute("aria-disabled", "true");
      expect(screen.getAllByRole("button", { name: /Buy 3-year/ })[0]).not.toHaveAttribute("aria-disabled", "true");
   });

   it("treats only the exact string true as on", () => {
      vi.stubEnv("NEXT_PUBLIC_PURCHASE_ENABLED", "1");
      render(<PricingPage />);
      expect(document.querySelector('[data-purchase-entry="off"]')).not.toBeNull();
   });

   it("lists only what Premium includes today, in a table with column and row headers, without stale counts", () => {
      const { container } = render(<PricingPage />);
      const table = screen.getByRole("table", { name: PRICING_COPY.comparisonCaption });
      expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Content", "Free", "Premium, any plan"]);
      expect(within(table).getAllByRole("rowheader")).toHaveLength(2);
      expect(within(table).getAllByRole("row")).toHaveLength(3);
      expect(container.textContent).not.toMatch(STALE_BASELINE);
      expect(container.textContent).not.toMatch(PRACTICE_ACCESS_CLAIM);
      expect(container.textContent).toMatch(/Commercial refund and tax terms are not promised on this page/i);
      expect(container.textContent).toMatch(/support@interviewnotes\.io/i);
   });

   it("has a scope of its own and is not a reader route (P8-D-072)", () => {
      const { container } = render(<PricingPage />);
      expect(container.querySelector("[data-pricing]")).not.toBeNull();
      expect(container.querySelector("[data-reader]")).toBeNull();
   });

   it("carries no unsupported claim", () => {
      const { container } = render(<PricingPage />);
      expect(container.textContent).not.toMatch(FORBIDDEN_PAGE);
      expect(JSON.stringify([PLANS, PRICING_COPY])).not.toMatch(FORBIDDEN_STATIC_DATA);
   });
});
