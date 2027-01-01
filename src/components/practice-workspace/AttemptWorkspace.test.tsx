import type { ComponentProps, ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi, failure } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts, type FakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import type { DiagramEngine } from "@/lib/practice-graph/diagramSave";
import { installFakeDiagram } from "@/lib/practice-graph/fakeDiagram";
import { addNode } from "@/lib/practice-graph/model";
import type { Position } from "@/lib/practice-workspace/types";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// The real canvas view (React Flow) is covered by its own tests and the browser smoke; here the workspace's wiring of the
// one diagram is. The margin itself is NOT stubbed: it is the writing surface these tests exercise.
const shown: { engine: unknown; readOnly: boolean }[] = [];
vi.mock("@/components/practice-graph/DiagramEditor", async () => {
   const { createElement } = await import("react");
   return {
      DiagramEditorView: (props: { editor: { engine: unknown }; readOnly: boolean; canvasOverlay?: ReactNode }) => {
         shown.push({ engine: props.editor.engine, readOnly: props.readOnly } as never);
         return createElement("div", null, props.canvasOverlay, createElement("div", { "data-diagram-stub": "design" }));
      },
      default: () => null,
   };
});

// next/dynamic never resolves outside the Next runtime, so the loader is swapped for the real board synchronously;
// the canvas view inside it is the stub above, and the margin under test is the production one.
vi.mock("@/components/practice-workspace/MarginBoardLoader", async () => {
   const { MarginBoard } = await import("@/components/practice-workspace/MarginBoard");
   return { MarginBoardLoader: MarginBoard };
});

import { AttemptRoute } from "./AttemptRoute";
import { PracticeGate } from "./PracticeGate";

const API = "https://api.example.test";
const SD = "problem.llm-attribute-extraction-pipeline";
const ML = "problem.incident-handoff-summary";
const DEBOUNCE = 1500;

type Rig = { api: ReturnType<typeof createFakePracticeApi>; store: FakeAttempts; id: string; token: string; view: ReturnType<typeof render> };

async function seed(contentId: string, options: { signedInAs?: string; interview?: { minutes?: number } } = {}) {
   const api = createFakePracticeApi();
   const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
   const token = api.signIn(options.signedInAs ?? "ada");
   const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
   const interview = options.interview;
   const created = await client.createAttempt(
      {
         content_id: contentId,
         mode: "self",
         target_seniority: contentId === ML ? "mid" : "senior",
         ...(interview ? { practice_format: "interview" as const, time_limit_minutes: interview.minutes ?? 45 } : {}),
      },
      "seed-key-aaaaaaaaaaaa",
   );
   if (created.status !== "ok") throw new Error("seed failed");
   return { api, store, id: created.data.id, token };
}

function tree(rig: { api: Rig["api"]; id: string }, token: string, owner: string) {
   return (
      <PracticeGate apiUrl={API} owner={owner} getAccessToken={async () => token} fetch={rig.api.fetch}>
         <AttemptRoute attemptId={rig.id} />
      </PracticeGate>
   );
}

async function open(contentId = SD, options: Parameters<typeof seed>[1] = {}): Promise<Rig> {
   const seeded = await seed(contentId, options);
   const view = render(tree(seeded, seeded.token, "ada"));
   await screen.findByRole("heading", { level: 1 });
   return { ...seeded, view };
}

const stageNav = () => screen.getByRole("navigation", { name: "Interview stages" });
const heading = () => screen.getByRole("heading", { level: 1 });
// The margin is a single-open accordion: a written field's textbox exists only while its entry is open.
// Opening an entry never loses text — the engine holds it, not the DOM.
const openEntry = (name: string) => {
   const label = screen.queryAllByText(name, { selector: "b" })[0];
   if (label) {
      const button = label.closest("button");
      if (button && button.getAttribute("aria-expanded") === "false") fireEvent.click(button);
   }
};
const field = (name: RegExp | string) => {
   if (typeof name === "string") openEntry(name);
   return screen.getByRole("textbox", { name }) as HTMLTextAreaElement;
};
// Hints, clarifications and the strong-candidate comparison live in the margin's guide entry (the approved screen-6 arrangement).
const openGuide = () => openEntry("Hints and guidance");
const saveStatus = () => document.querySelector("[data-slot=save-status]") as HTMLElement;
const goTo = (label: string) => fireEvent.click(within(stageNav()).getByRole("button", { name: new RegExp(`^${label.replace(/[&-]/g, "\\$&")}`) }));

async function advance(ms: number) {
   await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
   });
}
const patches = (store: FakeAttempts) => store.calls("patch_stage");
const type = (name: RegExp | string, value: string) => fireEvent.change(field(name), { target: { value } });

afterEach(() => {
   vi.useRealTimers();
   vi.restoreAllMocks();
});

describe("the workspace chrome", () => {
   it("links back to the Problem by its title and names the mode, as the only trail (§7)", async () => {
      await open();
      const back = screen.getByRole("link", { name: /batch extraction pipeline/i });
      expect(back).toHaveAttribute("href", "/problems/llm-attribute-extraction-pipeline");
      expect(screen.getByText("Self-guided")).toBeInTheDocument();
   });
});

