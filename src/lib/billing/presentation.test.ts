import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

/** The Lifetime purchase gate, flipped per suite: the copy is chosen at module scope because the gate
    is deployment-static, so each state loads a fresh module graph (owner decision of 2026-12-26: while
    the purchase path is closed, plan and upgrade text must not offer an upgrade to Lifetime). */
const gate = vi.hoisted(() => ({ open: false }));
vi.mock("@/lib/legal/legalDocuments", async (importOriginal) => {
   const mod = await importOriginal<typeof import("@/lib/legal/legalDocuments")>();
   return { ...mod, lifetimePurchaseOpen: () => gate.open };
});

async function load() {
   vi.resetModules();
   return await import("./presentation");
}

const ANNUAL_ACTIVE = {
   premium: true,
   source: "stripe" as const,
   plan: "annual" as const,
   state: "active" as const,
   active_until: "2027-11-10T00:00:00Z",
   grace_until: null,
   renews: true,
   dispute: null,
   cancellation_pending: false,
   purchase_enabled: true,
   lifetime_purchase_enabled: false,
};

describe("plan and upgrade copy while the Lifetime purchase path is closed", () => {
   it("offers no upgrade to Lifetime anywhere — 3-year only", async () => {
      gate.open = false;
      const { PLAN_DETAILS, recommendPlan, duplicatePurchaseExplanation, COMMERCIAL_POLICY_FAQ } = await load();
      const annual = PLAN_DETAILS.find((detail) => detail.key === "annual");
      const threeYear = PLAN_DETAILS.find((detail) => detail.key === "three_year");
      expect(annual?.upgradePath).not.toContain("Lifetime");
      expect(annual?.upgradePath).toContain("3-year");
      expect(threeYear?.upgradePath).not.toContain("Lifetime");
      const faq = COMMERCIAL_POLICY_FAQ.find((item) => item.id === "upgrades-cancellation");
      expect(faq?.answer).not.toContain("Lifetime");
      expect(faq?.answer).toContain("Annual to 3-year");
      // A career-long or reference fit recommends the longest available duration — 3-year — and never
      // falls through to Annual or offers the unavailable Lifetime.
      const career = recommendPlan("career_long", "tracks");
      expect(career.plan).toBe("three_year");
      expect(career.headline).not.toContain("Lifetime");
      expect(recommendPlan("near_term", "reference").plan).toBe("three_year");
      expect(recommendPlan("multi_season", "tracks").durationNote).not.toContain("Lifetime");
      expect(duplicatePurchaseExplanation(ANNUAL_ACTIVE)).not.toContain("Lifetime");
   });
});

describe("the same copy once the purchase path opens", () => {
   it("restores every Lifetime mention unchanged", async () => {
      gate.open = true;
      const { PLAN_DETAILS, recommendPlan, duplicatePurchaseExplanation, COMMERCIAL_POLICY_FAQ } = await load();
      expect(PLAN_DETAILS.find((detail) => detail.key === "annual")?.upgradePath).toContain("or Lifetime");
      expect(PLAN_DETAILS.find((detail) => detail.key === "three_year")?.upgradePath).toContain("Lifetime");
      expect(COMMERCIAL_POLICY_FAQ.find((item) => item.id === "upgrades-cancellation")?.answer).toContain("3-year to Lifetime");
      const career = recommendPlan("career_long", "tracks");
      expect(career.plan).toBe("lifetime");
      expect(career.headline).toContain("Lifetime");
      expect(recommendPlan("multi_season", "tracks").durationNote).toContain("Lifetime");
      expect(duplicatePurchaseExplanation(ANNUAL_ACTIVE)).toContain("or Lifetime");
   });
});
