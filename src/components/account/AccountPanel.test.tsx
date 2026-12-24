import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { user: null as null | { email: string }, loading: false };
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("@/hooks/use-sign-out", () => ({ useSignOut: () => vi.fn() }));
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }), usePathname: () => "/account" }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: "token" } } }) } }) }));

const billingAnswers = {
   status: { status: "ok" as const, data: { plan: null, state: "none", premium: false } },
   export: { status: "ok" as const, data: { format_version: 1, exported_at: "2026-12-24T00:00:00Z", purchases: [] } },
};
const billing = {
   getStatus: vi.fn(() => Promise.resolve(billingAnswers.status)),
   getExport: vi.fn(() => Promise.resolve(billingAnswers.export)),
};
vi.mock("@/lib/billing/client", () => ({ createBillingClient: () => billing }));

const prepAnswers = {
   consent: { status: "ok" as const, data: { accepted: false, accepted_at: null as string | null } },
   export: { status: "ok" as const, data: { format_version: 1 } },
   withdraw: { status: "ok" as const, data: { accepted: false, accepted_at: null } },
};
const prep = {
   consentStatus: vi.fn(() => Promise.resolve(prepAnswers.consent)),
   exportJson: vi.fn(() => Promise.resolve(prepAnswers.export)),
   withdrawConsent: vi.fn(() => Promise.resolve(prepAnswers.withdraw)),
};
vi.mock("@/lib/prep/client", () => ({ createPrepClient: () => prep }));

// The /auth/me read is a bare fetch inside the panel.
const meAnswer = { ok: true, json: async () => ({ email: "ada@example.test" }) };
vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(meAnswer)));

import { AccountPanel } from "./AccountPanel";