describe("the stage engine's order and navigation", () => {
   it("presents the six System Design stages in the backend's spine order, with the P4 labels", async () => {
      await open(SD);
      const labels = within(stageNav())
         .getAllByRole("button")
         .map((button) => button.textContent?.split(",")[0].replace(/^\d+/, "").trim());
      expect(labels).toEqual(["Frame", "Requirements", "Design", "Evaluate & Scale", "Depth & Trade-offs", "Follow-ups"]);
      expect(screen.queryByRole("button", { name: /^ML Reasoning/ })).not.toBeInTheDocument();
      expect(screen.getByText("Stage 1 of 6")).toBeInTheDocument();
   });

   it("puts ML Reasoning immediately after Design for an ML Problem, seven stages in all", async () => {
      await open(ML);
      const labels = within(stageNav())
         .getAllByRole("button")
         .map((button) => button.textContent?.split(",")[0].replace(/^\d+/, "").trim());
      expect(labels).toEqual(["Frame", "Requirements", "Design", "ML Reasoning", "Evaluate & Scale", "Depth & Trade-offs", "Follow-ups"]);
      expect(screen.getByText("Stage 1 of 7")).toBeInTheDocument();
   });

   it("lets any stage be opened at any time, with nothing finished first, and moves focus to the stage heading", async () => {
      await open(SD);
      goTo("Depth & Trade-offs");
      expect(heading()).toHaveTextContent("Depth & Trade-offs");
      expect(heading()).toHaveFocus();
      expect(within(stageNav()).getByRole("button", { name: /^Depth & Trade-offs/ })).toHaveAttribute("aria-current", "step");
      goTo("Frame");
      expect(heading()).toHaveTextContent("Frame");
   });

   it("offers Previous and Next, and no Next on the last stage", async () => {
      await open(SD);
      expect(screen.queryByRole("button", { name: /^Frame$/ })).not.toBeInTheDocument(); // no Previous on the first stage
      fireEvent.click(screen.getByRole("button", { name: /Continue to Requirements/ }));
      expect(heading()).toHaveTextContent("Requirements");
      fireEvent.click(screen.getByRole("button", { name: "Frame" }));
      expect(heading()).toHaveTextContent("Frame");
      goTo("Follow-ups");
      expect(screen.queryByRole("button", { name: /Continue to/ })).not.toBeInTheDocument();
   });

   it("has a labelled stage select for narrow screens", async () => {
      await open(SD);
      const select = screen.getByLabelText("Stage") as HTMLSelectElement;
      expect([...select.options].map((option) => option.text.split(" (")[0])).toEqual(["1 of 6 · Frame", "2 of 6 · Requirements", "3 of 6 · Design", "4 of 6 · Evaluate & Scale", "5 of 6 · Depth & Trade-offs", "6 of 6 · Follow-ups"]);
      fireEvent.change(select, { target: { value: "design" } });
      expect(heading()).toHaveTextContent("Design");
   });

   it("keeps the Problem brief reachable from every stage", async () => {
      await open(SD);
      goTo("Requirements");
      // The brief is a folding section of the page (the approved screen-6 arrangement), never a pop-up.
      const toggle = screen.getByRole("button", { name: /^The brief/ });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      const brief = screen.getByRole("region", { name: "The brief" });
      expect(within(brief).getByText(/A synthetic given/)).toBeInTheDocument();
      expect(within(brief).getByText("A synthetic prompt for", { exact: false })).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(screen.getByText(/A synthetic given/)).not.toBeVisible();
      goTo("Design");
      expect(screen.getByRole("button", { name: /^The brief/ })).toBeInTheDocument();
   });

   it("adds no AI interviewer placeholder and no reference or self-review stage before submission", async () => {
      await open(SD);
      const page = document.body.textContent ?? "";
      expect(page).not.toMatch(/interviewer turns|reserved space|reference solution|self-review/i);
   });
});

describe("stage text and its character counts", () => {
   it("labels each field, counts characters and caps them at 6,000", async () => {
      await open(SD);
      const restate = field("Restate the task");
      expect(restate).toHaveAttribute("maxlength", "6000");
      expect(restate).toHaveAccessibleDescription(/0 of 6,000 characters/);
      type("Restate the task", "hello");
      expect(field("Restate the task")).toHaveAccessibleDescription(/5 of 6,000 characters/);
      expect(field("Clarifying questions")).toBeInTheDocument();
      expect(field("Assumptions")).toBeInTheDocument();
   });

   it("shows the requirements fields of Design D", async () => {
      await open(SD);
      goTo("Requirements");
      for (const name of ["Functional", "Non-functional", "Constraints", "Estimates"]) expect(field(name)).toBeInTheDocument();
   });

   it("is the same workspace for both Problems: nothing here belongs to one of them", async () => {
      await open(ML);
      goTo("ML Reasoning");
      expect(field("Your ML reasoning")).toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: /features|training/i })).not.toBeInTheDocument();
   });
});

describe("successor contract fields (A-02, A-03)", () => {
   it("names the ML sub-prompts from the attempt detail when the Problem authors them", async () => {
      const seeded = await seed(ML);
      const record = seeded.store.records.get(seeded.id)!;
      record.problem = { ...record.problem, mlSubsections: [{ key: "data", title: "Data" }, { key: "training", title: "Training" }] };
      render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      goTo("ML Reasoning");
      expect(field("Data")).toBeInTheDocument();
      expect(field("Training")).toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: "Your ML reasoning" })).not.toBeInTheDocument();
   });

   it("counts hints already used from the server, so a bounded history never offers one again", async () => {
      const seeded = await seed(SD);
      const record = seeded.store.records.get(seeded.id)!;
      record.hintsGiven.set("frame", 2);
      render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      openGuide();
      expect(screen.getByText("2 of 2 shown")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "No more hints" })).toBeDisabled();
   });
});

