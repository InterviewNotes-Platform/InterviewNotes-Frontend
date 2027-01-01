import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import type { EvaluationResultOut, ReferenceOut } from "@/lib/practice-workspace/types";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

import { PracticeSessionContext } from "@/components/practice-workspace/practiceSession";
import { HelpUsedPanel } from "./HelpUsedPanel";

const API = "https://api.example.test";
const SD = "problem.llm-attribute-extraction-pipeline";
const reasoning = {
   states_choice: "present" as const,
   links_to_requirement_or_assumption: "present" as const,
   names_alternative: "partial" as const,
   states_trade_off_cost: "partial" as const,
   addresses_failure_or_operation: "not_applicable" as const,
   adapts_to_changed_constraint: "not_applicable" as const,
};

function evaluation(): EvaluationResultOut {
   return {
      feedback_id: "44444444-4444-4444-8444-444444444444",
      generation: 1,
      completeness: "complete",
      rubric_version: "synthetic-rubric-1",
      created_at: "2026-12-20T10:00:00Z",
      superseded: false,
      dimensions: [
         {
            dimension_id: "rubric-framing",
            display_label: "Scoping the ask",
            dimension: "framing",
            status: "assessed",
            level: "partly_shown",
            reasoning,
            evidence: [{ source_id: "stage:frame/restate_task", quote: "Synthetic learner evidence", alias: null, show_in_answer: null }],
            support: "both",
            open_questions: [],
            comment: "Synthetic feedback comment.",
         },
      ],
      overall: { strengths: [], next_steps: [] },
      ordered_next_steps: [],
      level_counts: { clearly_shown: 0, partly_shown: 1, not_yet_shown: 0, ambiguous: 0, unassessable: 0 },
      seniority_expectation: null,
      read_next: [],
      practice_next: [],
      assistance: { authored_hints: 1, model_nudges: 1, interviewer_replies: 0, stage_checks: 0, clarification_reveals: 0, adaptive_followups: 0 },
      evidence_provenance: { learner_sources: [], excluded_assistance_sources: [], excluded_non_evidence_sources: [], clarification_answers: [] },
      finished_over_time: false,
   };
}

const reference: ReferenceOut = {
   plan: "free",
   sections: [],
   rubric: [
      {
         dimension_id: "rubric-framing",
         title: "Scoping the ask",
         stage: "frame",
         bar: [],
         strong_evidence: [],
         weak_evidence: [],
         self_review: { dimension_id: "rubric-framing", mark: "partly", note: null, version: 1 },
      },
   ],
};

describe("B1 help used", () => {
   it("arranges written-feedback timing without repeating comments, evidence, own review or the AI level", async () => {
      const api = createFakePracticeApi();
      const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const created = await client.createAttempt({ content_id: SD, mode: "self", target_seniority: "senior" }, "help-key-aaaaaaaaaaaa");
      if (created.status !== "ok") throw new Error("seed");
      store.endAttempt(created.data.id, "submitted");
      const detailResult = await client.getAttempt(created.data.id);
      if (detailResult.status !== "ok") throw new Error("detail");
      api.script("get_evaluation_result", () => ({ status: 200, body: evaluation() }));
      render(
         <PracticeSessionContext.Provider value={{ client, signal: new AbortController().signal, owner: "ada" }}>
            <HelpUsedPanel detail={{ ...detailResult.data, mode: "ai" }} referenceLoad={{ kind: "ready", data: reference }} />
         </PracticeSessionContext.Provider>
      );
      expect((await screen.findAllByText("Scoping the ask"))[0]).toBeTruthy();
      expect(screen.getByText("Part was there before your first hint. Part was written or changed after it.")).toBeTruthy();
      expect(screen.queryByText("Synthetic feedback comment.")).toBeNull();
      expect(screen.queryByText("Synthetic learner evidence")).toBeNull();
      expect(screen.queryByRole("heading", { name: "Your own review" })).toBeNull();
      expect(screen.getByText("First hint")).toBeTruthy();
      expect(screen.getByText("1 authored hint, 1 model nudge")).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Compare attempts" })).toBeNull();
      expect(document.body.textContent).not.toMatch(/partly shown|clearly shown|not yet shown/i);
      expect(document.body.textContent).not.toMatch(/readiness score|\d+%/i);
   });


   it("reads again when a retry replaces the written feedback", async () => {
      const api = createFakePracticeApi();
      const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const created = await client.createAttempt({ content_id: SD, mode: "self", target_seniority: "senior" }, "help-key-cccccccccccc");
      if (created.status !== "ok") throw new Error("seed");
      store.endAttempt(created.data.id, "submitted");
      const detailResult = await client.getAttempt(created.data.id);
      if (detailResult.status !== "ok") throw new Error("detail");
      let current = evaluation();
      api.script("get_evaluation_result", () => ({ status: 200, body: current }));
      const state = (feedbackId: string, updatedAt: string) => ({
         state: "completed" as const,
         completeness: "complete" as const,
         feedback_id: feedbackId,
         error_code: null,
         retry: { allowed: false, remaining: 0 },
         poll_after_seconds: null,
         updated_at: updatedAt,
      });
      const firstDetail = { ...detailResult.data, mode: "ai" as const, evaluation: state("44444444-4444-4444-8444-444444444444", "2026-12-20T10:00:00Z") };
      const view = (detail: typeof firstDetail) => (
         <PracticeSessionContext.Provider value={{ client, signal: new AbortController().signal, owner: "ada" }}>
            <HelpUsedPanel detail={detail} referenceLoad={{ kind: "ready", data: reference }} />
         </PracticeSessionContext.Provider>
      );
      const { rerender } = render(view(firstDetail));
      expect(await screen.findByText("Part was there before your first hint. Part was written or changed after it.")).toBeTruthy();
      current = { ...evaluation(), dimensions: [{ ...evaluation().dimensions[0], support: "after_help" }] };
      rerender(view({ ...firstDetail, evaluation: state("55555555-5555-4555-8555-555555555555", "2026-12-20T11:00:00Z") }));
      expect(await screen.findByText("This was written or changed after your first hint.")).toBeTruthy();
      expect(screen.queryByText("Part was there before your first hint. Part was written or changed after it.")).toBeNull();
   });

   it("renders nothing on a self-reviewed attempt with no written feedback", async () => {
      const api = createFakePracticeApi();
      const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const created = await client.createAttempt({ content_id: SD, mode: "self", target_seniority: "senior" }, "help-key-bbbbbbbbbbbb");
      if (created.status !== "ok") throw new Error("seed");
      store.endAttempt(created.data.id, "submitted");
      const detailResult = await client.getAttempt(created.data.id);
      if (detailResult.status !== "ok") throw new Error("detail");
      const { container } = render(
         <PracticeSessionContext.Provider value={{ client, signal: new AbortController().signal, owner: "ada" }}>
            <HelpUsedPanel detail={detailResult.data} referenceLoad={{ kind: "ready", data: reference }} />
         </PracticeSessionContext.Provider>
      );
      expect(container.firstChild).toBeNull();
      expect(api.requests.filter((request) => request.route === "get_evaluation_result")).toHaveLength(0);
   });

});
