import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
   notFound: vi.fn(() => {
      throw new Error("NEXT_NOT_FOUND");
   }),
}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));

import { PRACTICE_AI_TERMS_VERSION, PRACTICE_TERMS_HREF } from "@/lib/practice-terms";
import PracticeAiTermsPage, * as pageModule from "./page";

afterEach(() => {
   vi.unstubAllEnvs();
   vi.clearAllMocks();
});

function renderPage() {
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
   return render(<PracticeAiTermsPage />);
}

const squash = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
const sectionOf = (name: string) => screen.getByRole("heading", { level: 2, name }).parentElement as HTMLElement;

describe("practice-ai consent page (version 2026-11-26-ai)", () => {
   it("is not found while the frontend practice flag is off", () => {
      expect(() => PracticeAiTermsPage()).toThrow("NEXT_NOT_FOUND");
   });

   it("is not indexed before activation", () => {
      expect(pageModule.metadata.robots).toEqual({ index: false, follow: false });
   });

   it("uses the approved document title, version and section order", () => {
      renderPage();
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("AI interview practice and your data");
      expect(screen.getByText(`Version ${PRACTICE_AI_TERMS_VERSION}`)).toBeInTheDocument();
      expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
         "What is sent to an AI provider",
         "What is not sent",
         "When data is sent",
         "Which provider is used",
         "How the providers handle data",
         "What InterviewNotes stores",
         "Withdrawal and deletion",
         "Capacity and availability",
      ]);
   });

   it("states the approved sent and not-sent classes, including the secrets warning", () => {
      renderPage();
      const sent = squash(sectionOf("What is sent to an AI provider").textContent);
      expect(sent).toContain("your stage answers, declared assumptions and current message;");
      expect(sent).toContain("the labels, explanations and structure of your architecture diagram, in text form;");
      expect(sent).toContain("the problem statement, rubric, released clarification answers and follow-up material needed to ground the interviewer or evaluation; and");
      expect(sent).toContain("Do not enter secrets, passwords, credentials, confidential company information, or personal information you do not have permission to share.");
      expect(within(sectionOf("What is not sent")).getAllByRole("listitem").map((item) => squash(item.textContent))).toEqual([
         "the reference answer or any Premium reference content;",
         "content you have not unlocked, or hidden identifiers or counts for that content;",
         "diagram coordinates, screenshots, canvas images, colours or editing history;",
         "another learner's data;",
         "your email, account credentials or billing details; or",
         "audio or voice recordings. Voice has a separate consent scope and is not part of this document.",
      ]);
   });

   it("names Groq and OpenAI without cross-provider fallback or entitlement guessing", () => {
      renderPage();
      expect(within(sectionOf("Which provider is used")).getAllByRole("listitem").map((item) => squash(item.textContent))).toEqual([
         "Free practice AI uses Groq.",
         "Premium practice AI uses OpenAI.",
         "InterviewNotes does not fall back across those providers. If the provider for your plan is unavailable, the AI action is unavailable; it is not silently sent to the other provider.",
         "If your plan cannot be read, AI is refused rather than treated as Free or Premium.",
      ]);
   });

   it("keeps the approved provider-retention wording, including the 30-day warnings and no zero-retention claim", () => {
      renderPage();
      const text = squash(sectionOf("How the providers handle data").textContent);
      expect(text).toContain("InterviewNotes does not claim zero retention.");
      expect(text).toContain("You should therefore assume that Groq may log practice AI inputs and outputs for up to 30 days under Groq's terms.");
      expect(text).toContain("abuse-monitoring logs may be retained for up to 30 days unless a different approved control applies");
      expect(text).toContain('API call logging was set to "enabled per call"');
      expect(text).toContain("This setting is not a promise of zero retention");
      expect(text).toContain("No Zero Data Retention or Modified Abuse Monitoring approval was verified.");
      expect(text).toContain("InterviewNotes does not claim EU or other regional processing for practice AI.");
      expect(screen.getByRole("link", { name: "Groq: Your Data in GroqCloud" })).toHaveAttribute("href", "https://console.groq.com/docs/your-data");
      expect(screen.getByRole("link", { name: "OpenAI: Data controls in the OpenAI platform" })).toHaveAttribute("href", "https://developers.openai.com/api/docs/guides/your-data");
   });

   it("keeps the approved storage, withdrawal, capacity and mistake wording", () => {
      renderPage();
      const stored = squash(sectionOf("What InterviewNotes stores").textContent);
      expect(stored).toContain("until you delete them or your account is removed");
      expect(stored).toContain("The AI consent record itself contains no practice content.");
      expect(within(sectionOf("What InterviewNotes stores")).getByRole("link", { name: "practice-data" })).toHaveAttribute("href", PRACTICE_TERMS_HREF);
      const withdrawal = squash(sectionOf("Withdrawal and deletion").textContent);
      expect(withdrawal).toContain("stops new AI provider requests promptly;");
      expect(withdrawal).toContain("does not delete your saved practice work;");
      expect(withdrawal).toContain("cannot recall a request already sent to a provider;");
      expect(withdrawal).toContain("causes a result that returns after withdrawal to be discarded rather than stored; and");
      expect(withdrawal).toContain("does not erase provider-side copies, which are governed by the provider's terms.");
      const capacity = squash(sectionOf("Capacity and availability").textContent);
      expect(capacity).toContain("Free AI-guided practice depends on shared provider capacity and is not guaranteed.");
      expect(capacity).toContain("The target allowance is two AI-guided attempts per user per UTC week");
      expect(capacity).toContain("AI feedback can be wrong or incomplete. It is practice guidance, not a guarantee of interview performance.");
   });

   it("uses no em or en dashes", () => {
      const { container } = renderPage();
      expect(container.textContent).not.toMatch(/[–—]/);
   });
});