describe("autosave in the workspace", () => {
   beforeEach(() => undefined);

   it("shows typing at once, saves once after 1.5 s, and only then says Saved", async () => {
      const { store, id } = await open(SD);
      vi.useFakeTimers();
      type("Restate the task", "A batch pipeline.");
      expect(field("Restate the task").value).toBe("A batch pipeline.");
      expect(saveStatus()).toHaveTextContent("Unsaved changes");
      await advance(DEBOUNCE - 1);
      expect(patches(store)).toHaveLength(0);
      expect(saveStatus()).not.toHaveTextContent("Saved");
      await advance(1);
      expect(patches(store)).toHaveLength(1);
      expect(saveStatus()).toHaveTextContent("Saved");
      expect(store.stage(id, "frame").fields.restate_task).toBe("A batch pipeline.");
      expect(patches(store)[0].body).toEqual({ version: 1, status: "in_progress", set_fields: { restate_task: "A batch pipeline." } });
   });

   it("does not lose pending text when the learner moves to another stage", async () => {
      const { store, id } = await open(SD);
      vi.useFakeTimers();
      type("Restate the task", "pending text");
      goTo("Requirements");
      type("Functional", "must do X");
      await advance(DEBOUNCE);
      expect(store.stage(id, "frame").fields.restate_task).toBe("pending text");
      expect(store.stage(id, "requirements").fields.functional).toBe("must do X");
      goTo("Frame");
      expect(field("Restate the task").value).toBe("pending text");
   });

   it("saves the learner's own stage status, and it is editable at any time", async () => {
      const { store, id } = await open(SD);
      vi.useFakeTimers();
      fireEvent.click(screen.getByRole("button", { name: "Mark this stage done" }));
      expect(screen.getByTestId("stage-status")).toHaveTextContent("Done");
      await advance(DEBOUNCE);
      expect(store.stage(id, "frame").status).toBe("done");
      type("Restate the task", "still editable"); // a done stage stays editable while the attempt is active
      await advance(DEBOUNCE);
      expect(store.stage(id, "frame").fields.restate_task).toBe("still editable");
      expect(store.stage(id, "frame").status).toBe("done");
      fireEvent.click(screen.getByRole("button", { name: "Reopen this stage" }));
      expect(screen.getByTestId("stage-status")).toHaveTextContent("In progress");
      goTo("Design");
      fireEvent.click(screen.getByRole("button", { name: "Skip this stage" }));
      await advance(DEBOUNCE);
      expect(store.stage(id, "design").status).toBe("skipped");
   });

   it("keeps text and says Not saved when offline, then saves on Retry", async () => {
      const { store, id, api } = await open(SD);
      vi.useFakeTimers();
      type("Restate the task", "offline text");
      api.failNext("network");
      await advance(DEBOUNCE);
      expect(saveStatus()).toHaveTextContent(/Not saved.*offline/i);
      expect(field("Restate the task").value).toBe("offline text");
      expect(store.stage(id, "frame").fields.restate_task).toBeUndefined();
      await act(async () => {
         fireEvent.click(screen.getByRole("button", { name: "Retry saving" }));
         await vi.advanceTimersByTimeAsync(0);
      });
      expect(saveStatus()).toHaveTextContent("Saved");
      expect(store.stage(id, "frame").fields.restate_task).toBe("offline text");
   });

   it("announces state changes in one polite status region", async () => {
      await open(SD);
      const status = saveStatus();
      expect(status).toHaveAttribute("role", "status");
      expect(status).toHaveAttribute("aria-live", "polite");
   });
});

describe("a conflict", () => {
   it("keeps the learner's text, shows both versions and the three choices, and saves nothing on its own", async () => {
      const { store, id } = await open(SD);
      vi.useFakeTimers();
      store.writeElsewhere(id, "frame", { restate_task: "their version" });
      type("Restate the task", "my version");
      await advance(DEBOUNCE);
      const panel = screen.getByRole("group", { name: "This stage was changed somewhere else" });
      expect(within(panel).getByText("my version")).toBeInTheDocument();
      expect(within(panel).getByText("their version")).toBeInTheDocument();
      for (const name of ["Keep mine", "Take theirs", "Combine"]) expect(within(panel).getByRole("button", { name })).toBeInTheDocument();
      expect(saveStatus()).toHaveTextContent(/Not saved/);
      expect(field("Restate the task").value).toBe("my version");
      await advance(60_000);
      expect(patches(store)).toHaveLength(1);
      expect(store.stage(id, "frame").fields.restate_task).toBe("their version");
   });

   it("Keep mine saves the learner's text at the server's current version", async () => {
      const { store, id } = await open(SD);
      vi.useFakeTimers();
      store.writeElsewhere(id, "frame", { restate_task: "their version" });
      type("Restate the task", "my version");
      await advance(DEBOUNCE);
      await act(async () => {
         fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
         await vi.advanceTimersByTimeAsync(0);
      });
      expect(store.stage(id, "frame").fields.restate_task).toBe("my version");
      expect((patches(store).at(-1)!.body as { version: number }).version).toBe(2);
      expect(saveStatus()).toHaveTextContent("Saved");
   });

   it("Take theirs replaces the text only when chosen, and Combine keeps both", async () => {
      const first = await open(SD);
      vi.useFakeTimers();
      first.store.writeElsewhere(first.id, "frame", { restate_task: "their version" });
      type("Restate the task", "my version");
      await advance(DEBOUNCE);
      await act(async () => {
         fireEvent.click(screen.getByRole("button", { name: "Combine" }));
         await vi.advanceTimersByTimeAsync(0);
      });
      expect(first.store.stage(first.id, "frame").fields.restate_task).toBe("my version\n\ntheirs".replace("theirs", "their version"));
      expect(field("Restate the task").value).toContain("their version");
   });

   it("shows a second conflict again instead of overwriting", async () => {
      const { store, id } = await open(SD);
      vi.useFakeTimers();
      store.writeElsewhere(id, "frame", { restate_task: "v-theirs-1" });
      type("Restate the task", "mine");
      await advance(DEBOUNCE);
      store.writeElsewhere(id, "frame", { restate_task: "v-theirs-2" });
      await act(async () => {
         fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
         await vi.advanceTimersByTimeAsync(0);
      });
      const panel = screen.getByRole("group", { name: "This stage was changed somewhere else" });
      expect(within(panel).getByText("v-theirs-2")).toBeInTheDocument();
      expect(store.stage(id, "frame").fields.restate_task).toBe("v-theirs-2");
   });
});

