import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/help" }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false }) }));

import HelpPage from "./page";

describe("the Help page (design Help B)", () => {
   it("carries the kicker, one h1 and the five questions as native disclosures with the first open", () => {
      render(<HelpPage />);
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getByRole("heading", { level: 1, name: "Help and contact" })).toBeTruthy();
      const disclosures = document.querySelectorAll("details");
      expect(disclosures).toHaveLength(5);
      expect(disclosures[0].open).toBe(true);
      expect([...disclosures].slice(1).every((d) => !d.open)).toBe(true);
      const questions = [...document.querySelectorAll("summary")].map((s) => s.textContent);
      expect(questions[0]).toBe("Which interviews does InterviewNotes cover?");
      expect(questions[3]).toBe("How do I download or remove my data?");
      expect(questions[4]).toBe("I found a mistake in a Lesson");
   });

   it("answers question 4 with exactly the design wording and links the account page", () => {
      render(<HelpPage />);
      const disclosures = document.querySelectorAll("details");
      const answer = disclosures[3].textContent ?? "";
      expect(answer).toContain("Download your Behavioral answers and stories and your billing records from your account page. It also links to your practice history, where you can delete an attempt.");
      const link = disclosures[3].querySelector("a");
      expect(link?.getAttribute("href")).toBe("/account");
   });

   it("links Pricing, How AI works and the Tracks index from their answers", () => {
      render(<HelpPage />);
      const hrefs = [...document.querySelectorAll("details a")].map((a) => a.getAttribute("href"));
      expect(hrefs).toContain("/pricing");
      expect(hrefs).toContain("/how-ai-works");
      expect(hrefs).toContain("/tracks");
   });

   it("offers the contact card with a plain mailto and the selectable address", () => {
      render(<HelpPage />);
      expect(screen.getByText("Still stuck?")).toBeTruthy();
      expect(screen.getByText("support@interviewnotes.io")).toBeTruthy();
      const mailto = screen.getByRole("link", { name: "Email support" });
      expect(mailto).toHaveAttribute("href", "mailto:support@interviewnotes.io");
   });

   it("names no Tracks and makes no response-time or company claims", () => {
      render(<HelpPage />);
      expect(document.querySelector("main")?.textContent).not.toMatch(/within \d+ hours|\d+ hours|GenAI system design|ML system design/);
   });
});
