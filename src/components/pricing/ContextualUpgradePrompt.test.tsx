import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ContextualUpgradePrompt, isUpgradePromptReason } from "./ContextualUpgradePrompt";

describe("isUpgradePromptReason", () => {
   it("accepts only explicit entitlement denials and rejects capacity or generic errors", () => {
      expect(isUpgradePromptReason("premium_content")).toBe(true);
      expect(isUpgradePromptReason("ai_not_entitled")).toBe(true);
      expect(isUpgradePromptReason("ai_busy")).toBe(false);
      expect(isUpgradePromptReason("upstream")).toBe(false);
      expect(isUpgradePromptReason("403")).toBe(false);
      expect(isUpgradePromptReason(null)).toBe(false);
      expect(isUpgradePromptReason(undefined)).toBe(false);
   });
});

describe("ContextualUpgradePrompt", () => {
   it("routes to /pricing and /account/billing without embedding plan prices when purchase is available", () => {
      render(
         <ContextualUpgradePrompt
            surface="behavioral"
            reason="ai_not_entitled"
            actionLabel="run AI story feedback"
            purchaseAvailable={true}
         />,
      );
      const status = screen.getByRole("status");
      expect(status).toHaveTextContent("This part of AI help needs Premium");
      expect(status).toHaveTextContent("Nothing was saved or changed");
      expect(status).toHaveTextContent("exports, deletion controls, and manual preparation remain available");
      expect(status.textContent).not.toMatch(/\$50|\$100|\$150/);
      expect(screen.getByRole("link", { name: "Review Premium plans" })).toHaveAttribute("href", "/pricing");
      expect(screen.getByRole("link", { name: "Check account billing" })).toHaveAttribute("href", "/account/billing");
   });

   it("states paid access is unavailable and hides the /pricing CTA when purchase is off", () => {
      render(
         <ContextualUpgradePrompt
            surface="technical-practice"
            reason="ai_not_entitled"
            purchaseAvailable={false}
         />,
      );
      expect(screen.getByText("Paid access is not available yet.")).toBeInTheDocument();
      expect(screen.getByText(/Your workspace and your existing attempt history remain available/)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/never paywalled|not paywalled|independent of (buying )?Premium|All supported (self-guided )?practice|Self-guided practice/i);
      expect(screen.queryByRole("link", { name: "Review Premium plans" })).toBeNull();
   });
});