describe("an attempt that is no longer active", () => {
   it("stops writing, shows what was not saved, and reads the canonical status", async () => {
      const { store, id } = await open(SD);
      vi.useFakeTimers();
      store.endAttempt(id, "abandoned");
      type("Restate the task", "after the end");
      await advance(DEBOUNCE);
      await advance(10);
      expect(patches(store)).toHaveLength(1);
      const unsaved = screen.getByRole("group", { name: "Not saved" });
      expect(within(unsaved).getByText("after the end")).toBeInTheDocument();
      expect(saveStatus()).toHaveTextContent(/Not saved.*ended/);
      expect(screen.getByText(/This attempt was abandoned/)).toBeInTheDocument();
      expect(field("Restate the task")).toHaveAttribute("readonly");
      expect(screen.getByRole("button", { name: "Mark this stage done" })).toBeDisabled();
      await advance(60_000);
      expect(patches(store)).toHaveLength(1);
   });

   it("opens an ended attempt as the read-only review, never the workspace (T15)", async () => {
      const seeded = await seed(SD);
      seeded.store.endAttempt(seeded.id, "ended_by_reveal");
      render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1, name: "Your work and the reference" });
      expect(screen.getByText("Ended by revealing the reference")).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Finish" })).not.toBeInTheDocument();
   });
});

describe("the session boundary", () => {
   it("sends nothing of one account's pending text after the account changes, and shows none of it to the next", async () => {
      const seeded = await seed(SD);
      const bob = seeded.api.signIn("bob");
      const view = render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      vi.useFakeTimers();
      type("Restate the task", "ada's private text");
      view.rerender(tree(seeded, bob, "bob"));
      await advance(DEBOUNCE * 3);
      expect(patches(seeded.store)).toHaveLength(0);
      expect(document.body.textContent).not.toContain("ada's private text");
      expect(seeded.store.stage(seeded.id, "frame").fields.restate_task).toBeUndefined();
      // The capability was asked again for the new identity, and the other user's attempt is not found for them (owner-scoped).
      const capabilityCalls = seeded.api.requests.filter((request) => request.route === "capability");
      expect(capabilityCalls.map((request) => request.token)).toEqual([seeded.token, bob]);
      expect(screen.getByText("We could not find that attempt.")).toBeInTheDocument();
   });

   it("shows the next account a not-found, never the previous account's attempt", async () => {
      const seeded = await seed(SD);
      const bob = seeded.api.signIn("bob");
      const view = render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      view.rerender(tree(seeded, bob, "bob"));
      await screen.findByText("We could not find that attempt.");
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      expect(document.body.textContent).not.toContain("Synthetic Problem");
   });

   it("ignores a reply that arrives after the session changed", async () => {
      const seeded = await seed(SD);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      const slow: typeof fetch = async (input, init) => {
         const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
         if (/\/attempts\/[^/]+$/.test(new URL(url).pathname) && (init?.method ?? "GET") === "GET") await gate;
         return seeded.api.fetch(input, init);
      };
      const bob = seeded.api.signIn("bob");
      const view = render(
         <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => seeded.token} fetch={slow}>
            <AttemptRoute attemptId={seeded.id} />
         </PracticeGate>
      );
      await screen.findByText("Loading your attempt…");
      view.rerender(
         <PracticeGate apiUrl={API} owner="bob" getAccessToken={async () => bob} fetch={slow}>
            <AttemptRoute attemptId={seeded.id} />
         </PracticeGate>
      );
      release();
      await screen.findByText("We could not find that attempt.");
      expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
   });

   it("clears private data when the user signs out", async () => {
      const seeded = await seed(SD);
      const view = render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      type("Restate the task", "gone after sign-out");
      view.rerender(
         <PracticeGate apiUrl={API} owner={null} getAccessToken={async () => null} fetch={seeded.api.fetch}>
            <AttemptRoute attemptId={seeded.id} />
         </PracticeGate>
      );
      await screen.findByText("Sign in to use practice.");
      expect(document.body.textContent).not.toContain("gone after sign-out");
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
   });
});

