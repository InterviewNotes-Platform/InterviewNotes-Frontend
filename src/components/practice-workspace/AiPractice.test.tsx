import type { ComponentProps, ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDiagram } from "@/lib/practice-graph/fakeDiagram";
import { PRACTICE_AI_TERMS_VERSION, PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { writeAiResume } from "@/lib/practice-workspace/aiResume";
import { createFakePracticeApi, failure } from "@/lib/practice-workspace/fakeApi";
import { FAKE_PROBLEMS, installFakeAttempts, type FakeAttemptsOptions } from "@/lib/practice-workspace/fakeAttempts";
import type { EvaluationOut } from "@/lib/practice-workspace/types";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
// The canvas view (React Flow) is stubbed at the editor module; the margin under it is the production one,
// and the loader is swapped for the synchronous board because next/dynamic never resolves outside the Next runtime.
vi.mock("@/components/practice-graph/DiagramEditor", async () => {
   const { createElement } = await import("react");
   return {
      DiagramEditorView: (props: { canvasOverlay?: ReactNode }) => createElement("div", null, props.canvasOverlay, createElement("div", { "data-diagram-stub": "true" })),
      default: () => null,
   };
});
vi.mock("@/components/practice-workspace/MarginBoardLoader", async () => {
   const { MarginBoard } = await import("@/components/practice-workspace/MarginBoard");
   return { MarginBoardLoader: MarginBoard };
});

import { AttemptRoute } from "./AttemptRoute";
import { PracticeCard } from "./PracticeCard";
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
   // The fake service's capability answer carries the offered seniorities like the real backend, so the
   // harness's Problem targets the one seniority these tests render, exactly as reader and server agree in production.
   const problems = { ...FAKE_PROBLEMS, [CONTENT]: { ...FAKE_PROBLEMS[CONTENT], seniorities: ["senior"] as typeof FAKE_PROBLEMS[typeof CONTENT]["seniorities"] } };
   const store = installFakeAttempts(api, {
      problems,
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

async function seedAiInterview(timeLimitMinutes = 45) {
   const rig = apiRig();
   const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => rig.token, fetch: rig.api.fetch });
   const created = await client.createAttempt(
      { content_id: CONTENT, mode: "ai", target_seniority: "senior", practice_format: "interview", time_limit_minutes: timeLimitMinutes },
      "ai-interview-seed-key-aaaa"
   );
   if (created.status !== "ok") throw new Error(`seed failed: ${created.status}`);
   return { ...rig, id: created.data.id };
}

async function renderAttempt(rig: Awaited<ReturnType<typeof seedAi>>, options: { openAi?: boolean } = {}) {
   const view = render(
      <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => rig.token} fetch={rig.api.fetch}>
         <AttemptRoute attemptId={rig.id} />
      </PracticeGate>
   );
   if (rig.store.records.get(rig.id)?.attempt.status === "active") {
      const open = await screen.findByRole("button", { name: "Check board (AI)" });
      if (options.openAi ?? true) fireEvent.click(open);
   }
   return view;
}

/** Click Start the way a reader can: the card honestly refuses the click until the active-attempt read and the
    level choice resolve (aria-disabled), so a driver that clicks earlier races the product's correct no-op
    (integrator 8119242048: 5 of 14 parallel runs lost the click before the wait, 0 of 42 with it). */
async function clickStart(name: string | RegExp = "Start practice") {
   const button = await screen.findByRole("button", { name });
   await vi.waitFor(() => expect(button).not.toHaveAttribute("aria-disabled", "true"), { timeout: 15000 });
   fireEvent.click(button);
}

async function settle() {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
   });
}

beforeEach(() => {
   window.sessionStorage.clear();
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
      render(<PracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: /AI-guided/ }));
      // The card honestly refuses the click until the active-attempt read and the level choice have resolved
      // (aria-disabled); a click that lands earlier is a correct no-op, and the old pin raced exactly that —
      // which is why the chain sometimes never began at all, on dev as much as here. Wait for the control the
      // card itself offers, then click: the invariant below is unchanged.
      await clickStart();
      await settle();
      await settle();
      // The click chain is several asynchronous reads deep; under suite parallelism two ticks are not
      // always enough, and under full validation parallelism even one second is not always enough (the
      // chain measured 1.25 s in the 48f93bf validation round). Since RD-1 the card also reads the attempt
      // list and the active attempt for the shared entry report: same event loop, more macrotasks, so the
      // loaded-machine chain now occasionally exceeds five seconds (the 423d1ae round passed where the
      // byte-identical-but-one bcd3fcb round did not). Await the invariant itself with a timeout sized for
      // the loaded machine rather than a fixed number of ticks — the assertion itself is unchanged.
      await vi.waitFor(
         () => {
            expect(store.calls("create_attempt")[0]?.body).toMatchObject({ mode: "ai" });
         },
         { timeout: 15000 },
      );
      expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/practice\/attempts\//));
   });

   it("hides the AI style choice when capability says AI is unavailable", async () => {
      const { api, token } = apiRig({ available: false });
      render(<PracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      await screen.findByRole("button", { name: "Start practice" });
      expect(screen.getByText("Practice style")).toBeInTheDocument();
      expect(screen.getByRole("group", { name: "Choose self-guided practice" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Self-guided/ })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /AI-guided/ })).not.toBeInTheDocument();
   });

   it("asks for the current practice-ai consent before creating the attempt", async () => {
      const { api, store, token } = apiRig({ consentAccepted: false });
      render(<PracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: /AI-guided/ }));
      await clickStart();
      expect(await screen.findByText("Before AI-guided practice")).toBeInTheDocument();
      expect(screen.getByText(new RegExp(PRACTICE_AI_TERMS_VERSION))).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Read the AI practice terms/ })).toHaveAttribute("href", "/privacy/practice/ai");
      fireEvent.click(screen.getByRole("button", { name: "Accept and start" }));
      await settle();
      await settle();
      await vi.waitFor(() => {
         expect(store.calls("post_consent")[0]?.body).toEqual({ document_id: "practice-ai", document_version: PRACTICE_AI_TERMS_VERSION });
         expect(store.calls("create_attempt")[0]?.body).toMatchObject({ mode: "ai" });
      });
   });

   it.each([null, "draft-1"] as const)("fails closed when the server requires %s for practice-ai", async (requiredVersion) => {
      const { api, store, token } = apiRig({ consentAccepted: false, consentRequiredVersion: requiredVersion });
      render(<PracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: /AI-guided/ }));
      await clickStart();
      expect(await screen.findByRole("alert")).toHaveTextContent("AI-guided practice is not available right now");
      expect(store.calls("post_consent").filter((request) => (request.body as { document_id?: string }).document_id === "practice-ai")).toHaveLength(0);
      expect(store.calls("create_attempt")).toHaveLength(0);
   });

   it.each([
      ["ai_busy", "at capacity", "AI capacity is limited"],
      ["ai_quota_exhausted", "allowance", "AI practice allowance"],
      ["ai_unavailable", "unavailable", "not available right now"],
   ] as const)("shows the %s refusal without an upgrade prompt", async (code, _name, expected) => {
      const { api, token } = apiRig();
      api.script("create_attempt", { status: code === "ai_unavailable" ? 503 : 429, body: { detail: "refused", code, ...(code === "ai_quota_exhausted" ? { window: "week", resets_at: "2026-11-30T00:00:00Z" } : {}) } });
      render(<PracticeCard contentId={CONTENT} apiUrl={API} seniorities={["senior"]} owner="ada" getAccessToken={async () => token} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: /AI-guided/ }));
      await clickStart();
      expect(await screen.findByRole("alert")).toHaveTextContent(expected);
      if (code === "ai_quota_exhausted") expect(screen.getByRole("alert").textContent).toMatch(/weekly AI practice allowance.*resets.*Self-guided practice continues/);
      expect(screen.getByRole("alert").closest("section")?.textContent).not.toMatch(/upgrade|premium/i);
   });
});

