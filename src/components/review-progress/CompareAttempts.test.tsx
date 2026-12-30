import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi, failure } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import type { AttemptComparisonOut, EvaluationResultOut } from "@/lib/practice-workspace/types";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { PracticeSessionContext } from "@/components/practice-workspace/practiceSession";
import { CompareAttempts } from "./CompareAttempts";

const API = "https://api.example.test";
const EARLIER = "11111111-1111-4111-8111-111111111111";
const LATER = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const MID = "66666666-6666-4666-8666-666666666666";
const EVALUATING = "77777777-7777-4777-8777-777777777777";
const ACTIVE = "99999999-9999-4999-8999-999999999999";
const ABANDONED = "88888888-8888-4888-8888-888888888888";
const FB1 = "44444444-4444-4444-8444-444444444444";
const FB2 = "55555555-5555-4555-8555-555555555555";

const assistance = { authored_hints: 1, model_nudges: 0, interviewer_replies: 1, stage_checks: 0, clarification_reveals: 0, adaptive_followups: 0 };
const reasoning = {
   states_choice: "present" as const,
   links_to_requirement_or_assumption: "present" as const,
   names_alternative: "partial" as const,
   states_trade_off_cost: "partial" as const,
   addresses_failure_or_operation: "not_applicable" as const,
   adapts_to_changed_constraint: "not_applicable" as const,
};

function evaluation(feedbackId: string, comment: string, dimensionName = "architecture", extraDimension = false): EvaluationResultOut {
   return {
      feedback_id: feedbackId,
      generation: 1,
      completeness: "complete",
      rubric_version: "synthetic-rubric-1",
      created_at: "2026-12-20T10:00:00Z",
      superseded: false,
      dimensions: [
         { dimension_id: "rubric-architecture", display_label: "Splitting the system", dimension: dimensionName, status: "assessed", level: "partly_shown", reasoning, evidence: [], support: "both", open_questions: [], comment },
         ...(extraDimension ? [{ dimension_id: "rubric-architecture-extra", display_label: "Splitting the edge cases", dimension: "architecture" as const, status: "assessed" as const, level: "partly_shown" as const, reasoning, evidence: [], support: "both" as const, open_questions: [], comment: `${comment} Extra` }] : []),
      ],
      overall: { strengths: [], next_steps: [] },
      ordered_next_steps: [],
      level_counts: { clearly_shown: 0, partly_shown: 1, not_yet_shown: 0, ambiguous: 0, unassessable: 0 },
      seniority_expectation: null,
      read_next: [],
      practice_next: [],
      assistance,
      evidence_provenance: { learner_sources: [], excluded_assistance_sources: [], excluded_non_evidence_sources: [], clarification_answers: [] },
      finished_over_time: false,
   };
}

function context(id: string, submitted: string, feedbackId: string): AttemptComparisonOut["earlier_attempt"] {
   return {
      id,
      content_id: "problem.synthetic-library-loan",
      problem_title: "Synthetic fixture problem: library loan service",
      category: "system_design",
      mode: "ai",
      practice_format: "guided",
      status: "evaluated",
      created_at: submitted,
      submitted_at: submitted,
      finished_over_time: false,
      final_evaluation: { feedback_id: feedbackId, generation: 1, completeness: "complete", created_at: submitted, assistance },
      self_review_updated_at: submitted,
   };
}

function comparison(): AttemptComparisonOut {
   return {
      schema: "in.practice-attempt-comparison/1",
      target_seniority: "senior",
      rubric_version: "synthetic-rubric-1",
      earlier_attempt: context(EARLIER, "2026-12-09T09:20:00Z", FB1),
      later_attempt: context(LATER, "2026-12-21T09:20:00Z", FB2),
      prior_exposure_recorded: true,
      skills: [
         {
            skill_label: "architecture",
            final_evaluation: { state: "not_comparable", reason: "evaluator_changed", counts: { stronger: 0, same: 0, weaker: 0, unclear: 0, not_comparable: 0 }, units: [] },
            self_review: { state: "stronger", reason: null, counts: { stronger: 1, same: 0, weaker: 0, unclear: 0, not_comparable: 0 }, units: [{ dimension_id: "rubric-architecture", display_label: "Splitting the system", earlier: { mark: "partly", present: true }, later: { mark: "met", present: true }, transition: "stronger" }] },
         },
      ],
   };
}