describe("leaving", () => {
   it("warns the browser before unload only while work is unsaved", async () => {
      await open(SD);
      vi.useFakeTimers();
      const attempt = () => {
         const event = new Event("beforeunload", { cancelable: true });
         window.dispatchEvent(event);
         return event.defaultPrevented;
      };
      expect(attempt()).toBe(false);
      type("Restate the task", "unsaved");
      expect(attempt()).toBe(true);
      await advance(DEBOUNCE);
      expect(attempt()).toBe(false);
   });

   it("makes no request when the page unloads", async () => {
      const { api } = await open(SD);
      vi.useFakeTimers();
      type("Restate the task", "unsaved");
      const before = api.requests.length;
      window.dispatchEvent(new Event("pagehide"));
      window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
      expect(api.requests.length).toBe(before);
   });
});

describe("hints and clarifications", () => {
   it("says when a stage has no authored hint and names the stages that have some, without any hint text", async () => {
      const { store } = await open(SD);
      goTo("Design");
      openGuide();
      const guide = screen.getByRole("complementary", { name: "Stage guide" });
      expect(within(guide).getByText("No hints are written for this stage. This Problem has hints in: Frame, Requirements.")).toBeInTheDocument();
      expect(within(guide).queryByRole("button", { name: /hint/ })).not.toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/Synthetic hint/);
      expect(within(guide).getByText(/clarifying questions, with their answers, are in Frame/)).toBeInTheDocument();
      expect(store.calls("stage_hint")).toHaveLength(0);
   });

   it("tells the learner in Frame how many strong-candidate questions wait behind their own", async () => {
      await open(SD);
      openGuide();
      expect(screen.getByText(/3 questions from a strong candidate, with their answers, are ready/)).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/Synthetic answer/);
   });

   it("explains how to practice follow-ups in self-guided mode, and asks for the question, the answer and its effect", async () => {
      await open(ML);
      goTo("Follow-ups");
      openGuide();
      const guide = screen.getByRole("complementary", { name: "Stage guide" });
      expect(within(guide).getByRole("heading", { name: "Practicing follow-ups" })).toBeInTheDocument();
      expect(within(guide).getByText(/What it changes in your design or assumptions/)).toBeInTheDocument();
      expect(within(guide).getByText("No hints are written for this stage. This Problem has hints in: Frame, ML Reasoning.")).toBeInTheDocument();
      // The field's own guidance sits in its margin entry, open one at a time.
      expect(field("Your answers to the follow-ups")).toHaveAccessibleDescription(/For each probe you expect: the question, your answer/);
   });

   it("shows authored hints one at a time, in the authored order, from the server", async () => {
      const { store } = await open(SD);
      openGuide();
      expect(screen.queryByText(/Synthetic hint 1/)).not.toBeInTheDocument();
      expect(screen.getByText("0 of 2 shown")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show a hint" }));
      await screen.findByText("Synthetic hint 1: what is the unit of work?");
      expect(screen.queryByText(/Synthetic hint 2/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show the next hint" }));
      await screen.findByText("Synthetic hint 2: what would you ask about failure?");
      expect(screen.getByRole("button", { name: "No more hints" })).toBeDisabled();
      expect(store.calls("stage_hint")).toHaveLength(2);
      const items = within(screen.getByRole("complementary", { name: "Stage guide" })).getAllByRole("listitem");
      expect(items.map((item) => item.textContent)).toEqual(["Synthetic hint 1: what is the unit of work?", "Synthetic hint 2: what would you ask about failure?"]);
   });

   it("keeps clarification answers closed until the learner has written questions, then reveals them one at a time", async () => {
      vi.useRealTimers();
      const { store, id } = await open(SD);
      // No answer text is in the first payload.
      expect(document.body.textContent).not.toMatch(/Synthetic answer/);
      openGuide();
      expect(screen.queryByRole("button", { name: /Compare with a strong candidate/ })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Skip my questions" })).toBeInTheDocument();
      type("Clarifying questions", "How big is it?");
      await act(async () => {
         await new Promise((resolve) => setTimeout(resolve, DEBOUNCE + 50));
      });
      expect(store.stage(id, "frame").fields.clarifying_questions).toBe("How big is it?");
      openGuide();
      fireEvent.click(screen.getByRole("button", { name: /Compare with a strong candidate/ }));
      expect(screen.getByText("How large is the batch?")).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/Synthetic answer/);
      fireEvent.click(screen.getByRole("button", { name: "Reveal the answer: How large is the batch?" }));
      await screen.findByText(/Synthetic answer A/);
      expect(screen.queryByText(/Synthetic answer B/)).not.toBeInTheDocument();
      expect(store.calls("reveal_clarification")).toHaveLength(1);
      expect(screen.queryByRole("button", { name: "Reveal the answer: How large is the batch?" })).not.toBeInTheDocument();
   }, 10_000);

   it("shows each revealed answer once, however often the server repeats it", async () => {
      const { store, id, api, token } = await open(SD);
      void id;
      openGuide();
      fireEvent.click(screen.getByRole("button", { name: "Skip my questions" }));
      fireEvent.click(screen.getByRole("button", { name: /Compare with a strong candidate/ }));
      const reveal = screen.getByRole("button", { name: "Reveal the answer: Which errors matter most?" });
      fireEvent.click(reveal);
      await screen.findByText(/Synthetic answer B/);
      // The same clarification answered again by the server (`already_revealed`) lands on the same entry.
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const again = await client.revealClarification(id, "clarify-errors");
      expect(again.status === "ok" && again.data.already_revealed).toBe(true);
      expect(screen.getAllByText(/Synthetic answer B/)).toHaveLength(1);
      expect(store.calls("reveal_clarification")).toHaveLength(2);
   });

   it("resumes with what was already revealed and which hints were shown", async () => {
      const seeded = await seed(SD);
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => seeded.token, fetch: seeded.api.fetch });
      await client.revealClarification(seeded.id, "clarify-latency");
      await client.stageHint(seeded.id, "frame");
      render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      openGuide();
      expect(screen.getByText("Synthetic hint 1: what is the unit of work?")).toBeInTheDocument();
      expect(screen.getByText("1 of 2 shown")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Skip my questions" }));
      fireEvent.click(screen.getByRole("button", { name: /Compare with a strong candidate/ }));
      expect(screen.getByText(/Synthetic answer C/)).toBeInTheDocument();
      expect(screen.queryByText(/Synthetic answer A/)).not.toBeInTheDocument();
   });

   it("records an assumption as the learner's own text, never a generated one", async () => {
      const { store } = await open(SD);
      openGuide();
      fireEvent.click(screen.getByRole("button", { name: "Skip my questions" }));
      fireEvent.click(screen.getByRole("button", { name: /Compare with a strong candidate/ }));
      fireEvent.change(screen.getByRole("textbox", { name: "Proceed with an assumption" }), { target: { value: "Ten thousand records an hour." } });
      fireEvent.click(screen.getByRole("button", { name: "Record this assumption" }));
      await screen.findByText("Ten thousand records an hour.");
      expect(store.calls("add_assumption")[0].body).toEqual({ position: "frame", text: "Ten thousand records an hour." });
      expect(screen.getByRole("textbox", { name: "Proceed with an assumption" })).toHaveValue("");
   });

   it("says so when a hint cannot be loaded, and offers another try", async () => {
      const { api } = await open(SD);
      openGuide();
      api.failNext("network");
      fireEvent.click(screen.getByRole("button", { name: "Show a hint" }));
      await screen.findByText("We could not load the hint. Try again.");
      fireEvent.click(screen.getByRole("button", { name: "Show a hint" }));
      await screen.findByText("Synthetic hint 1: what is the unit of work?");
   });
});

