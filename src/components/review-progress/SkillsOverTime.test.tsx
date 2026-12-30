import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixturePreparationRepository, FIXTURE_SKILL_EVIDENCE } from "@/lib/preparation/fixture";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { SkillEvidenceRead } from "@/lib/preparation/types";

const session = vi.hoisted(() => ({ signedIn: true, userId: "tester", listeners: [] as ((event: string, value: { user: { id: string } } | null) => void)[] }));
const practice = vi.hoisted(() => ({ enabled: true }));
vi.mock("@/lib/practice-flag", () => ({ practiceEnabled: () => practice.enabled }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: session.userId } } : null }, error: null }),
         onAuthStateChange: (listener: (event: string, value: { user: { id: string } } | null) => void) => {
            session.listeners.push(listener);
            listener("INITIAL_SESSION", session.signedIn ? { user: { id: session.userId } } : null);
            return { data: { subscription: { unsubscribe: () => undefined } } };
         },
      },
   }),
}));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

import { SkillsOverTime, supportSentence } from "./SkillsOverTime";

afterEach(() => {
   practice.enabled = true;
   session.userId = "tester";
});

function clone<T>(value: T): T {
   return JSON.parse(JSON.stringify(value)) as T;
}

describe("B1 skills over time", () => {
   it("keeps own review and written feedback separate, with exact support wording and attempt links", async () => {
      render(<SkillsOverTime repository={fixturePreparationRepository()} />);
      const row = await screen.findByRole("button", { name: /Architecture/ });
      expect(screen.getByText("Scoping the ask")).toBeTruthy();
      fireEvent.click(row);
      await waitFor(() => expect(screen.getAllByText("Splitting the system").length).toBeGreaterThan(0));
      expect(screen.getAllByText("Part was there before your first hint. Part was written or changed after it.").length).toBeGreaterThan(0);
      expect(screen.getAllByText("You had written this before your first hint.").length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: "Written feedback is ready" })[0].getAttribute("href")).toBe("/practice/attempts/11111111-1111-4111-8111-111111111111");
      expect(screen.getAllByRole("link", { name: "Compare" })[0].getAttribute("href")).toBe("/practice/attempts/11111111-1111-4111-8111-111111111111/compare");
      expect(row.textContent).toContain("Partly");
      expect(row.textContent).toContain("They stay separate.");
      expect(row.textContent).toContain("Your own review:");
      expect(row.textContent).toContain("Written feedback:");
      expect(screen.queryByRole("heading", { name: /readiness/i })).toBeNull();
      expect(screen.getByText("13 skills with nothing recorded yet")).toBeTruthy();
   });

   it("starts again from nothing when the signed-in learner changes", async () => {
      let reads = 0;
      const repository = {
         ...fixturePreparationRepository(),
         readSkillEvidence: async () => {
            reads += 1;
            return reads === 1 ? FIXTURE_SKILL_EVIDENCE : fixturePreparationRepository("new").readSkillEvidence();
         },
      };
      render(<SkillsOverTime repository={repository} />);
      expect(await screen.findByRole("button", { name: /Architecture/ })).toBeTruthy();
      session.userId = "other-learner";
      act(() => {
         for (const listener of session.listeners) listener("SIGNED_IN", { user: { id: "other-learner" } });
      });
      expect(await screen.findByText("Your map starts here")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Architecture/ })).toBeNull();
      expect(reads).toBe(2);
   });

   it("treats the skill-evidence feature refusal as feature-off, not empty evidence", async () => {
      const repository = { ...fixturePreparationRepository(), readSkillEvidence: async () => { throw new PreparationReadError("read failed: 403", { code: "skill_evidence_disabled" }); } };
      render(<SkillsOverTime repository={repository} />);
      await screen.findByText("Skill evidence is not available");
      expect(screen.getByText("This feature is currently off. This is not empty evidence.")).toBeTruthy();
      expect(screen.queryByText("No visible skill evidence yet")).toBeNull();
   });

   it("uses the exact Problem-title fallback and never a raw content identifier", async () => {
      const value = clone(FIXTURE_SKILL_EVIDENCE);
      for (const skill of value.skills) for (const series of skill.series) for (const attempt of series.attempts) attempt.problem_title = null;
      const repository = { ...fixturePreparationRepository(), readSkillEvidence: async () => value };
      render(<SkillsOverTime repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("A Problem").length).toBeGreaterThan(0));
      expect(screen.getAllByText("The Problem title is not available.").length).toBeGreaterThan(0);
      expect(document.body.textContent).not.toContain("problem.synthetic-library-loan");
   });

   it("shows no visible evidence as absence, never failure or zero ability", async () => {
      const repository = fixturePreparationRepository("new");
      render(<SkillsOverTime repository={repository} />);
      await screen.findByText("Your map starts here");
      expect(screen.getByText("Finish one attempt and mark your own review.")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Start practice" }).getAttribute("href")).toBe("/practice");
      expect(screen.getByText(/Nothing here is zero ability, failure or readiness/i)).toBeTruthy();
      expect(screen.getByText("AI feedback is hidden because AI practice is off or its terms need your OK.")).toBeTruthy();
      expect(screen.queryByText(/skills with nothing recorded yet/)).toBeNull();
   });

   it("shows the newest four map columns and no more, ordered by submission time", async () => {
      const value: SkillEvidenceRead = clone(FIXTURE_SKILL_EVIDENCE);
      const skill = value.skills.find((row) => row.skill_label === "architecture")!;
      const series = skill.series[0];
      const template = series.attempts[0];
      for (let index = 3; index <= 7; index += 1) {
         series.attempts.push({
            ...clone(template),
            attempt_id: `00000000-0000-4000-8000-00000000000${index}`,
            created_at: `2026-12-${String(index).padStart(2, "0")}T09:00:00Z`,
            submitted_at: `2026-12-${String(index).padStart(2, "0")}T09:20:00Z`,
         });
      }
      const repository = { ...fixturePreparationRepository(), readSkillEvidence: async () => value };
      render(<SkillsOverTime repository={repository} />);
      await screen.findByText("Showing the newest four attempts");
      const headings = document.querySelectorAll("span[title]");
      const text = [...headings].map((node) => node.textContent).join("|");
      expect(text.indexOf("Dec 21")).toBeLessThan(text.indexOf("Dec 9"));
      expect(text).toContain("Dec 7");
      expect(text).not.toContain("Dec 3");
   });

   it("uses the newest attempt that has an own mark when a newer attempt has none", async () => {
      const value: SkillEvidenceRead = clone(FIXTURE_SKILL_EVIDENCE);
      const series = value.skills.find((row) => row.skill_label === "architecture")!.series[0];
      series.attempts[0].evidence.self_review = null;
      series.attempts[1].evidence.self_review!.units[0].mark = "met";
      const repository = { ...fixturePreparationRepository(), readSkillEvidence: async () => value };
      render(<SkillsOverTime repository={repository} />);
      const row = await screen.findByRole("button", { name: /Architecture/ });
      const primary = row.querySelector("[data-own-newest]");
      expect(primary?.textContent).toContain("Met");
      expect(primary?.textContent).not.toContain("No own review");
   });

   it("does not link to practice destinations while the practice flag is off", async () => {
      practice.enabled = false;
      render(<SkillsOverTime repository={fixturePreparationRepository()} />);
      const row = await screen.findByRole("button", { name: /Architecture/ });
      fireEvent.click(row);
      expect((await screen.findAllByText("Practice review is not available.")).length).toBeGreaterThan(0);
      expect(screen.queryByRole("link", { name: "Compare" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Written feedback is ready" })).toBeNull();
      practice.enabled = true;
   });

   it("uses the contract's exact support sentences and omits not-known timing", () => {
      expect(supportSentence("before_help")).toBe("You had written this before your first hint.");
      expect(supportSentence("after_help")).toBe("This was written or changed after your first hint.");
      expect(supportSentence("both")).toBe("Part was there before your first hint. Part was written or changed after it.");
      expect(supportSentence("no_help_used")).toBe("No hint recorded for this.");
      expect(supportSentence("not_known")).toBeNull();
      expect(supportSentence("not_shown")).toBeNull();
   });
});
