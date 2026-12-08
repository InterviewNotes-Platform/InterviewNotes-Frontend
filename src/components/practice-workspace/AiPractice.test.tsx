import type { ComponentProps } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDiagram } from "@/lib/practice-graph/fakeDiagram";
import { PRACTICE_AI_TERMS_VERSION, PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts, type FakeAttemptsOptions } from "@/lib/practice-workspace/fakeAttempts";
import type { EvaluationOut } from "@/lib/practice-workspace/types";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
vi.mock("@/components/practice-graph/DiagramEditorLoader", async () => {
   const { createElement } = await import("react");
   return { DiagramEditorLoader: () => createElement("div", { "data-diagram-stub": "true" }) };
});

import { AttemptRoute } from "./AttemptRoute";
import { PracticeEntry } from "./PracticeEntry";
import { PracticeGate } from "./PracticeGate";

const API = "https://api.example.test";
const CONTENT = "problem.llm-attribute-extraction-pipeline";
const AI_OPTIONS = {
   available: true,
   consentRequiredVersion: PRACTICE_AI_TERMS_VERSION,
   consentAccepted: true,
} as const;

type AiOptions = NonNullable<FakeAttemptsOptions["ai"]>;

function apiRig(ai: Partial<AiOptions> = {}) {
   const api = createFakePracticeApi();
   const store = installFakeAttempts(api, {
      consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true },
      ai: { ...AI_OPTIONS, ...ai },
   });
   installFakeDiagram(api, store);
   const token = api.signIn("ada");
   return { api, store, token };
}

async function seedAi(ai: Partial<AiOptions> = {}) {
   const rig = apiRig(ai);
   const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => rig.token, fetch: rig.api.fetch });
   const created = await client.createAttempt({ content_id: CONTENT, mode: "ai", target_seniority: "senior" }, "ai-seed-key-aaaaaaaa");
   if (created.status !== "ok") throw new Error(`seed failed: ${created.status}`);
   return { ...rig, id: created.data.id };
}

function renderAttempt(rig: Awaited<ReturnType<typeof seedAi>>) {
   return render(
      <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => rig.token} fetch={rig.api.fetch}>
         <AttemptRoute attemptId={rig.id} />
      </PracticeGate>
   );
}

async function settle() {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
   });
}

beforeEach(() => {
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
   push.mockReset();
});
afterEach(() => {
   vi.useRealTimers();
   vi.unstubAllEnvs();
});

describe("starting an AI-guided attempt", () => {
   it("offers AI-guided practice only when capability says it is available, and creates the chosen mode", async () => {
      const { api, store, token } = apiRig();
      render(<PracticeEntry contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: "Practise this Problem" }));
      fireEvent.click(screen.getByRole("button", { name: /AI-guided/ }));
      fireEvent.click(screen.getByRole("button", { name: "Start practice" }));
      await settle();
      await settle();
      expect(store.calls("create_attempt")[0].body).toMatchObject({ mode: "ai" });
      expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/practice\/attempts\//));
   });

   it("hides the AI style choice when capability says AI is unavailable", async () => {
      const { api, token } = apiRig({ available: false });
      render(<PracticeEntry contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: "Practise this Problem" }));
      expect(screen.queryByRole("button", { name: /AI-guided/ })).not.toBeInTheDocument();
   });

   it("asks for the current practice-ai consent before creating the attempt", async () => {
      const { api, store, token } = apiRig({ consentAccepted: false });
      render(<PracticeEntry contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: "Practise this Problem" }));
      fireEvent.click(screen.getByRole("button", { name: /AI-guided/ }));
      fireEvent.click(screen.getByRole("button", { name: "Start practice" }));
      expect(await screen.findByText("Before AI-guided practice")).toBeInTheDocument();
      expect(screen.getByText(new RegExp(PRACTICE_AI_TERMS_VERSION))).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Accept and start" }));
      await settle();
      await settle();
      expect(store.calls("post_consent")[0].body).toEqual({ document_id: "practice-ai", document_version: PRACTICE_AI_TERMS_VERSION });
      expect(store.calls("create_attempt")[0].body).toMatchObject({ mode: "ai" });
   });

   it.each([
      ["ai_busy", "at capacity", "AI capacity is limited"],
      ["ai_quota_exhausted", "allowance", "AI practice allowance"],
      ["ai_unavailable", "unavailable", "not available right now"],
   ] as const)("shows the %s refusal without an upgrade prompt", async (code, _name, expected) => {
      const { api, token } = apiRig();
      api.script("create_attempt", { status: code === "ai_unavailable" ? 503 : 429, body: { detail: "refused", code, ...(code === "ai_quota_exhausted" ? { window: "week", resets_at: "2026-11-30T00:00:00Z" } : {}) } });
      render(<PracticeEntry contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: "Practise this Problem" }));
      fireEvent.click(screen.getByRole("button", { name: /AI-guided/ }));
      fireEvent.click(screen.getByRole("button", { name: "Start practice" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(expected);
      if (code === "ai_quota_exhausted") expect(screen.getByRole("alert").textContent).toMatch(/weekly AI practice allowance.*resets.*Self-guided practice continues/);
      expect(screen.getByRole("dialog").textContent).not.toMatch(/upgrade|premium/i);
   });
});