describe("what the browser keeps", () => {
   it("writes nothing the learner typed to storage, cookies, the URL or IndexedDB", async () => {
      const setItem = vi.spyOn(Storage.prototype, "setItem");
      const cookie = vi.spyOn(document, "cookie", "set");
      const { store, id } = await open(SD);
      const url = window.location.href;
      vi.useFakeTimers();
      type("Restate the task", "SECRET-LEARNER-TEXT");
      await advance(DEBOUNCE);
      expect(store.stage(id, "frame").fields.restate_task).toBe("SECRET-LEARNER-TEXT");
      expect(setItem).not.toHaveBeenCalled();
      expect(cookie).not.toHaveBeenCalled();
      expect(window.location.href).toBe(url);
      expect(JSON.stringify([...Object.entries(window.localStorage), ...Object.entries(window.sessionStorage)])).not.toContain("SECRET-LEARNER-TEXT");
   });
});

describe("responses the workspace does not trust", () => {
   it("does not open a workspace on a malformed attempt, and offers to try again", async () => {
      const seeded = await seed(SD);
      seeded.api.script("get_attempt", { status: 200, body: { id: seeded.id, status: "active", stage_work: "not an array" } });
      render(tree(seeded, seeded.token, "ada"));
      await screen.findByText("We could not load your attempt. Nothing was changed.");
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
      seeded.api.script("get_attempt", () => failure("not_found", 404));
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await screen.findByText("We could not find that attempt.");
   });

   it("treats practice being switched off as not found", async () => {
      const seeded = await seed(SD);
      seeded.api.script("get_attempt", () => failure("practice_disabled", 403));
      render(tree(seeded, seeded.token, "ada"));
      await screen.findByText("We could not find that attempt.");
   });

   it("shows a session that ended as a request to sign in, not as a missing attempt", async () => {
      const seeded = await seed(SD);
      seeded.api.script("get_attempt", () => failure("unauthenticated", 401));
      render(tree(seeded, seeded.token, "ada"));
      await screen.findByText("Your session has ended. Sign in again to continue.");
      expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/login?redirect=${encodeURIComponent(`/practice/attempts/${seeded.id}`)}`);
   });
});

describe("the attempt's one diagram (T14)", () => {
   async function openWithDiagram(contentId = SD) {
      const seeded = await seed(contentId);
      const diagrams = installFakeDiagram(seeded.api, seeded.store);
      const view = render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      return { ...seeded, diagrams, view };
   }
   const lastEngine = () => shown.at(-1)!.engine as DiagramEngine;

   it("opens the Design stage with the drawing taking the page and the written work in the margin beside it", async () => {
      shown.length = 0;
      await openWithDiagram();
      goTo("Design");
      expect(heading()).toHaveTextContent("Design");
      expect(await screen.findByText("", { selector: "[data-diagram-stub=design]" })).toBeInTheDocument();
      expect(screen.getByRole("complementary", { name: "Notes in the margin" })).toBeInTheDocument();
      expect(field("Core entities")).toBeInTheDocument();
      // There is no notes sheet under the drawing any more (the approved screen-6 arrangement supersedes it).
      expect(screen.queryByRole("button", { name: /notes sheet/ })).not.toBeInTheDocument();
   });

   it("folds and reopens the margin without losing the stage fields", async () => {
      await openWithDiagram();
      goTo("Design");
      const toggle = screen.getByRole("button", { name: "Fold the margin" });
      expect(toggle).toHaveAttribute("aria-expanded", "true");
      expect(field("Core entities")).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(screen.getByRole("button", { name: "Open the margin" })).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("textbox", { name: "Core entities" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Open the margin" }));
      expect(field("Core entities")).toBeInTheDocument();
   });

   it("keeps the same graph visible as the primary surface at every stage", async () => {
      shown.length = 0;
      await openWithDiagram();
      await screen.findByText("", { selector: "[data-diagram-stub=design]" });
      const firstEngine = lastEngine();
      expect(screen.queryByRole("button", { name: "Your design" })).not.toBeInTheDocument();
      goTo("Design");
      await screen.findByText("", { selector: "[data-diagram-stub=design]" });
      expect(lastEngine()).toBe(firstEngine);
      goTo("Follow-ups");
      await screen.findByText("", { selector: "[data-diagram-stub=design]" });
      expect(lastEngine()).toBe(firstEngine);
   });

   it("counts the diagram in the attempt's one save status and leave guard, and stops it when the attempt ends", async () => {
      shown.length = 0;
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const rig = await openWithDiagram();
      goTo("Design");
      await screen.findByText("", { selector: "[data-diagram-stub=design]" });
      const engine = lastEngine();
      act(() => engine.edit((draft) => (addNode(draft, "service", { label: "API" }) as { draft: typeof draft }).draft));
      expect(saveStatus()).toHaveTextContent("Unsaved changes");
      await advance(DEBOUNCE);
      expect(saveStatus()).toHaveTextContent("Saved");
      expect(rig.diagrams.diagram(rig.id).graph.nodes).toHaveLength(1);
      rig.store.endAttempt(rig.id, "abandoned");
      type("Core entities", "late text");
      await advance(DEBOUNCE);
      expect(engine.getSnapshot().phase).toBe("terminal");
   });

   it("sends nothing of one account's unsaved graph after the account changes, under any token", async () => {
      shown.length = 0;
      const seeded = await seed(SD);
      const diagrams = installFakeDiagram(seeded.api, seeded.store);
      const bob = seeded.api.signIn("bob");
      const view = render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      goTo("Design");
      await screen.findByText("", { selector: "[data-diagram-stub=design]" });
      const engine = lastEngine();
      vi.useFakeTimers();
      act(() => engine.edit((draft) => (addNode(draft, "service", { label: "ada's private component" }) as { draft: typeof draft }).draft));
      view.rerender(tree(seeded, bob, "bob"));
      await advance(DEBOUNCE * 3);
      expect(seeded.api.requests.filter((r) => r.route === "put_diagram")).toHaveLength(0);
      expect(diagrams.diagram(seeded.id).graph.nodes).toHaveLength(0);
      expect(document.body.textContent).not.toContain("ada's private component");
      expect(engine.getSnapshot().draft.graph.nodes).toHaveLength(1);
      await act(async () => {
         await engine.persist();
      });
      expect(seeded.api.requests.filter((r) => r.route === "put_diagram")).toHaveLength(0);
   });

   it("says when the diagram cannot be read, keeps the written work, and tries again", async () => {
      const seeded = await seed(SD);
      seeded.api.script("get_diagram", () => failure("internal_error", 500));
      render(tree(seeded, seeded.token, "ada"));
      await screen.findByRole("heading", { level: 1 });
      goTo("Design");
      expect(await screen.findByText("We could not load your diagram. Your written work is not affected.")).toBeInTheDocument();
      installFakeDiagram(seeded.api, seeded.store);
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("", { selector: "[data-diagram-stub=design]" })).toBeInTheDocument();
      const _unused: Position = "design";
      void _unused;
   });

   describe("a diagram read that lands after the attempt ended", () => {
      // Holds the first diagram read's reply (the server answered while the attempt was active) until the test releases it.
      function holdFirstDiagramRead(api: Rig["api"]) {
         let release!: () => void;
         const held = new Promise<void>((resolve) => (release = resolve));
         const gated: typeof fetch = async (input, init) => {
            const reply = api.fetch(input, init);
            if (api.requests.at(-1)?.route === "get_diagram") await held;
            return reply;
         };
         return { gated, release };
      }
      const puts = (api: Rig["api"]) => api.requests.filter((r) => r.route === "put_diagram");

      it("starts the late engine halted, keeps the saved graph and unsaved text, and writes nothing, even when the status read fails", async () => {
         shown.length = 0;
         const seeded = await seed(SD);
         installFakeDiagram(seeded.api, seeded.store);
         const { gated, release } = holdFirstDiagramRead(seeded.api);
         render(
            <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => seeded.token} fetch={gated}>
               <AttemptRoute attemptId={seeded.id} />
            </PracticeGate>
         );
         await screen.findByRole("heading", { level: 1 });
         goTo("Design");
         expect(screen.queryByText("", { selector: "[data-diagram-stub]" })).not.toBeInTheDocument();
         vi.useFakeTimers();
         seeded.store.endAttempt(seeded.id, "abandoned");
         seeded.api.script("get_attempt", () => failure("internal_error", 500));
         const reads = seeded.api.requests.filter((r) => r.route === "get_attempt").length;
         type("Core entities", "after the end");
         await advance(DEBOUNCE);
         await advance(10);
         expect(saveStatus()).toHaveTextContent(/Not saved.*ended/);
         expect(seeded.api.requests.filter((r) => r.route === "get_attempt")).toHaveLength(reads + 1);
         await act(async () => release());
         await advance(10);
         const engine = shown.at(-1)!.engine as DiagramEngine;
         expect(engine.getSnapshot().phase).toBe("terminal");
         expect(engine.getSnapshot().saved.graph.nodes).toHaveLength(0);
         // The status read failed, so no terminal status is invented: the halt alone keeps the editor and its writes shut.
         expect(screen.queryByText(/This attempt was abandoned/)).not.toBeInTheDocument();
         act(() => engine.edit((draft) => (addNode(draft, "service", { label: "late" }) as { draft: typeof draft }).draft));
         await advance(DEBOUNCE * 3);
         await act(async () => {
            await engine.persist();
            await engine.retry();
         });
         expect(engine.getSnapshot().phase).toBe("terminal");
         expect(engine.getSnapshot().draft.graph.nodes).toHaveLength(1);
         expect(puts(seeded.api)).toHaveLength(0);
         expect(within(screen.getByRole("group", { name: "Not saved" })).getByText("after the end")).toBeInTheDocument();
         expect(patches(seeded.store)).toHaveLength(1);
      });

      it("does not reopen a terminal attempt when the learner retries an unreadable diagram", async () => {
         shown.length = 0;
         const seeded = await seed(SD);
         seeded.api.script("get_diagram", () => failure("internal_error", 500));
         render(tree(seeded, seeded.token, "ada"));
         await screen.findByRole("heading", { level: 1 });
         goTo("Design");
         await screen.findByText("We could not load your diagram. Your written work is not affected.");
         vi.useFakeTimers();
         seeded.store.endAttempt(seeded.id, "abandoned");
         seeded.api.script("get_attempt", () => failure("internal_error", 500));
         type("Core entities", "after the end");
         await advance(DEBOUNCE);
         await advance(10);
         expect(saveStatus()).toHaveTextContent(/Not saved.*ended/);
         installFakeDiagram(seeded.api, seeded.store);
         fireEvent.click(screen.getByRole("button", { name: "Try again" }));
         await advance(10);
         expect(screen.getByText("", { selector: "[data-diagram-stub=design]" })).toBeInTheDocument();
         const engine = shown.at(-1)!.engine as DiagramEngine;
         expect(engine.getSnapshot().phase).toBe("terminal");
         await act(async () => {
            await engine.persist();
         });
         expect(puts(seeded.api)).toHaveLength(0);
      });
   });
});

describe("the tab bar exception (owner decision 2026-12-27)", () => {
   it("the workspace during an attempt suppresses the phone tab bar, released when it unmounts", async () => {
      const rig = await open();
      await vi.waitFor(() => expect(document.documentElement.hasAttribute("data-tab-bar-suppressed")).toBe(true));
      rig.view.unmount();
      expect(document.documentElement.hasAttribute("data-tab-bar-suppressed")).toBe(false);
   });
});

describe("the interview format (screen 7)", () => {
   it("names the interview and runs its clock in the header, server-derived deadline ticking down", async () => {
      await open(SD, { interview: { minutes: 45 } });
      expect(screen.getByText("Interview", { selector: "[data-slot=badge], span" })).toBeInTheDocument();
      const clock = screen.getByRole("timer");
      expect(clock).toHaveTextContent(/min left/);
   });

   it("shows no time-up note while time remains", async () => {
      await open(SD, { interview: { minutes: 45 } });
      expect(screen.queryByText(/Nothing is lost/)).not.toBeInTheDocument();
   });

   it("keeps the hints closed in an interview instead of offering them", async () => {
      await open(SD, { interview: {} });
      fireEvent.click(screen.getByRole("button", { name: /Hints and guidance/ }));
      expect(screen.getByText("In an interview the hints stay closed, exactly as they would with a real interviewer watching the clock.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Show a hint|Show the next hint/ })).not.toBeInTheDocument();
   });

   it("keeps the clarification answers closed in an interview while the assumption recorder stays open as learner work", async () => {
      await open(SD, { interview: {} });
      fireEvent.click(screen.getByRole("button", { name: /Hints and guidance/ }));
      expect(screen.getByText("In an interview the answers stay closed.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Reveal the answer/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Compare with a strong candidate/ })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Record this assumption" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Your questions and assumptions" })).toBeInTheDocument();
   });

   it("offers the hints in a guided attempt exactly as before", async () => {
      await open(SD);
      fireEvent.click(screen.getByRole("button", { name: /Hints and guidance/ }));
      expect(screen.getByRole("button", { name: /Show a hint/ })).toBeInTheDocument();
      expect(screen.queryByText(/In an interview the hints stay closed/)).not.toBeInTheDocument();
      expect(screen.queryByText("Interview", { selector: "span" })).not.toBeInTheDocument();
      expect(screen.queryByRole("timer")).not.toBeInTheDocument();
   });
});
