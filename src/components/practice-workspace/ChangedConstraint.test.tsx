import type { ComponentProps, ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeDiagram } from "@/lib/practice-graph/fakeDiagram";
import { addNode } from "@/lib/practice-graph/model";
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
// The editor state objects are captured so a test can drive the graph exactly as picking on the canvas would.
const editors: import("@/components/practice-graph/useGraphEditor").GraphEditor[] = [];
vi.mock("@/components/practice-graph/DiagramEditor", async () => {
   const { createElement } = await import("react");
   return {
      DiagramEditorView: (props: { canvasOverlay?: ReactNode; editor: import("@/components/practice-graph/useGraphEditor").GraphEditor }) => {
         editors.push(props.editor);
         return createElement("div", null, props.canvasOverlay, createElement("div", { "data-diagram-stub": "true" }));
      },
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
      // The live workspace is behind the view, hidden rather than unmounted, so Back to now keeps its undo history.
      expect(screen.getByText("Frame", { selector: "h1" }).closest("section")).toHaveClass("hidden");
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

describe("the question's read", () => {
   it("pages the transcript until the follow-up event is found, past the first 200 events", async () => {
      const rig = await seedInterview();
      rig.store.seedTranscript(rig.id, 205);
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      expect((await screen.findAllByText(/Synthetic changed constraint/, undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
      expect(rig.store.calls("get_transcript").length).toBeGreaterThanOrEqual(2);
   }, 20000);

   it("a failed read is said plainly and retried, never an empty task", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      let transcriptReads = 0;
      const failingOnce = (async (input: RequestInfo | URL, init?: RequestInit) => {
         if (String(input).includes("/transcript")) {
            transcriptReads += 1;
            if (transcriptReads === 1) return new Response("synthetic failure", { status: 500 });
         }
         return rig.api.fetch(input as never, init);
      }) as typeof fetch;
      render(
         <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => rig.token} fetch={failingOnce}>
            <AttemptRoute attemptId={rig.id} />
         </PracticeGate>,
      );
      expect((await screen.findAllByText(/The changed task could not be loaded/, undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
      fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
      expect((await screen.findAllByText(/Synthetic changed constraint/, undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
   }, 20000);
});

describe("the before view's recovery", () => {
   it("Try again loads it after one failed read", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
      rig.api.failNext("network");
      fireEvent.click(screen.getAllByRole("button", { name: "See before" })[0]);
      expect(await screen.findByText("The before view could not be loaded. Your work now is unaffected.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await vi.waitFor(() => expect(rig.store.calls("get_changed_constraint_baseline").length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
      await vi.waitFor(() => expect(screen.queryByText("The before view could not be loaded. Your work now is unaffected.")).not.toBeInTheDocument(), { timeout: 8000 });
      // And the load is not asked again on its own: exactly the two reads, the failure and the retry.
      expect(rig.store.calls("get_changed_constraint_baseline")).toHaveLength(2);
   }, 20000);

   it("Answer leaves the before view for the live follow-ups stage", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
      fireEvent.click(screen.getAllByRole("button", { name: "See before" })[0]);
      await screen.findByText("From before the change. You can look, not edit.");
      fireEvent.click(screen.getAllByRole("button", { name: "Answer" })[0]);
      expect(await screen.findByRole("heading", { level: 1, name: "Follow-ups" })).toBeInTheDocument();
      expect(screen.queryByText("From before the change. You can look, not edit.")).not.toBeInTheDocument();
   }, 20000);

   it("Back to now keeps the diagram's undo history: the workspace was hidden, never unmounted", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      await screen.findByText("", { selector: "[data-diagram-stub=true]" });
      // The editor object is recreated per state change, so each read takes the freshest capture.
      act(() => editors.at(-1)!.apply((draft) => addNode(draft, "service", { label: "Undo probe", at: { x: 100, y: 100 } })));
      expect(editors.at(-1)!.canUndo).toBe(true);
      fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
      fireEvent.click(screen.getAllByRole("button", { name: "See before" })[0]);
      await screen.findByText("From before the change. You can look, not edit.");
      fireEvent.click(screen.getAllByRole("button", { name: "Back to now" })[0]);
      await screen.findByText("Frame", { selector: "h1" });
      // An unmount would have rebuilt the editor with an empty history; hidden, it still holds the add.
      expect(editors.at(-1)!.canUndo).toBe(true);
      expect(editors.at(-1)!.draft.graph.nodes.some((node) => node.label === "Undo probe")).toBe(true);
   }, 20000);
});

describe("the answer path's focus", () => {
   it("Answer opens and focuses the follow-ups answer box even when a part's note was open", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      await screen.findByText("", { selector: "[data-diagram-stub=true]" });
      act(() => editors.at(-1)!.apply((draft) => addNode(draft, "service", { label: "Loans service", at: { x: 100, y: 100 } })));
      fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
      // The first Answer lands on the follow-ups stage; then the learner opens a part's note there.
      fireEvent.click(screen.getAllByRole("button", { name: "Answer" })[0]);
      expect(await screen.findByRole("heading", { level: 1, name: "Follow-ups" })).toBeInTheDocument();
      const nodeId = editors.at(-1)!.draft.graph.nodes.find((node) => node.label === "Loans service")!.id;
      act(() => editors.at(-1)!.select({ kind: "node", id: nodeId }));
      expect(await screen.findByRole("textbox", { name: /explanation/i })).toBeInTheDocument();
      // Answering again: the note yields, the answer box opens and takes focus — never the note's name input.
      fireEvent.click(screen.getAllByRole("button", { name: "Answer" })[0]);
      const field = await screen.findByRole("textbox", { name: "Your answers to the follow-ups" });
      expect(screen.queryByRole("textbox", { name: /explanation/i })).not.toBeInTheDocument();
      await vi.waitFor(() => expect(document.activeElement).toBe(field), { timeout: 4000 });
   }, 20000);
});

describe("the finish dialog after the release", () => {
   it("cannot submit from the still-open dialog once the change is released", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 150_000);
      await renderAttempt(rig);
      await screen.findByText("The task may change part-way. You get no extra time.");
      rig.store.ageAttempt(rig.id, 60_000);
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: /Submit/ }));
      expect((await screen.findAllByText(/Not finished yet\. The task has changed/, undefined, { timeout: 8000 })).length).toBeGreaterThan(0);
      // Read it, then press Finish again: this dialog's submit is dead now — the change on the page comes first.
      expect(within(dialog).getByRole("button", { name: /Submit attempt/ })).toBeDisabled();
      expect(rig.store.calls("submit_attempt")).toHaveLength(1);
   }, 20000);
});

describe("the endings the change does not guard", () => {
   it("reveal and abandon stay enabled in the dialog after the release", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 150_000);
      await renderAttempt(rig);
      await screen.findByText("The task may change part-way. You get no extra time.");
      rig.store.ageAttempt(rig.id, 60_000);
      fireEvent.click(screen.getByRole("button", { name: "Finish" }));
      const dialog = await screen.findByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: /Submit/ }));
      await within(dialog).findByText(/Not finished yet\. The task has changed/, undefined, { timeout: 8000 });
      expect(within(dialog).getByRole("button", { name: /Submit attempt/ })).toBeDisabled();
      // Submit alone carries the freeze: the other endings are never the change's business.
      fireEvent.click(within(dialog).getByRole("button", { name: "Reveal the reference instead" }));
      expect(within(dialog).getByRole("button", { name: "Reveal the reference" })).toBeEnabled();
      fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
      fireEvent.click(within(dialog).getByRole("button", { name: "Abandon this attempt" }));
      expect(within(dialog).getByRole("button", { name: "Abandon attempt" })).toBeEnabled();
   }, 20000);
});

