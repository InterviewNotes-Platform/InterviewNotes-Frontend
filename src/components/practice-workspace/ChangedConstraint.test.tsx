import type { ComponentProps, ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDiagram } from "@/lib/practice-graph/fakeDiagram";
import { PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { FAKE_PROBLEMS, installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
vi.mock("@/components/practice-graph/DiagramEditor", async () => {
   const { createElement } = await import("react");
   return {
      DiagramEditorView: (props: { canvasOverlay?: ReactNode }) => createElement("div", null, props.canvasOverlay, createElement("div", { "data-diagram-stub": "true" })),
      default: () => null,
   };
});
vi.mock("@/components/practice-graph/CanvasView", async () => {
   const { createElement } = await import("react");
   return { CanvasView: () => createElement("div", { "data-baseline-canvas-stub": "true" }) };
});
vi.mock("@/components/practice-workspace/MarginBoardLoader", async () => {
   const { MarginBoard } = await import("@/components/practice-workspace/MarginBoard");
   return { MarginBoardLoader: MarginBoard };
});

import { AttemptRoute } from "./AttemptRoute";
import { PracticeGate } from "./PracticeGate";

const API = "https://api.example.test";
const CONTENT = "problem.llm-attribute-extraction-pipeline";

function apiRig(changedConstraint?: { releasable?: boolean }) {
   const api = createFakePracticeApi();
   const problems = { ...FAKE_PROBLEMS, [CONTENT]: { ...FAKE_PROBLEMS[CONTENT], seniorities: ["senior"] as typeof FAKE_PROBLEMS[typeof CONTENT]["seniorities"] } };
   const store = installFakeAttempts(api, {
      problems,
      consent: { requiredVersion: PRACTICE_TERMS_VERSION, accepted: true },
      changedConstraint,
   });
   installFakeDiagram(api, store);
   const token = api.signIn("ada");
   return { api, store, token };
}

async function seedInterview(options: { guided?: boolean; releasable?: boolean } = {}) {
   const rig = apiRig(options.releasable === undefined ? undefined : { releasable: options.releasable });
   const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => rig.token, fetch: rig.api.fetch });
   const body = options.guided
      ? { content_id: CONTENT, mode: "self" as const, target_seniority: "senior" as const }
      : { content_id: CONTENT, mode: "self" as const, target_seniority: "senior" as const, practice_format: "interview" as const, time_limit_minutes: 5 };
   const created = await client.createAttempt(body, `cc-seed-key-${Math.random().toString(36).slice(2)}aaaa`);
   if (created.status !== "ok") throw new Error(`seed failed: ${created.status}`);
   return { ...rig, id: created.data.id };
}

async function renderAttempt(rig: Awaited<ReturnType<typeof seedInterview>>) {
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
   window.sessionStorage.clear();
   vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
   push.mockReset();
});
afterEach(() => {
   vi.useRealTimers();
   vi.unstubAllEnvs();
});

describe("the changed constraint's quiet line", () => {
   it("says the task may change part-way while pending, and never appears in a guided attempt", async () => {
      const rig = await seedInterview();
      await renderAttempt(rig);
      expect(await screen.findByText("The task may change part-way. You get no extra time.")).toBeInTheDocument();
   });

   it("says there is no change this time when the offer is unavailable", async () => {
      const rig = await seedInterview({ releasable: false });
      await renderAttempt(rig);
      expect(await screen.findByText("There is no change to the task this time. Carry on.")).toBeInTheDocument();
   });

   it("shows nothing of it in a guided attempt", async () => {
      const rig = await seedInterview({ guided: true });
      await renderAttempt(rig);
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryByTestId("changed-constraint-line")).not.toBeInTheDocument();
   });
});