describe("the account panel (design Account A)", () => {
   beforeEach(() => {
      auth.user = { email: "ada@example.test" };
      auth.loading = false;
      replace.mockClear();
      billing.getStatus.mockClear();
      prep.consentStatus.mockClear();
      prepAnswers.consent = { status: "ok", data: { accepted: false, accepted_at: null } };
      billingAnswers.status = { status: "ok", data: { plan: null, state: "none", premium: false } };
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
   });

   it("renders the profile, free plan, AI row and data rows — never the practice AI row or deletion", async () => {
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText("Signed in with Google");
      expect(screen.getByText("ada@example.test")).toBeTruthy();
      expect(screen.getByText("Free")).toBeTruthy();
      expect(screen.getByText(/Free Lessons and their quizzes/)).toBeTruthy();
      expect(screen.getByText("Behavioral answers: Draft and Review")).toBeTruthy();
      expect(screen.getByText("Behavioral answers and stories")).toBeTruthy();
      expect(screen.getByText("Billing records")).toBeTruthy();
      expect(screen.getByText("Practice history")).toBeTruthy();
      // Neither guess nor scope creep: no practice-AI row without a read endpoint, no deletion render.
      expect(screen.queryByText(/Problem practice AI/i)).toBeNull();
      expect(screen.queryByText(/delete your account|delete account/i)).toBeNull();
   });

   it("sends a signed-out visitor to log in with a return to /account and renders nothing", async () => {
      auth.user = null;
      const { container } = render(<AccountPanel apiUrl="https://api.example.test" />);
      await waitFor(() => expect(replace).toHaveBeenCalledWith("/login?redirect=%2Faccount"));
      expect(container.textContent).not.toContain("Your data");
   });

   it("shows 'asked the first time' with the How AI works link when consent is not accepted", async () => {
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText(/You\u2019re asked the first time you use it/);
      expect(screen.getByRole("link", { name: "How AI works" })).toHaveAttribute("href", "/how-ai-works");
      expect(screen.queryByRole("button", { name: "Withdraw" })).toBeNull();
   });

   it("shows the acceptance date and withdraws only after confirmation", async () => {
      prepAnswers.consent = { status: "ok", data: { accepted: true, accepted_at: "2026-12-01T10:00:00Z" } };
      render(<AccountPanel apiUrl="https://api.example.test" />);
      const expected = new Date("2026-12-01T10:00:00Z").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
      await screen.findByText(new RegExp(`Accepted ${expected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
      fireEvent.click(screen.getByRole("button", { name: "Withdraw" }));
      // The confirmation holds focus on the non-destructive choice and nothing is written yet.
      expect(prep.withdrawConsent).not.toHaveBeenCalled();
      expect(document.activeElement?.textContent).toBe("Keep consent");
      fireEvent.click(screen.getByRole("button", { name: "Withdraw consent" }));
      await waitFor(() => expect(prep.withdrawConsent).toHaveBeenCalledTimes(1));
   });

   it("a failed plan read fails only its own row, with a retry that re-reads", async () => {
      billingAnswers.status = { status: "unavailable", cause: "timeout" } as never;
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText(/Your plan could not be loaded just now/);
      expect(screen.getByText("Behavioral answers and stories")).toBeTruthy();
      billingAnswers.status = { status: "ok", data: { plan: null, state: "none", premium: false } };
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await screen.findByText("Free");
      expect(billing.getStatus.mock.calls.length).toBeGreaterThanOrEqual(2);
   });

   it("a paid member's plan row links to the billing detail page", async () => {
      billingAnswers.status = { status: "ok", data: { plan: "annual", state: "active", premium: true } } as never;
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText("Annual");
      expect(screen.getByRole("link", { name: "Billing" })).toHaveAttribute("href", "/account/billing");
   });

   it("a manual grant renders as Premium with the billing link — the server premium flag, not a plan-key list", async () => {
      billingAnswers.status = { status: "ok", data: { plan: "manual", state: "manual", premium: true } } as never;
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText("Premium");
      expect(screen.queryByText("Free Lessons and their quizzes")).toBeNull();
      expect(screen.queryByRole("link", { name: "See plans" })).toBeNull();
      expect(screen.getByRole("link", { name: "Billing" })).toHaveAttribute("href", "/account/billing");
   });

   it("a lapsed plan with premium false renders as Free with See plans", async () => {
      billingAnswers.status = { status: "ok", data: { plan: "annual", state: "expired", premium: false } } as never;
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText("Free Lessons and their quizzes");
      expect(screen.getByRole("link", { name: "See plans" })).toHaveAttribute("href", "/pricing");
   });

   it("while the plan read is loading no plan name or button shows — a paying member is never told Free", async () => {
      billing.getStatus.mockImplementationOnce(() => new Promise(() => {}));
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText("Reading your plan");
      expect(screen.queryByText("Free")).toBeNull();
      expect(screen.queryByRole("link", { name: "See plans" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Billing" })).toBeNull();
   });

   it("the withdraw confirmation names exactly what stops and what stays", async () => {
      prepAnswers.consent = { status: "ok", data: { accepted: true, accepted_at: "2026-12-01T00:00:00Z" } };
      render(<AccountPanel apiUrl="https://api.example.test" />);
      fireEvent.click(await screen.findByRole("button", { name: "Withdraw" }));
      expect(screen.getByText("Withdraw consent for Behavioral Draft and Review? Your saved answers stay. Draft and Review stop until you accept again.")).toBeTruthy();
   });

   it("a consent answer without the optional display hints still reads — withdrawal stays offered", async () => {
      // The refine hint and engine choices are optional in the server's answer; a strict read that
      // rejects their absence would hide withdrawal from learners who already consented.
      prepAnswers.consent = { status: "ok", data: { accepted: true, accepted_at: "2026-12-01T00:00:00Z" } } as never;
      render(<AccountPanel apiUrl="https://api.example.test" />);
      expect(await screen.findByRole("button", { name: "Withdraw" })).toBeTruthy();
   });

   it("without an API URL the rows fail honestly instead of loading forever, and downloads name their failure", async () => {
      render(<AccountPanel apiUrl={null} />);
      await screen.findByText(/Your plan could not be loaded just now/);
      expect(screen.getByText(/Your AI choices could not be loaded just now/)).toBeTruthy();
      expect(screen.queryByText("Reading your plan")).toBeNull();
      fireEvent.click(screen.getAllByRole("button", { name: "Download" })[0]);
      await screen.findByText(/The download could not be prepared just now/);
   });

   it("renders no practice history row while the practice flag is off — the destination is not found then", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "");
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText("Billing records");
      expect(screen.queryByText("Practice history")).toBeNull();
   });

   it("the practice history row opens the history and names deletion there", async () => {
      render(<AccountPanel apiUrl="https://api.example.test" />);
      await screen.findByText("Practice history");
      expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/practice/history");
   });
});