describe("the before view's page chrome", () => {
   it("offers no skip-to-writing link while the frozen view is up", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      expect(screen.getByRole("link", { name: "Skip to writing" })).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
      fireEvent.click(screen.getAllByRole("button", { name: "See before" })[0]);
      await screen.findByText("From before the change. You can look, not edit.");
      expect(screen.queryByRole("link", { name: "Skip to writing" })).not.toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("button", { name: "Back to now" })[0]);
      expect(screen.getByRole("link", { name: "Skip to writing" })).toBeInTheDocument();
   }, 20000);
});

describe("the drawing's full screen and the before view", () => {
   it("Alt+F does not open the hidden board over the before view", async () => {
      const rig = await seedInterview();
      rig.store.ageAttempt(rig.id, 210_000);
      await renderAttempt(rig);
      await screen.findByTestId("changed-constraint-bar");
      fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
      // Before the view is up, Alt+F is the board's own business — the control proving the wiring works here.
      fireEvent.keyDown(document, { key: "f", code: "KeyF", altKey: true });
      expect(screen.getByRole("dialog", { name: "Your drawing, full screen" })).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      fireEvent.click(screen.getAllByRole("button", { name: "See before" })[0]);
      await screen.findByText("From before the change. You can look, not edit.");
      fireEvent.keyDown(document, { key: "f", code: "KeyF", altKey: true });
      // An invisible dialog over the before view would inert it, Back to now included: it must never open.
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
   }, 20000);
});