function setup(compareReply: unknown, compareStatus = 200, dimensionName = "architecture", extraDimension = false) {
   const api = createFakePracticeApi();
   const token = api.signIn("ada");
   const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
   api.script("get_attempt", () => failure("not_found", 404));
   api.script("list_attempts", () => ({
      status: 200,
      body: {
         items: [
            { id: EARLIER, content_id: "problem.synthetic-library-loan", mode: "ai", target_seniority: "senior", status: "evaluated", stages_done: 6, stages_total: 6, updated_at: "2026-12-09T09:20:00Z", submitted_at: "2026-12-09T09:20:00Z", rubric_version: "synthetic-rubric-1" },
            { id: LATER, content_id: "problem.synthetic-library-loan", mode: "ai", target_seniority: "senior", status: "evaluated", stages_done: 6, stages_total: 6, updated_at: "2026-12-21T09:20:00Z", submitted_at: "2026-12-21T09:20:00Z", rubric_version: "synthetic-rubric-1" },
            { id: OTHER, content_id: "problem.synthetic-library-loan", mode: "ai", target_seniority: "senior", status: "evaluated", stages_done: 6, stages_total: 6, updated_at: "2026-12-15T09:20:00Z", submitted_at: "2026-12-15T09:20:00Z", rubric_version: "synthetic-rubric-1" },
            { id: MID, content_id: "problem.synthetic-library-loan", mode: "ai", target_seniority: "mid", status: "evaluated", stages_done: 6, stages_total: 6, updated_at: "2026-12-12T09:20:00Z", submitted_at: "2026-12-12T09:20:00Z", rubric_version: "synthetic-rubric-1" },
            { id: EVALUATING, content_id: "problem.synthetic-library-loan", mode: "ai", target_seniority: "senior", status: "evaluating", stages_done: 6, stages_total: 6, updated_at: "2026-12-22T09:20:00Z", submitted_at: "2026-12-22T09:20:00Z", rubric_version: "synthetic-rubric-1" },
            { id: ACTIVE, content_id: "problem.synthetic-library-loan", mode: "ai", target_seniority: "senior", status: "active", stages_done: 2, stages_total: 6, updated_at: "2026-12-22T09:20:00Z", submitted_at: null, rubric_version: "synthetic-rubric-1" },
            { id: ABANDONED, content_id: "problem.synthetic-library-loan", mode: "ai", target_seniority: "senior", status: "abandoned", stages_done: 2, stages_total: 6, updated_at: "2026-12-23T09:20:00Z", submitted_at: null, rubric_version: "synthetic-rubric-1" },
         ],
         next_cursor: null,
      },
   }));
   api.script("get_attempt_comparison", () => ({ status: compareStatus, body: compareReply }));
   api.script("get_evaluation_generation", (request) => ({ status: 200, body: evaluation(request.path.includes(FB1) ? FB1 : FB2, request.path.includes(FB1) ? "Earlier feedback comment." : "Later feedback comment.", dimensionName, extraDimension) }));
   render(
      <PracticeSessionContext.Provider value={{ client, signal: new AbortController().signal, owner: "ada" }}>
         <CompareAttempts attemptId={EARLIER} otherAttemptId={LATER} />
      </PracticeSessionContext.Provider>
   );
   return { api };
}