describe("the release", () => {
   it("fires exactly one release call when due, and the change row carries the whole question", async () => {
      const rig = await seedInterview();
      // 210 seconds into a 5-minute interview: past the two-thirds release point (200s) with time still on the clock.
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      expect((await screen.findAllByText("The task changed", undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
      expect((await screen.findAllByText(/Synthetic changed constraint/)).length).toBeGreaterThan(0);
      expect(rig.store.calls("release_changed_constraint")).toHaveLength(1);
      // The fresh arrival is the bar with Got it and Answer, and the row carries its New marker.
      expect(screen.getByTestId("changed-constraint-bar")).toBeInTheDocument();
      expect(screen.getByText("New")).toBeInTheDocument();
   });

   it("Got it puts the bar away calmly: the row stays, nothing moves, no second call fires", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
      expect(screen.queryByTestId("changed-constraint-bar")).not.toBeInTheDocument();
      expect(screen.getByTestId("changed-constraint-row")).toBeInTheDocument();
      expect(screen.queryByText("New")).not.toBeInTheDocument();
      expect(rig.store.calls("release_changed_constraint")).toHaveLength(1);
   });

   it("Answer goes to the step-6 follow-ups stage", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      fireEvent.click(screen.getAllByRole("button", { name: "Answer" })[0]);
      expect(await screen.findByRole("heading", { level: 1, name: "Follow-ups" })).toBeInTheDocument();
      expect(screen.queryByTestId("changed-constraint-bar")).not.toBeInTheDocument();
   });

   it("never fires before due, even with the page open", async () => {
      const rig = await seedInterview();
      // Only 100 seconds in: 100 more until the release point.
      rig.store.ageAttempt(rig.id, 100_000);
      await renderAttempt(rig);
      expect(await screen.findByText("The task may change part-way. You get no extra time.")).toBeInTheDocument();
      await settle();
      expect(rig.store.calls("release_changed_constraint")).toHaveLength(0);
   }, 15000);
});

describe("the before view", () => {
   it("shows the frozen pre-release work read-only and comes back to now", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
      fireEvent.click(screen.getAllByRole("button", { name: "See before" })[0]);
      expect(await screen.findByText("From before the change. You can look, not edit.")).toBeInTheDocument();
      // The live workspace is behind the view, not in it.
      expect(screen.queryByRole("heading", { level: 1, name: "Frame" })).not.toBeInTheDocument();
      expect(rig.store.calls("get_changed_constraint_baseline")).toHaveLength(1);
      fireEvent.click(screen.getAllByRole("button", { name: "Back to now" })[0]);
      expect(await screen.findByRole("heading", { level: 1, name: "Frame" })).toBeInTheDocument();
      expect(screen.queryByText("From before the change. You can look, not edit.")).not.toBeInTheDocument();
   });

   it("never offers the baseline read before the release", async () => {
      const rig = await seedInterview();
      await renderAttempt(rig);
      await screen.findByText("The task may change part-way. You get no extra time.");
      expect(screen.queryByRole("button", { name: "See before" })).not.toBeInTheDocument();
      expect(rig.store.calls("get_changed_constraint_baseline")).toHaveLength(0);
   });
});

describe("the finish-stop", () => {
   it("releases under the same waiting rule, says to press Finish again, and never re-submits for the learner", async () => {
      const rig = await seedInterview();
      // 150 seconds in at load: not yet due, so the driver's own countdown is far away when the test acts.
      rig.store.ageAttempt(rig.id, 150_000);
      await renderAttempt(rig);
      await screen.findByText("The task may change part-way. You get no extra time.");
      // Another minute passes server-side before the learner presses Finish: the change is due now.
      rig.store.ageAttempt(rig.id, 60_000);
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: /Submit/ }));
      expect((await screen.findAllByText(/Not finished yet\. The task has changed/, undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
      // The release fired exactly once under the same waiting rule; the submit went exactly once and was never repeated.
      await vi.waitFor(() => expect(rig.store.calls("release_changed_constraint")).toHaveLength(1), { timeout: 8000 });
      expect(rig.store.calls("submit_attempt")).toHaveLength(1);
      // And the change itself is now there to read.
      expect((await screen.findAllByText(/Synthetic changed constraint/)).length).toBeGreaterThan(0);
   }, 20000);
});