describe("the active AI interviewer", () => {
   it("sends a learner turn and shows the interviewer reply, stage check and nudge", async () => {
      const rig = await seedAi();
      renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "I would first ask who owns the result." } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/Synthetic interviewer/)).toBeInTheDocument();
      expect(rig.store.transcript(rig.id).map((entry) => entry.speaker)).toEqual(["learner", "interviewer"]);

      fireEvent.click(screen.getByRole("button", { name: "Check this stage" }));
      expect(await screen.findByText("Synthetic stage summary for the typed fake.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Nudge me" }));
      expect(await screen.findByText(/Synthetic nudge/)).toBeInTheDocument();
      expect(rig.store.calls("stage_turn")).toHaveLength(1);
      expect(rig.store.calls("stage_check")).toHaveLength(1);
      expect(rig.store.calls("stage_hint")).toHaveLength(1);
   });

   it.each([
      [{ code: "ai_busy", status: 429, members: { retry_after_seconds: 3 } }, "AI capacity is limited"],
      [{ code: "ai_quota_exhausted", status: 429, members: { window: "attempt" } }, "allowance"],
      [{ code: "ai_unavailable", status: 503 }, "unavailable"],
   ] as const)("shows %s as an honest interviewer state, never an upgrade prompt", async (forced, expected) => {
      const rig = await seedAi();
      renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      rig.store.setAiFailure(forced);
      fireEvent.click(screen.getByRole("button", { name: "Nudge me" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(expected);
      if (forced.code === "ai_quota_exhausted") expect(screen.getByRole("alert").textContent).toMatch(/attempt's AI practice allowance.*self-guided tools remain available/);
      expect(screen.getByRole("alert").textContent).not.toMatch(/upgrade|premium/i);
   });

   it("reuses an unknown turn operation and uses a new key only after a settled refusal", async () => {
      const rig = await seedAi();
      renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      const nudge = () => screen.getByRole("button", { name: "Nudge me" });
      rig.api.failNext("network");
      fireEvent.click(nudge());
      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(rig.store.calls("stage_hint")).toHaveLength(2));
      expect(rig.store.calls("stage_hint")[0].headers["Idempotency-Key"]).toBe(rig.store.calls("stage_hint")[1].headers["Idempotency-Key"]);

      rig.store.setAiFailure({ code: "ai_busy", status: 429 });
      fireEvent.click(nudge());
      expect(await screen.findByText(/AI capacity is limited/)).toBeInTheDocument();
      rig.store.setAiFailure(null);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(rig.store.calls("stage_hint")).toHaveLength(4));
      expect(rig.store.calls("stage_hint")[2].headers["Idempotency-Key"]).not.toBe(rig.store.calls("stage_hint")[3].headers["Idempotency-Key"]);
   });

   it("says current consent is required after consent is withdrawn", async () => {
      const rig = await seedAi();
      renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      rig.store.setAiConsent({ requiredVersion: PRACTICE_AI_TERMS_VERSION, accepted: false, withdrawn: true });
      fireEvent.click(screen.getByRole("button", { name: "Check this stage" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("current consent");
   });
});

function evaluation(state: EvaluationOut["state"], partial = false): EvaluationOut {
   return {
      state,
      completeness: state === "completed" ? (partial ? "partial" : "complete") : null,
      feedback_id: state === "completed" ? "60000000-0000-4000-8000-000000000001" : null,
      error_code: state === "failed" ? "ai_unavailable" : null,
      retry: { allowed: state === "failed" || partial, remaining: 2 },
      poll_after_seconds: state === "queued" || state === "running" ? 1 : null,
      updated_at: "2026-11-26T00:00:00Z",
   };
}

describe("submitting and the evaluation lifecycle", () => {
   it("submits to evaluating, polls, and reloads the completed review", async () => {
      const rig = await seedAi();
      renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      fireEvent.click(await screen.findByRole("button", { name: "Submit attempt" }));
      expect(await screen.findByText("Evaluating your submission")).toBeInTheDocument();
      expect(rig.store.records.get(rig.id)!.attempt.status).toBe("evaluating");
      expect(rig.store.calls("submit_attempt")[0].headers["Idempotency-Key"]).toBeTruthy();

      await waitFor(() => expect(screen.getByText("Evaluation complete")).toBeInTheDocument(), { timeout: 6000 });
      expect(rig.store.records.get(rig.id)!.attempt.status).toBe("evaluated");
   });

   it("retries a failed evaluation with one idempotent operation", async () => {
      const rig = await seedAi({ evaluation: "failed" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluation_failed";
      record.attempt.evaluation = evaluation("failed");
      renderAttempt(rig);
      fireEvent.click(await screen.findByRole("button", { name: /Retry evaluation/ }));
      expect(await screen.findByText("Evaluating your submission")).toBeInTheDocument();
      expect(record.attempt.status).toBe("evaluating");
      expect(rig.store.calls("retry_evaluation")).toHaveLength(1);
      expect(rig.store.calls("retry_evaluation")[0].headers["Idempotency-Key"]).toBeTruthy();
   });

   it("reuses one idempotency key when a retry's outcome is unknown", async () => {
      const rig = await seedAi({ evaluation: "failed" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluation_failed";
      record.attempt.evaluation = evaluation("failed");
      renderAttempt(rig);
      const retry = await screen.findByRole("button", { name: /Retry evaluation/ });
      rig.api.failNext("network");
      fireEvent.click(retry);
      expect(await screen.findByText(/We could not confirm that request/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Retry evaluation/ }));
      await waitFor(() => expect(rig.store.calls("retry_evaluation")).toHaveLength(2));
      expect(rig.store.calls("retry_evaluation")[0].headers["Idempotency-Key"]).toBe(rig.store.calls("retry_evaluation")[1].headers["Idempotency-Key"]);
      expect(record.attempt.evaluation?.state).toBe("queued");
   });

   it("offers retry for a partial evaluation without inventing a result body", async () => {
      const rig = await seedAi();
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed", true);
      renderAttempt(rig);
      fireEvent.click(await screen.findByRole("button", { name: /Retry evaluation/ }));
      expect(await screen.findByText("Evaluating your submission")).toBeInTheDocument();
      expect(screen.queryByText(/score|grade|rating/i)).not.toBeInTheDocument();
   });

   it("closes a failed evaluation without deleting or reopening the submission", async () => {
      const rig = await seedAi({ evaluation: "failed" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluation_failed";
      record.attempt.evaluation = evaluation("failed");
      renderAttempt(rig);
      fireEvent.click(await screen.findByRole("button", { name: "Close without evaluation" }));
      expect(await screen.findByText("Evaluation closed")).toBeInTheDocument();
      expect(record.attempt.status).toBe("submitted");
      expect(record.attempt.evaluation_waived).toBe(true);
   });
});
