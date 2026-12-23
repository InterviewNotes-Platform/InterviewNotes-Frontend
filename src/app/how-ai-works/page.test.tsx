import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import HowAiWorksPage from "./page";

/** The public how-ai-works page (owner-approved design v1): answer-first opening, sections in the designed order, status words by flag. */
describe("how-ai-works page", () => {
   it("renders the designed sections in order with one h1", () => {
      render(<HowAiWorksPage />);
      expect(screen.getByRole("heading", { level: 1, name: "How AI works in InterviewNotes" })).toBeTruthy();
      for (const name of [
         "What happens when you use an AI feature",
         "Where AI is used",
         "What's sent, and what never is",
         "Who handles your request",
         "What AI feedback is, and isn't",
         "Your choices",
      ]) {
         expect(screen.getByRole("heading", { level: 2, name }), name).toBeTruthy();
      }
   });

   it("shows the not-turned-on status in words when every flag is off", () => {
      render(<HowAiWorksPage />);
      expect(screen.getByText(/AI features aren't turned on yet/)).toBeTruthy();
      expect(screen.getAllByText("Not turned on yet").length).toBe(3);
   });

   it("names no providers and promises no evaluation quality", () => {
      const { container } = render(<HowAiWorksPage />);
      expect(container.textContent).not.toMatch(/openai|anthropic|google|gemini|gpt|claude/i);
      expect(container.textContent).not.toMatch(/correctly evaluates|accurate feedback|interview ready/i);
   });

   it("links to Privacy & AI Use and Pricing", () => {
      render(<HowAiWorksPage />);
      expect(screen.getAllByRole("link", { name: "Privacy & AI Use" }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: "Pricing" }).length).toBeGreaterThan(0);
   });
});