describe("B1 compare attempts", () => {
   it("presents own review first with direction-neutral Changed wording and exact evidence warnings", async () => {
      setup(comparison());
      expect(await screen.findByRole("heading", { name: "Compare attempts" })).toBeTruthy();
      expect(await screen.findByText("Feedback, a reveal or your own review was recorded on this Problem before the later attempt. We cannot tell whether you read it.")).toBeTruthy();
      expect(screen.getAllByText("The way AI checks an attempt changed. Read each one on its own.").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Prior exposure recorded").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Changed").length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("tab", { name: "Written feedback" }));
      expect(await screen.findByText("Earlier feedback comment.")).toBeTruthy();
      expect(screen.getByText("Later feedback comment.")).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/stronger than|weaker than|readiness score|\d+%/i);
   });

   it("pairs written feedback by the pinned dimension id when the evaluator vocabulary changed", async () => {
      setup(comparison(), 200, "framing");
      fireEvent.click(await screen.findByRole("tab", { name: "Written feedback" }));
      expect(await screen.findByText("Earlier feedback comment.")).toBeTruthy();
      expect(screen.getByText("Later feedback comment.")).toBeTruthy();
   });

   it("keeps vocabulary-matching written feedback parts that have no self-review unit", async () => {
      setup(comparison(), 200, "architecture", true);
      fireEvent.click(await screen.findByRole("tab", { name: "Written feedback" }));
      expect(await screen.findByText("Earlier feedback comment. Extra")).toBeTruthy();
      expect(screen.getByText("Later feedback comment. Extra")).toBeTruthy();
   });

   it("uses the exact No mark yet wording for a missing own-review side", async () => {
      const value = comparison();
      value.skills[0].self_review!.units[0].earlier = { mark: null, present: false };
      setup(value);
      expect(await screen.findByText("No mark yet")).toBeTruthy();
      expect(screen.queryByText("Missing")).toBeNull();
   });

   it("uses two grouped attempt menus and routes either side's replacement", async () => {
      router.push.mockClear();
      setup(comparison());
      const earlier = await screen.findByLabelText("Earlier attempt");
      const later = await screen.findByLabelText("Later attempt");
      expect(document.querySelectorAll('optgroup[label="Can be compared"]')).toHaveLength(2);
      expect(document.querySelectorAll('optgroup[label="Other level or rubric"]')).toHaveLength(2);
      fireEvent.change(later, { target: { value: OTHER } });
      expect(router.push).toHaveBeenLastCalledWith(`/practice/attempts/${EARLIER}/compare/${OTHER}`);
      fireEvent.change(earlier, { target: { value: OTHER } });
      expect(router.push).toHaveBeenLastCalledWith(`/practice/attempts/${OTHER}/compare/${LATER}`);
      for (const select of [earlier, later]) {
         expect((select as HTMLSelectElement).querySelector(`option[value="${EVALUATING}"]`)).not.toBeNull();
         expect((select as HTMLSelectElement).querySelector(`option[value="${ACTIVE}"]`)).toBeNull();
         expect((select as HTMLSelectElement).querySelector(`option[value="${ABANDONED}"]`)).toBeNull();
      }
   });

   it("offers only finished attempts in the entry chooser and uses words rather than wire statuses", async () => {
      const api = createFakePracticeApi();
      const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const make = async (key: string) => {
         const created = await client.createAttempt({ content_id: "problem.llm-attribute-extraction-pipeline", mode: "self", target_seniority: "senior" }, key);
         if (created.status !== "ok") throw new Error("seed");
         return created.data.id;
      };
      const current = await make("compare-choice-a-0001");
      const finished = await make("compare-choice-b-0002");
      const abandoned = await make("compare-choice-c-0003");
      await make("compare-choice-d-0004");
      store.endAttempt(current, "submitted");
      store.endAttempt(finished, "ended_by_reveal");
      store.endAttempt(abandoned, "abandoned");
      render(
         <PracticeSessionContext.Provider value={{ client, signal: new AbortController().signal, owner: "ada" }}>
            <CompareAttempts attemptId={current} />
         </PracticeSessionContext.Provider>
      );
      expect(await screen.findByText("Choose another attempt of the same Problem.")).toBeTruthy();
      expect(screen.getByText("Ended by revealing the reference")).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/ended_by_reveal|evaluation_failed|abandoned|active/);
      expect(document.querySelectorAll(`a[href^="/practice/attempts/${current}/compare/"]`)).toHaveLength(1);
   });

   it("uses the approved one-attempt empty state", async () => {
      const api = createFakePracticeApi();
      installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const created = await client.createAttempt({ content_id: "problem.llm-attribute-extraction-pipeline", mode: "self", target_seniority: "senior" }, "compare-one-key-aaaa");
      if (created.status !== "ok") throw new Error("seed");
      render(
         <PracticeSessionContext.Provider value={{ client, signal: new AbortController().signal, owner: "ada" }}>
            <CompareAttempts attemptId={created.data.id} />
         </PracticeSessionContext.Provider>
      );
      expect(await screen.findByText("One attempt so far")).toBeTruthy();
      expect(screen.getByText("Practice this Problem again to see the two together.")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Practice again" }).getAttribute("href")).toBe("/practice");
   });

   it("shows exact refusal wording and does not arrange comments for a refused pair", async () => {
      setup({ detail: "practice_attempts_not_comparable", code: "practice_attempts_not_comparable", reasons: ["rubric_version_mismatch"] }, 409);
      expect(await screen.findByText("These were checked against different rubric versions, so they aren't compared side by side.")).toBeTruthy();
      expect(screen.queryByText("Earlier feedback comment.")).toBeNull();
      expect(screen.queryByText(/written feedback, kept separate/i)).toBeNull();
   });
});