describe("the active AI interviewer", () => {
   it("keeps AI secondary until it is opened, without losing a draft while hidden", async () => {
      const rig = await seedAi();
      await renderAttempt(rig, { openAi: false });
      expect(screen.queryByRole("textbox", { name: "Your answer or question" })).not.toBeInTheDocument();
      const open = screen.getByRole("button", { name: "Check board (AI)" });
      expect(open).toHaveAttribute("aria-expanded", "false");
      open.focus();
      fireEvent.click(open);
      expect(open).toHaveFocus();
      expect(screen.getByRole("button", { name: "Hide AI" })).toBe(open);
      const box = await screen.findByRole("textbox", { name: "Your answer or question" });
      fireEvent.change(box, { target: { value: "A draft while the board stays primary" } });
      fireEvent.click(screen.getByRole("button", { name: "Hide AI" }));
      expect(screen.queryByRole("textbox", { name: "Your answer or question" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Check board (AI)" }));
      expect(((await screen.findByRole("textbox", { name: "Your answer or question" })) as HTMLTextAreaElement).value).toBe("A draft while the board stays primary");
   });

   it("fits the collapsed AI control to its trigger and constrains the open panel without clipping trigger focus", async () => {
      const rig = await seedAi();
      await renderAttempt(rig, { openAi: false });
      const open = screen.getByRole("button", { name: "Check board (AI)" });
      const overlay = open.parentElement as HTMLElement;
      expect(overlay).toHaveClass("z-20", "w-fit", "max-h-[calc(100%_-_1.5rem)]");
      expect(overlay).not.toHaveClass("z-40");
      expect(overlay).not.toHaveClass("overflow-hidden");
      expect(open).toHaveClass("shrink-0");
      fireEvent.click(open);
      expect(overlay).toHaveClass("w-[min(26rem,calc(100%_-_1.5rem))]");
      const panel = document.getElementById("ai-critique-panel") as HTMLElement;
      expect(panel).toHaveClass("flex", "min-h-0", "flex-col", "overflow-hidden");
      expect(panel.lastElementChild).toHaveClass("min-h-0", "flex-1", "overflow-y-auto");
   });

   it("sends a learner turn and shows the interviewer reply, stage check and nudge", async () => {
      const rig = await seedAi();
      await renderAttempt(rig);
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
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      rig.store.setAiFailure(forced);
      fireEvent.click(screen.getByRole("button", { name: "Nudge me" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(expected);
      if (forced.code === "ai_quota_exhausted") expect(screen.getByRole("alert").textContent).toMatch(/attempt's AI practice allowance.*self-guided tools remain available/);
      expect(screen.getByRole("alert").textContent).not.toMatch(/upgrade|premium/i);
   });

   it("keeps the conversation and each stage's draft while the design view or stage changes", async () => {
      const rig = await seedAi();
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "A frame draft" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/Synthetic interviewer/)).toBeInTheDocument();
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Unsent frame thought" } });

      fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "design" } });
      expect(await screen.findByRole("heading", { level: 1, name: "Design" })).toBeInTheDocument();
      expect(screen.getByText(/Synthetic interviewer/)).toBeInTheDocument();
      expect((screen.getByRole("textbox", { name: "Your answer or question" }) as HTMLTextAreaElement).value).toBe("");

      fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "follow_ups" } });
      expect(screen.getByText(/Synthetic interviewer/)).toBeInTheDocument();
      expect(screen.getAllByRole("heading", { name: "AI interviewer" })).toHaveLength(1);

      fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "frame" } });
      expect((screen.getByRole("textbox", { name: "Your answer or question" }) as HTMLTextAreaElement).value).toBe("Unsent frame thought");
      expect(screen.getByText(/Synthetic interviewer/)).toBeInTheDocument();
   });

   it("reuses an unknown turn operation and uses a new key only after a settled refusal", async () => {
      const rig = await seedAi();
      await renderAttempt(rig);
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

   it("keeps other actions from releasing an unknown turn, then retries the original body with its key", async () => {
      const rig = await seedAi();
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Original answer" } });
      rig.api.failNext("network");
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Your answer or question" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Check this stage" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Nudge me" })).toBeDisabled();
      fireEvent.click(screen.getByRole("button", { name: "Nudge me" }));
      expect(rig.store.calls("stage_hint")).toHaveLength(0);

      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(rig.store.calls("stage_turn")).toHaveLength(2));
      const [first, second] = rig.store.calls("stage_turn");
      expect(second.headers["Idempotency-Key"]).toBe(first.headers["Idempotency-Key"]);
      expect(second.body).toEqual({ text: "Original answer" });
      expect(await screen.findByText("Original answer")).toBeInTheDocument();
   });

   it("pins an unknown turn retry to the stage where the turn started", async () => {
      const rig = await seedAi();
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Frame answer" } });
      rig.api.failNext("network");
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "design" } });
      expect(await screen.findByText(/Return to that stage/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("Stage"), { target: { value: "frame" } });
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(rig.store.calls("stage_turn")).toHaveLength(2));
      expect(rig.store.calls("stage_turn").map((request) => request.path)).toEqual([
         expect.stringContaining("/stages/frame/turn"),
         expect.stringContaining("/stages/frame/turn"),
      ]);
      expect(rig.store.calls("stage_turn").some((request) => request.path.includes("/stages/design/turn"))).toBe(false);
   });

   it("reuses the original key after the server says that turn is still in progress", async () => {
      const rig = await seedAi();
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Still running" } });
      rig.store.setAiFailure({ code: "request_in_progress", status: 409, members: { retry_after_seconds: 2 } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/still being processed/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(rig.store.calls("stage_turn")).toHaveLength(2));
      const [first, second] = rig.store.calls("stage_turn");
      expect(second.headers["Idempotency-Key"]).toBe(first.headers["Idempotency-Key"]);
      expect(second.body).toEqual({ text: "Still running" });
   });


   it("rehydrates the server transcript after a reload without repeating the turn", async () => {
      const rig = await seedAi();
      const first = await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "A reload-safe answer" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/Synthetic interviewer/)).toBeInTheDocument();
      first.unmount();

      await renderAttempt(rig);
      expect(await screen.findByText("A reload-safe answer")).toBeInTheDocument();
      expect(screen.getByText(/Synthetic interviewer/)).toBeInTheDocument();
      expect(rig.store.calls("stage_turn")).toHaveLength(1);
   });

   it("clears a recovered draft when the transcript shows that turn landed", async () => {
      const rig = await seedAi();
      const startedAt = new Date().toISOString();
      writeAiResume("ada", rig.id, {
         drafts: { frame: "  Recovered answer\n" },
         operations: {
            turn: {
               idempotency_key: "landed-key-aaaaaaaa",
               position: "frame",
               body: { text: "Recovered answer" },
               started_at: startedAt,
            },
         },
      });
      rig.api.script("get_transcript", () => ({
         status: 200,
         body: {
            events: [
               {
                  event_id: "landed-turn-event",
                  seq: 1,
                  position: "frame",
                  kind: "learner",
                  text: "Recovered answer",
                  created_at: new Date(Date.parse(startedAt) + 1000).toISOString(),
                  interviewer: null,
                  check: null,
               },
            ],
            pending: [],
         },
      }));

      await renderAttempt(rig);

      await waitFor(() => expect((screen.getByRole("textbox", { name: "Your answer or question" }) as HTMLTextAreaElement).value).toBe(""));
      expect(screen.getByText("Recovered answer")).toBeInTheDocument();
      expect(window.sessionStorage.length).toBe(0);
      expect(rig.store.calls("stage_turn")).toHaveLength(0);
   });

   it("pages the whole server transcript during rehydration", async () => {
      const rig = await seedAi();
      const createdAt = new Date().toISOString();
      const all = Array.from({ length: 201 }, (_, index) => ({
         event_id: `paged-${index + 1}`,
         seq: index + 1,
         position: "frame",
         kind: "learner",
         text: `paged answer ${index + 1}`,
         created_at: createdAt,
         interviewer: null,
         check: null,
      }));
      rig.api.script("get_transcript", (request) => {
         const after = Number(request.query.after_seq ?? "0");
         return { status: 200, body: { events: all.filter((event) => event.seq > after).slice(0, 200), pending: [] } };
      });

      await renderAttempt(rig);

      expect(await screen.findByText("paged answer 201")).toBeInTheDocument();
      expect(rig.store.calls("get_transcript")).toHaveLength(2);
      expect(rig.store.calls("get_transcript")[1].query.after_seq).toBe("200");
   });

   it("retries transcript hydration even when no operation was stored", async () => {
      const rig = await seedAi();
      let calls = 0;
      rig.api.script("get_transcript", () => {
         calls += 1;
         if (calls === 1) return { status: 503, body: { detail: "synthetic outage", code: "ai_unavailable" } };
         return {
            status: 200,
            body: {
               events: [
                  {
                     event_id: "hydrated-turn-event",
                     seq: 1,
                     position: "frame",
                     kind: "learner",
                     text: "Server answer",
                     created_at: new Date().toISOString(),
                     interviewer: null,
                     check: null,
                  },
               ],
               pending: [],
            },
         };
      });

      await renderAttempt(rig);

      fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Server answer")).toBeInTheDocument();
      expect(screen.queryByText(/saved interview transcript could not be loaded/)).not.toBeInTheDocument();
   });

   it("restores an unresolved turn's draft, stage, body and key after a reload", async () => {
      const rig = await seedAi();
      const first = await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Recovered answer" } });
      rig.api.failNext("network");
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();
      expect(rig.store.calls("stage_turn")).toHaveLength(1);
      first.unmount();

      await renderAttempt(rig);
      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();
      expect((screen.getByRole("textbox", { name: "Your answer or question" }) as HTMLTextAreaElement).value).toBe("Recovered answer");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(rig.store.calls("stage_turn")).toHaveLength(2));
      const [firstCall, retry] = rig.store.calls("stage_turn");
      expect(retry.headers["Idempotency-Key"]).toBe(firstCall.headers["Idempotency-Key"]);
      expect(retry.body).toEqual({ text: "Recovered answer" });
      expect(await screen.findByText("Recovered answer")).toBeInTheDocument();
      expect(window.sessionStorage.length).toBe(0);
   });


   it("locks a restored unresolved operation until the transcript answers", async () => {
      const rig = await seedAi();
      writeAiResume("ada", rig.id, {
         drafts: { frame: "Recovered answer" },
         operations: {
            turn: {
               idempotency_key: "restored-key-aaaaaaaa",
               position: "frame",
               body: { text: "Recovered answer" },
               started_at: new Date().toISOString(),
            },
         },
      });
      let releaseTranscript: () => void = () => undefined;
      const hold = new Promise<void>((resolve) => {
         releaseTranscript = resolve;
      });
      const delayedFetch: typeof fetch = async (input, init) => {
         const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
         if (url.includes("/transcript")) await hold;
         return rig.api.fetch(input, init);
      };
      render(
         <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => rig.token} fetch={delayedFetch}>
            <AttemptRoute attemptId={rig.id} />
         </PracticeGate>
      );
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(await screen.findByRole("button", { name: "Check board (AI)" }));

      expect(screen.getByRole("button", { name: "Send" })).toHaveProperty("disabled", true);
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(rig.store.calls("stage_turn")).toHaveLength(0);

      releaseTranscript();
      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(rig.store.calls("stage_turn")).toHaveLength(1));
      expect(rig.store.calls("stage_turn")[0].headers["Idempotency-Key"]).toBe("restored-key-aaaaaaaa");
   });

   it("releases a restored operation when the transcript later shows it landed", async () => {
      const rig = await seedAi();
      const startedAt = new Date().toISOString();
      writeAiResume("ada", rig.id, {
         drafts: { frame: "Recovered answer" },
         operations: {
            turn: {
               idempotency_key: "restored-key-bbbbbbbb",
               position: "frame",
               body: { text: "Recovered answer" },
               started_at: startedAt,
            },
         },
      });
      let calls = 0;
      rig.api.script("get_transcript", () => {
         calls += 1;
         if (calls === 1) {
            return {
               status: 200,
               body: { events: [], pending: [{ position: "frame", kind: "interviewer_turn", started_at: startedAt }] },
            };
         }
         return {
            status: 200,
            body: {
               events: [
                  {
                     event_id: "restored-landed-event",
                     seq: 1,
                     position: "frame",
                     kind: "learner",
                     text: "Recovered answer",
                     created_at: new Date(Date.parse(startedAt) + 1000).toISOString(),
                     interviewer: null,
                     check: null,
                  },
               ],
               pending: [],
            },
         };
      });

      await renderAttempt(rig);

      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();
      expect(await screen.findByText("Recovered answer", {}, { timeout: 5000 })).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByText(/could not confirm that the AI/)).not.toBeInTheDocument(), { timeout: 5000 });
      expect(screen.getByRole("button", { name: "Nudge me" })).toHaveProperty("disabled", false);
      expect(window.sessionStorage.length).toBe(0);
      expect(rig.store.calls("stage_turn")).toHaveLength(0);
   }, 8000);

   it("restores an unsent draft after a reload and clears it when the owner signs out", async () => {
      const rig = await seedAi();
      const first = await renderAttempt(rig);
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Only a draft" } });
      first.unmount();

      const second = await renderAttempt(rig);
      expect(((await screen.findByRole("textbox", { name: "Your answer or question" })) as HTMLTextAreaElement).value).toBe("Only a draft");
      expect(rig.store.calls("stage_turn")).toHaveLength(0);

      second.rerender(
         <PracticeGate apiUrl={API} owner={null} getAccessToken={async () => rig.token} fetch={rig.api.fetch}>
            <AttemptRoute attemptId={rig.id} />
         </PracticeGate>
      );
      await waitFor(() => expect(window.sessionStorage.length).toBe(0));
   });

   it("does not resolve a repeated answer against the earlier identical transcript entry", async () => {
      const rig = await seedAi();
      const first = await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Same answer" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/Synthetic interviewer/)).toBeInTheDocument();

      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Same answer" } });
      rig.api.failNext("network");
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();
      const storageKey = Object.keys(window.sessionStorage).find((key) => key.startsWith("practice-ai-resume:"));
      expect(storageKey).toBeDefined();
      const stored = JSON.parse(window.sessionStorage.getItem(storageKey!) ?? "{}");
      expect(stored.operations.turn.baseline_count).toBe(1);
      first.unmount();

      const earlier = rig.store.transcript(rig.id).find((entry) => entry.speaker === "learner");
      earlier!.created_at = new Date(Date.now() + 60_000).toISOString();
      await renderAttempt(rig);
      await waitFor(() => expect(rig.store.calls("get_transcript").length).toBeGreaterThan(1));
      await settle();

      expect(screen.getByText(/could not confirm that the AI/)).toBeInTheDocument();
      expect((screen.getByRole("textbox", { name: "Your answer or question" }) as HTMLTextAreaElement).value).toBe("Same answer");
      expect(window.sessionStorage.length).toBe(1);
      expect(rig.store.calls("stage_turn")).toHaveLength(2);
   });

   it("uses only the server transcript after browser closure: answered turns appear, unanswered turns are retyped", async () => {
      const rig = await seedAi();
      const first = await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Never confirmed" } });
      rig.api.failNext("network");
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/could not confirm that the AI/)).toBeInTheDocument();
      const firstKey = rig.store.calls("stage_turn")[0].headers["Idempotency-Key"];
      window.sessionStorage.clear();
      first.unmount();

      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryByText("Never confirmed")).not.toBeInTheDocument();
      expect((screen.getByRole("textbox", { name: "Your answer or question" }) as HTMLTextAreaElement).value).toBe("");
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Never confirmed" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText("Never confirmed")).toBeInTheDocument();
      expect(rig.store.calls("stage_turn")).toHaveLength(2);
      expect(rig.store.calls("stage_turn")[1].headers["Idempotency-Key"]).not.toBe(firstKey);
      expect(rig.store.transcript(rig.id).filter((entry) => entry.speaker === "learner")).toHaveLength(1);
   });


   it.each([
      ["interviewer_turn", /still being processed/, true],
      ["interrupted", /interrupted before it finished/, false],
    ] as const)("shows the server's %s pending state without inventing a result", async (kind, copy, disabled) => {
      const rig = await seedAi();
      rig.api.script("get_transcript", () => ({
         status: 200,
         body: { events: [], pending: [{ position: "frame", kind, started_at: new Date().toISOString() }] },
      }));
      await renderAttempt(rig);
      expect(await screen.findByText(copy)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Nudge me" })).toHaveProperty("disabled", disabled);
   });

   it("says current consent is required after consent is withdrawn", async () => {
      const rig = await seedAi();
      await renderAttempt(rig);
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
   it("shows the server-derived near-limit warning before an AI submit", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 7000, input_limit: 8000, near_limit: true, split_required: false, can_evaluate: true } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const warning = await within(dialog).findByText(/close to the final-evaluation input limit/);
      expect(warning).toHaveTextContent("estimated 7,000 input tokens; input limit 8,000");
      expect(rig.store.calls("get_evaluation_budget")).toHaveLength(1);
   });

   it("waits for unsaved work before reading the evaluation budget", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 7000, input_limit: 8000, near_limit: true, split_required: false, can_evaluate: true } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.change(screen.getByRole("textbox", { name: "Restate the task" }), { target: { value: "A long answer that must be saved first." } });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText(/Waiting for your latest work to finish saving/)).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "Submit attempt" })).toBeDisabled();
      expect(rig.store.calls("get_evaluation_budget")).toHaveLength(0);
      expect(await within(dialog).findByText(/close to the final-evaluation input limit/, undefined, { timeout: 5000 })).toBeInTheDocument();
      await waitFor(() => expect(within(dialog).getByRole("button", { name: "Submit attempt" })).toBeEnabled());
      expect(rig.store.stage(rig.id, "frame").fields.restate_task).toBe("A long answer that must be saved first.");
      expect(rig.store.calls("get_evaluation_budget")).toHaveLength(1);
   });

   it("explains a large feasible answer without presenting it as a failure", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 9000, input_limit: 8000, near_limit: true, split_required: true, can_evaluate: true } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      expect(await within(dialog).findByText(/Final evaluation remains available/)).toHaveTextContent("the server may evaluate it in bounded parts");
      expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
   });

   it("warns when the current answer cannot evaluate, without inventing a cause", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 12000, input_limit: 8000, near_limit: true, split_required: true, can_evaluate: false } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const alert = await within(dialog).findByRole("alert");
      expect(alert).toHaveTextContent("cannot be evaluated with the available final-evaluation input budget");
      expect(alert).toHaveTextContent("the attempt will stay active");
   });

   it("keeps shortening guidance when a shorter submission can fit the evaluation budget", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 12000, input_limit: 8000, near_limit: true, split_required: true, can_evaluate: false, input_infeasible: false, attempt_budget_exceeded: true, budget_shortening_can_fit: true, final_evaluation_available: true } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const alert = await within(dialog).findByRole("alert");
      expect(alert).toHaveTextContent("does not fit the remaining final-evaluation token budget");
      expect(alert).toHaveTextContent("A shorter submission can still be evaluated");
      expect(alert).toHaveTextContent("the attempt will stay active");
   });

   it("does not imply shortening alone guarantees evaluation when structural and budget blockers coincide", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 12000, input_limit: 8000, near_limit: true, split_required: true, can_evaluate: false, input_infeasible: true, attempt_budget_exceeded: true, budget_shortening_can_fit: true, final_evaluation_available: true } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const alert = await within(dialog).findByRole("alert");
      expect(alert).toHaveTextContent("both cannot be evaluated within the final-evaluation input limits");
      expect(alert).toHaveTextContent("does not fit the remaining final-evaluation token budget");
      expect(alert).toHaveTextContent("must pass both checks before evaluation can occur");
      expect(alert).not.toHaveTextContent("A shorter submission can still be evaluated");
   });

   it("keeps structural precedence when both blockers apply and even the minimum cannot fit the budget", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 12000, input_limit: 8000, near_limit: true, split_required: true, can_evaluate: false, input_infeasible: true, attempt_budget_exceeded: true, budget_shortening_can_fit: false, final_evaluation_available: true } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const alert = await within(dialog).findByRole("alert");
      expect(alert).toHaveTextContent("both cannot be evaluated within the final-evaluation input limits");
      expect(alert).toHaveTextContent("The budget check cannot be satisfied by shortening this answer");
      expect(alert).toHaveTextContent("shortening alone cannot restore evaluation");
      expect(alert).toHaveTextContent("expected to fail before freezing, and the attempt will stay active");
      expect(alert).not.toHaveTextContent("Submitting freezes and preserves your work");
      expect(alert).not.toHaveTextContent("A shorter or revised submission must pass both checks before evaluation can occur");
   });

   it("does not promise that shortening restores evaluation once even the minimum cannot fit", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 12000, input_limit: 8000, near_limit: true, split_required: true, can_evaluate: false, input_infeasible: false, attempt_budget_exceeded: true, budget_shortening_can_fit: false, final_evaluation_available: true } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const alert = await within(dialog).findByRole("alert");
      expect(alert).toHaveTextContent("cannot fit within this attempt's remaining token budget, even for the smallest possible evaluation input");
      expect(alert).toHaveTextContent("Shortening the answer cannot restore evaluation");
      expect(alert).toHaveTextContent("close without evaluation for self-guided review");
      expect(alert).toHaveTextContent("retry only if the same submission later fits");
      expect(alert).not.toHaveTextContent("Revise or shorten");
   });

   it("distinguishes structural input infeasibility from token-budget exhaustion", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 12000, input_limit: 8000, near_limit: true, split_required: true, can_evaluate: false, input_infeasible: true, attempt_budget_exceeded: false, budget_shortening_can_fit: false, final_evaluation_available: true } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const alert = await within(dialog).findByRole("alert");
      expect(alert).toHaveTextContent("within the final-evaluation input limits, even in bounded parts");
      expect(alert).toHaveTextContent("the attempt will stay active");
      expect(alert).not.toHaveTextContent("remaining token budget");
   });

   it("explains self-guided completion when final evaluation is not included", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => ({ status: 200, body: { input_tokens: 1200, input_limit: 8000, near_limit: false, split_required: false, can_evaluate: false, final_evaluation_available: false } }));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const note = await within(dialog).findByText(/Final AI evaluation is not included in your current plan/);
      expect(note).toHaveTextContent("no AI score is calculated");
      expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/shorten/i)).not.toBeInTheDocument();
      await waitFor(() => expect(within(dialog).getByRole("button", { name: "Submit attempt" })).toBeEnabled());
   });

   it("keeps submit available when the additive budget check itself is unavailable", async () => {
      const rig = await seedAi();
      rig.api.script("get_evaluation_budget", () => failure("internal_error", 503));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      expect(await within(dialog).findByText(/could not check the evaluation input size/)).toBeInTheDocument();
      await waitFor(() => expect(within(dialog).getByRole("button", { name: "Submit attempt" })).toBeEnabled());
      fireEvent.click(within(dialog).getByRole("button", { name: "Check again" }));
      await waitFor(() => expect(rig.store.calls("get_evaluation_budget")).toHaveLength(2));
   });

   it("explains the server's retryable too-large submit refusal and leaves the attempt active", async () => {
      const rig = await seedAi();
      rig.api.script("submit_attempt", () => failure("ai_input_too_large", 413));
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      const submit = within(dialog).getByRole("button", { name: "Submit attempt" });
      await waitFor(() => expect(submit).toBeEnabled());
      fireEvent.click(submit);
      expect(await within(dialog).findByText(/could not evaluate an answer of this size within the final-evaluation input limits/)).toHaveTextContent("Nothing was submitted or frozen");
      expect(rig.store.records.get(rig.id)!.attempt.status).toBe("active");
      expect(screen.queryByText("Evaluating your submission")).not.toBeInTheDocument();
   });

   it("submits to evaluating, polls, and reloads the completed review", async () => {
      const rig = await seedAi();
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const submit = await screen.findByRole("button", { name: "Submit attempt" });
      await waitFor(() => expect(submit).toBeEnabled());
      fireEvent.click(submit);
      expect(await screen.findByText("Evaluating your submission")).toBeInTheDocument();
      expect(rig.store.records.get(rig.id)!.attempt.status).toBe("evaluating");
      expect(rig.store.calls("submit_attempt")[0].headers["Idempotency-Key"]).toBeTruthy();

      await waitFor(() => expect(screen.getByText("Evaluation complete")).toBeInTheDocument(), { timeout: 6000 });
      expect(rig.store.records.get(rig.id)!.attempt.status).toBe("evaluated");
      expect(await screen.findByText("What this attempt showed")).toBeInTheDocument();
      expect(screen.getByText(/^Complete · /)).toBeInTheDocument();
      expect(screen.getByText("The submission makes a concrete framing choice.")).toBeInTheDocument();
      expect(screen.getByText("Name the strongest alternative and its cost.")).toBeInTheDocument();
      expect(screen.getByText("Problem framing")).toBeInTheDocument(); // the contract-authored display label takes precedence over the derived name
      expect(screen.getByText("Evidence from your work")).toBeInTheDocument();
      expect(screen.getByText("Synthetic learner evidence")).toBeInTheDocument();
      expect(screen.queryByText(/score|grade|rating/i)).not.toBeInTheDocument();
   });

   it("retries a failed evaluation with one idempotent operation", async () => {
      const rig = await seedAi({ evaluation: "failed" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluation_failed";
      record.attempt.evaluation = evaluation("failed");
      await renderAttempt(rig);
      fireEvent.click(await screen.findByRole("button", { name: /Retry the evaluation/ }));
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
      await renderAttempt(rig);
      const retry = await screen.findByRole("button", { name: /Retry the evaluation/ });
      rig.api.failNext("network");
      fireEvent.click(retry);
      expect(await screen.findByText(/We could not confirm that request/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Retry the evaluation/ }));
      await waitFor(() => expect(rig.store.calls("retry_evaluation")).toHaveLength(2));
      expect(rig.store.calls("retry_evaluation")[0].headers["Idempotency-Key"]).toBe(rig.store.calls("retry_evaluation")[1].headers["Idempotency-Key"]);
      expect(record.attempt.evaluation?.state).toBe("queued");
   });

   it("keeps the latest partial result readable while its retry runs", async () => {
      const rig = await seedAi({ evaluation: "partial" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed", true);
      rig.store.seedEvaluationResult(rig.id);
      await renderAttempt(rig);
      expect(await screen.findByText("What this attempt showed")).toBeInTheDocument();
      expect(screen.getByText(/^Partial · /)).toBeInTheDocument();
      expect(screen.getByText("Not assessable this time")).toBeInTheDocument();
      // The counts row says how many of the total were assessed, and a not-assessed dimension hides the reasoning signals.
      expect(screen.getByText("1 of 4")).toBeInTheDocument();
      expect(screen.getAllByText("Adapts to a changed constraint")).toHaveLength(1);
      expect(screen.getAllByText("We could not assess this dimension this time. Nothing was held against you.").length).toBeGreaterThan(0);
      fireEvent.click(await screen.findByRole("button", { name: /Retry the dimensions that couldn't be assessed/ }));
      expect(await screen.findByText("Evaluating your submission")).toBeInTheDocument();
      expect(screen.getByText("What this attempt showed")).toBeInTheDocument();
      expect(screen.queryByText(/score|grade|rating/i)).not.toBeInTheDocument();
   });

   it("a nothing-assessable partial result shows one retry inside the body, and the panel header follows it", async () => {
      const rig = await seedAi({ evaluation: "partial" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed", true);
      rig.store.seedEvaluationResult(rig.id);
      // Every dimension unassessable: the whole-attempt nothing-assessable case reaches the panel as completed + partial.
      for (const dimension of record.evaluationResult!.dimensions) {
         dimension.status = "unassessable";
         dimension.level = null;
      }
      await renderAttempt(rig);
      expect(await screen.findByText("We couldn’t assess this attempt")).toBeInTheDocument();
      // The header follows the body: no "complete", no partial sentence (design re-check).
      expect(screen.getByText("Evaluation finished")).toBeInTheDocument();
      expect(screen.queryByText("Evaluation complete")).not.toBeInTheDocument();
      expect(screen.queryByText(/part of it could not be completed/)).not.toBeInTheDocument();
      // Exactly one retry — the result body's; the panel-level row stays out of this state.
      expect(screen.queryByRole("button", { name: /Retry the dimensions that couldn't be assessed/ })).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /Retry the evaluation/ })).toHaveLength(1);
      // And it still works.
      fireEvent.click(screen.getByRole("button", { name: /Retry the evaluation/ }));
      expect(await screen.findByText("Evaluating your submission")).toBeInTheDocument();
   });

   it("presents the approved result anatomy: source label, counts, level track and glyph signals", async () => {
      const rig = await seedAi();
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed");
      rig.store.seedEvaluationResult(rig.id);
      await renderAttempt(rig);
      expect(await screen.findByText("InterviewNotes evaluation · checked against this Problem")).toBeInTheDocument();
      // The counts row is built only from the contract's levels.
      expect(screen.getByText(/dimensions clearly shown|dimension clearly shown/)).toBeInTheDocument();
      expect(screen.getByText("partly shown")).toBeInTheDocument();
      expect(screen.getByText("not yet shown")).toBeInTheDocument();
      expect(screen.getByText("assessed")).toBeInTheDocument();
      // The three-step track names the level in words.
      expect(screen.getAllByLabelText(/^Level: /).length).toBeGreaterThan(0);
      // Do-these-next is present in contract order.
      expect(screen.getByText("Do these next")).toBeInTheDocument();
      // No numeric certainty anywhere.
      expect(screen.queryByText(/score|grade|rating|percent|%/i)).not.toBeInTheDocument();
   });

   it("caps evidence at three with a Show-all disclosure for the remainder", async () => {
      const rig = await seedAi();
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed");
      rig.store.seedEvaluationResult(rig.id);
      const result = record.evaluationResult!;
      result.dimensions[0].level = "partly_shown";
      result.dimensions[0].evidence = Array.from({ length: 5 }, (_, index) => ({ source_id: `stage:s${index}/step`, quote: `Evidence quote ${index}`, alias: null }));
      await renderAttempt(rig);
      // The first non-clearly-shown dimension opens by default, so its evidence is present.
      expect((await screen.findAllByText("Show all 5")).length).toBeGreaterThan(0);
   });

   it("labels evidence sources without exposing internal source ids", async () => {
      const rig = await seedAi();
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed");
      rig.store.seedEvaluationResult(rig.id);
      const result = record.evaluationResult!;
      result.dimensions[0].evidence = [
         { source_id: "stage:frame/restate_task", quote: "Stage evidence", alias: null },
         { source_id: "node:n_api#explanation", quote: "Node evidence", alias: null },
         { source_id: "node:n_store#label", quote: "Aliased node evidence", alias: "N2" },
         { source_id: "event:50000000-0000-4000-8000-000000000001", quote: "Interview evidence", alias: null },
      ];
      await renderAttempt(rig);
      expect(await screen.findByText("Frame · Restate the task")).toBeInTheDocument();
      expect(screen.getByText("Diagram component")).toBeInTheDocument();
      expect(screen.getByText("N2")).toBeInTheDocument();
      expect(screen.getByText("Your interview answer")).toBeInTheDocument();
      expect(screen.queryByText(/stage:frame|node:n_|event:50000000/)).not.toBeInTheDocument();
   });

   it.each(["queued", "failed"] as const)("shows an earlier result on a fresh render while the latest retry is %s", async (state) => {
      const rig = await seedAi({ evaluation: "partial" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = state === "queued" ? "evaluating" : "evaluation_failed";
      record.attempt.evaluation = evaluation(state);
      rig.store.seedEvaluationResult(rig.id);
      await renderAttempt(rig);
      expect(await screen.findByText("What this attempt showed")).toBeInTheDocument();
      if (state === "queued") {
         // A retry in progress changes nothing about how the earlier result is labelled.
         expect(screen.getByText("Partial", { exact: true })).toBeInTheDocument();
      } else {
         // A failed retry never lends its null completion time to the earlier result.
         expect(screen.getByText(/Your last finished evaluation · Evaluation \d+, /)).toBeInTheDocument();
      }
      expect(rig.store.calls("get_evaluation_result")).toHaveLength(1);
   });

   it("treats a missing evaluation result as nothing to show yet", async () => {
      const rig = await seedAi({ evaluation: "failed" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluation_failed";
      record.attempt.evaluation = evaluation("failed");
      await renderAttempt(rig);
      await waitFor(() => expect(rig.store.calls("get_evaluation_result")).toHaveLength(1));
      await settle();
      expect(screen.queryByText("What this attempt showed")).not.toBeInTheDocument();
      expect(screen.queryByText(/We could not load the evaluation result/)).not.toBeInTheDocument();
   });

   it("retries loading the result without starting another evaluation", async () => {
      const rig = await seedAi();
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed");
      rig.store.seedEvaluationResult(rig.id);
      let calls = 0;
      rig.api.script("get_evaluation_result", () => {
         calls += 1;
         if (calls === 1) return { status: 503, body: { detail: "synthetic outage", code: "internal_error" } };
         return { status: 200, body: record.evaluationResult };
      });
      await renderAttempt(rig);
      expect(await screen.findByText(/We could not load the evaluation result/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try loading feedback again" }));
      expect(await screen.findByText("What this attempt showed")).toBeInTheDocument();
      expect(calls).toBe(2);
      expect(rig.store.calls("retry_evaluation")).toHaveLength(0);
   });

   it("keeps an unsaved self-review note when a retried evaluation completes in the background", async () => {
      const rig = await seedAi();
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluation_failed";
      record.attempt.evaluation = evaluation("failed");
      rig.api.script("get_reference", () => ({
         status: 200,
         body: {
            plan: "free",
            sections: [],
            rubric: [
               {
                  dimension_id: "rubric-framing",
                  title: "Does the candidate frame the problem?",
                  stage: "frame",
                  bar: [{ type: "markdown", text: "Senior bar text." }],
                  strong_evidence: [{ type: "markdown", text: "They justify it." }],
                  weak_evidence: [{ type: "markdown", text: "They assert it." }],
                  self_review: null,
               },
            ],
         },
      }));
      await renderAttempt(rig);
      fireEvent.click(await screen.findByRole("button", { name: /Dimension 1/ }));
      const note = screen.getByLabelText(/Your note/) as HTMLTextAreaElement;
      fireEvent.change(note, { target: { value: "Unsaved review note" } });

      fireEvent.click(screen.getByRole("button", { name: /Retry the evaluation/ }));
      expect(await screen.findByText("Evaluating your submission")).toBeInTheDocument();
      expect((screen.getByLabelText(/Your note/) as HTMLTextAreaElement).value).toBe("Unsaved review note");
      await waitFor(() => expect(screen.getByText("Evaluation complete")).toBeInTheDocument(), { timeout: 7000 });
      expect((screen.getByLabelText(/Your note/) as HTMLTextAreaElement).value).toBe("Unsaved review note");
   }, 10000);

   it("closes a failed evaluation without deleting or reopening the submission", async () => {
      const rig = await seedAi({ evaluation: "failed" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluation_failed";
      record.attempt.evaluation = evaluation("failed");
      rig.api.script("get_reference", () => ({
         status: 200,
         body: {
            plan: "free",
            sections: [],
            rubric: [
               {
                  dimension_id: "rubric-framing",
                  title: "Does the candidate frame the problem?",
                  stage: "frame",
                  bar: [{ type: "markdown", text: "Senior bar text." }],
                  strong_evidence: [{ type: "markdown", text: "They justify it." }],
                  weak_evidence: [{ type: "markdown", text: "They assert it." }],
                  self_review: null,
               },
            ],
         },
      }));
      await renderAttempt(rig);
      fireEvent.click(await screen.findByRole("button", { name: /Dimension 1/ }));
      fireEvent.change(screen.getByLabelText(/Your note/), { target: { value: "Unsaved close note" } });
      fireEvent.click(await screen.findByRole("button", { name: "Close without evaluation" }));
      expect(await screen.findByText("Evaluation closed")).toBeInTheDocument();
      expect((screen.getByLabelText(/Your note/) as HTMLTextAreaElement).value).toBe("Unsaved close note");
      expect(record.attempt.status).toBe("submitted");
      expect(record.attempt.evaluation_waived).toBe(true);
   });
});

describe("the AI interviewer in an interview-format attempt", () => {
   it("never offers a nudge: the button is absent and the intro does not mention one", async () => {
      const rig = await seedAiInterview();
      await renderAttempt(rig);
      await screen.findByRole("textbox", { name: "Your answer or question" });
      expect(screen.queryByRole("button", { name: "Nudge me" })).not.toBeInTheDocument();
      expect(screen.getByText(/Ask a question aloud in writing, or check this stage/)).toBeInTheDocument();
      expect(screen.queryByText(/request a nudge/i)).not.toBeInTheDocument();
      // Turns and checks still work: the interview closes the nudge, not the interviewer.
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Who consumes the result?" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByText(/Synthetic interviewer/)).toBeInTheDocument();
   });

   it("follows the server's pause: the clock freezes while paused and counts down again once it resumes", async () => {
      const rig = await seedAiInterview();
      await renderAttempt(rig);
      await screen.findByRole("textbox", { name: "Your answer or question" });
      const clock = screen.getByRole("timer");
      expect(clock).toHaveTextContent(/4[45] min left/);
      // The platform's AI opens a pause while it works; the answer to the settled turn's re-read carries it.
      rig.store.setInterviewPause(rig.id, true);
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "First question" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await screen.findByText(/Synthetic interviewer/);
      await vi.waitFor(() => expect(clock).toHaveTextContent("Clock paused"), { timeout: 4000 });
      // The pause ends; the next settled action's re-read carries the resumed clock, and it has lost no time.
      rig.store.setInterviewPause(rig.id, false);
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Second question" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await screen.findByText(/what evidence/, undefined, { timeout: 4000 });
      await vi.waitFor(() => expect(clock).toHaveTextContent(/4[0-9] min left/), { timeout: 4000 });
   });

   it("closes the interviewer when time is up with a plain line, while writing stays open", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const rig = await seedAiInterview(5);
      await renderAttempt(rig);
      await screen.findByRole("textbox", { name: "Your answer or question" });
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "A question in time" } });
      expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
      // The deadline passes; the workspace's own tick brings the remainder to zero.
      vi.setSystemTime(Date.now() + 6 * 60_000);
      await vi.waitFor(() => expect(screen.getByRole("timer")).toHaveTextContent("Time is up"), { timeout: 8000 });
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeDisabled(), { timeout: 8000 });
      expect(screen.getByRole("button", { name: "Check this stage" })).toBeDisabled();
      expect(screen.getByRole("textbox", { name: "Your answer or question" })).toBeDisabled();
      expect(screen.getByText(/the interviewer has stopped/)).toBeInTheDocument();
      vi.useRealTimers();
   }, 20000);

   it("corrects a false time-up when the re-read finds the clock paused for in-flight work", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const rig = await seedAiInterview(5);
      await renderAttempt(rig);
      await screen.findByRole("textbox", { name: "Your answer or question" });
      // The platform opened a pause for its own work, but the page's last read predates it — the countdown hits zero.
      rig.store.setInterviewPause(rig.id, true);
      const readsBefore = rig.store.calls("get_attempt").length;
      vi.setSystemTime(Date.now() + 6 * 60_000);
      // Time up may flash, but the flip triggers exactly one re-read, and the paused answer clears it again.
      await vi.waitFor(() => expect(screen.getByRole("timer")).toHaveTextContent("Clock paused"), { timeout: 8000 });
      expect(screen.queryByText(/the interviewer has stopped/)).not.toBeInTheDocument();
      // The expired tick recomputes against the paused read within a second and the controls open again.
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "Still time to ask" } });
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Send" })).toBeEnabled(), { timeout: 8000 });
      // The pause is open, so the four-second polling resumes the watch — the flip re-read itself fired once.
      expect(rig.store.calls("get_attempt").length).toBeGreaterThan(readsBefore);
      vi.useRealTimers();
   }, 20000);

   it("withdraws Try again once the clock confirms time is up", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const rig = await seedAiInterview(5);
      await renderAttempt(rig);
      await screen.findByRole("textbox", { name: "Your answer or question" });
      rig.api.failNext("network");
      fireEvent.change(screen.getByRole("textbox", { name: "Your answer or question" }), { target: { value: "A question in time" } });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
      vi.setSystemTime(Date.now() + 6 * 60_000);
      await vi.waitFor(() => expect(screen.getByRole("timer")).toHaveTextContent("Time is up"), { timeout: 8000 });
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
      // The message itself stays: what happened is still explained.
      expect(screen.getByText(/could not confirm/)).toBeInTheDocument();
      vi.useRealTimers();
   }, 20000);

   it("announces the time-up note to a screen reader", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const rig = await seedAiInterview(5);
      await renderAttempt(rig);
      await screen.findByRole("textbox", { name: "Your answer or question" });
      vi.setSystemTime(Date.now() + 6 * 60_000);
      const note = await screen.findByText(/Nothing is lost/, undefined, { timeout: 8000 });
      expect(note).toHaveAttribute("role", "status");
      vi.useRealTimers();
   }, 20000);
});

describe("the final-evaluation wire additions (contract baseline §§6/7)", () => {
   async function completedReview(ai: Partial<AiOptions> = {}) {
      const rig = await seedAi(ai);
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed");
      rig.store.seedEvaluationResult(rig.id);
      await renderAttempt(rig);
      expect(await screen.findByText("What this attempt showed")).toBeInTheDocument();
      return rig;
   }

   it("presents the attempt's own seniority bar from the wire, not derived text", async () => {
      await completedReview();
      expect(screen.getByText("The SDE 2 bar")).toBeInTheDocument();
      expect(screen.getByText(/Synthetic bar: a mid-level answer/)).toBeInTheDocument();
      // The bar precedes the next steps in the reading order (design review).
      const bar = document.querySelector("[data-seniority-expectation]")!;
      const steps = screen.getByLabelText("Do these next");
      expect(bar.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
   });

   it("links the wire's read-next and practice-next references without inventing URLs", async () => {
      await completedReview();
      expect(screen.getByText("Read next")).toBeInTheDocument();
      expect(screen.getByText("Practice next")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Synthetic capacity-planning lesson" })).toHaveAttribute("href", "/lessons/synthetic-capacity");
      expect(screen.getByRole("link", { name: "Synthetic caching knowledge" })).toHaveAttribute("href", "/knowledge/synthetic-caching");
      expect(screen.getByRole("link", { name: /Synthetic follow-up problem/ })).toHaveAttribute("href", "/problems/synthetic-followup");
      expect(screen.getByText("Premium")).toBeInTheDocument();
   });

   it("links each ordered next step to its dimension's authored label, highest-impact first", async () => {
      await completedReview();
      const region = screen.getByLabelText("Do these next");
      expect(within(region).getByText("Name the strongest alternative and its cost.")).toBeInTheDocument();
      expect(within(region).getByText("State how the design behaves when a dependency fails.")).toBeInTheDocument();
      expect(within(region).getByText(/Architecture · /)).toBeInTheDocument();
      expect(within(region).getByText(/Reliability · /)).toBeInTheDocument();
   });

   it("renders the Show-in-my-answer jump where the wire carries a locator, and it reaches the submitted work", async () => {
      await completedReview();
      const buttons = screen.getAllByRole("button", { name: "Show in my answer" });
      expect(buttons.length).toBeGreaterThan(0);
      // jsdom lacks scrollIntoView; the browser implements it.
      Element.prototype.scrollIntoView = vi.fn();
      fireEvent.click(buttons[0]);
      expect(await screen.findByRole("heading", { level: 1, name: "Your work and the reference" })).toBeInTheDocument();
      // Focus moves to the jump target — the sections are focusable for exactly this — and the way back
      // returns focus to the evidence control the jump started from.
      await waitFor(() => expect((document.activeElement as HTMLElement | null)?.id ?? "").toMatch(/^review-(stage-|diagram)/));
      // The jump scroll must clear the sticky header, or the evidence start is hidden behind it.
      expect(document.getElementById((document.activeElement as HTMLElement).id)?.className).toContain("scroll-mt-");
      const back = await screen.findByRole("button", { name: "Back to evaluation" });
      fireEvent.click(back);
      expect((document.activeElement as HTMLElement | null)?.id).toBe(buttons[0].id);
   });

   it("renders no jump control when a locator lacks what the jump needs, accepting the contract nullability", async () => {
      const rig = await seedAi();
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed");
      rig.store.seedEvaluationResult(rig.id);
      // Nulls the contract allows: the stage locator loses its position (no jump target), one locator is a
      // conversation (no review surface at all), and the diagram locator loses its element and field — the
      // diagram jump needs neither, so its control stays.
      const dimensions = record.evaluationResult!.dimensions;
      dimensions[0].evidence = [
         // A stage locator without a position has no jump target: no control.
         { source_id: "stage:frame/restate_task", quote: "Positionless stage quote", alias: null, show_in_answer: { surface: "stage", position: null, field: "restate_task", element_kind: null, element_id: null, event_id: null } },
         // A conversation locator has no review surface at all: no control.
         { source_id: "conversation:1", quote: "Conversation quote", alias: null, show_in_answer: { surface: "conversation", position: null, field: null, element_kind: null, element_id: null, event_id: "60000000-0000-4000-8000-0000000000aa" } },
         // A diagram locator missing element and field still jumps to the diagram as a whole: control stays.
         { source_id: "diagram:node/x", quote: "Diagram quote", alias: null, show_in_answer: { surface: "diagram", position: null, field: null, element_kind: null, element_id: null, event_id: null } },
      ];
      for (const dimension of dimensions.slice(1)) {
         for (const item of dimension.evidence) item.show_in_answer = null;
      }
      await renderAttempt(rig);
      expect(await screen.findByText("What this attempt showed")).toBeInTheDocument();
      // Exactly one control survives: the diagram locator, whose jump needs nothing beyond the surface —
      // and a diagram locator reads "Show on my diagram".
      expect(screen.queryByRole("button", { name: "Show in my answer" })).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Show on my diagram" })).toHaveLength(1);
   });

   it("renders exactly the prior shape when the additive wire is absent end to end", async () => {
      const rig = await seedAi();
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed");
      rig.store.seedEvaluationResult(rig.id);
      const result = record.evaluationResult!;
      delete result.seniority_expectation;
      delete result.read_next;
      delete result.practice_next;
      delete result.ordered_next_steps;
      delete result.level_counts;
      delete result.created_at;
      delete result.superseded;
      for (const dimension of result.dimensions) {
         delete dimension.display_label;
         delete dimension.dimension;
         for (const item of dimension.evidence) delete item.show_in_answer;
      }
      await renderAttempt(rig);
      expect(await screen.findByText("What this attempt showed")).toBeInTheDocument();
      // Nothing invented: no bar, no links, no jumps — while the base anatomy still renders.
      expect(screen.queryByText(/The SDE 2 bar/)).not.toBeInTheDocument();
      expect(screen.queryByText("Read next")).not.toBeInTheDocument();
      expect(screen.queryByText("Practice next")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Show in my answer" })).not.toBeInTheDocument();
      expect(screen.getByText("Evidence from your work")).toBeInTheDocument();
      expect(screen.getByText("Do these next")).toBeInTheDocument(); // falls back to the unlinked overall list
   });

   it("browses immutable generations and shows a superseded one without merging or retrying it", async () => {
      const rig = await seedAi({ evaluation: "partial" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluated";
      record.attempt.evaluation = evaluation("completed", true);
      rig.store.seedEvaluationResult(rig.id);
      await renderAttempt(rig);
      // Retrying the partial completes generation 2 (the harness outcome stays partial), leaving generation 1 superseded.
      fireEvent.click(await screen.findByRole("button", { name: /Retry the dimensions/ }));
      expect(await screen.findByText("Evaluating your submission")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole("button", { name: /Retry the dimensions/ })).toBeInTheDocument(), { timeout: 9000 });
      fireEvent.click(screen.getByText("Evaluation history"));
      expect(await screen.findByText("Evaluation 2")).toBeInTheDocument();
      expect(screen.getByText(/Evaluation 1/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show this evaluation" }));
      expect(await screen.findByText(/Showing evaluation 1/)).toBeInTheDocument();
      expect(screen.getAllByText(/replaced by a newer evaluation/).length).toBeGreaterThan(0);
      expect(screen.queryByRole("button", { name: /Retry the dimensions/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Back to the latest" }));
      await waitFor(() => expect(screen.queryByText(/Showing evaluation 1/)).not.toBeInTheDocument());
   });

   it("keeps the saved generations reachable when the evaluation ends failed", async () => {
      const rig = await seedAi({ evaluation: "failed" });
      const record = rig.store.records.get(rig.id)!;
      record.attempt.status = "evaluation_failed";
      record.attempt.evaluation = evaluation("failed");
      rig.store.seedEvaluationResult(rig.id);
      await renderAttempt(rig);
      expect(await screen.findByText("Evaluation did not finish")).toBeInTheDocument();
      // The saved earlier result is labelled and dated as itself — never reading as the failed run's own
      // result, whose completion time is null.
      expect(await screen.findByText(/Your last finished evaluation · Evaluation 1, .+\. The failed retry didn\u2019t change it\./)).toBeInTheDocument();
      expect(screen.queryByText(/^Complete ·/)).not.toBeInTheDocument();
      // The failed generation closes no door: the saved ones still load and stay browsable.
      fireEvent.click(await screen.findByText("Evaluation history"));
      expect(await screen.findByText("Evaluation 1")).toBeInTheDocument();
   });
});
