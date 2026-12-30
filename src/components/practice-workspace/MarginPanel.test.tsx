import type { ComponentProps, ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import { installFakeDiagram } from "@/lib/practice-graph/fakeDiagram";
import { addEdge, addNode, updateEdge } from "@/lib/practice-graph/model";
import type { GraphEditor } from "@/components/practice-graph/useGraphEditor";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// The canvas view (React Flow) is stubbed; the editor state object is captured so a test can drive selection
// exactly as picking on the canvas would. The margin itself is the production composition.
const editors: GraphEditor[] = [];
const namingAdds: (((id: string) => void) | null)[] = [];
vi.mock("@/components/practice-graph/DiagramEditor", async () => {
   const { createElement } = await import("react");
   return {
      DiagramEditorView: (props: { editor: GraphEditor; canvasOverlay?: ReactNode; onNamingAdd?: (id: string) => void }) => {
         editors.push(props.editor);
         namingAdds.push(props.onNamingAdd ?? null);
         return createElement("div", null, props.canvasOverlay, createElement("div", { "data-diagram-stub": "design" }));
      },
      default: () => null,
   };
});
vi.mock("@/components/practice-workspace/MarginBoardLoader", async () => {
   const { MarginBoard } = await import("@/components/practice-workspace/MarginBoard");
   return { MarginBoardLoader: MarginBoard };
});

import { AttemptRoute } from "./AttemptRoute";
import { PracticeGate } from "./PracticeGate";

const API = "https://api.example.test";
const SD = "problem.llm-attribute-extraction-pipeline";

afterEach(() => {
   vi.restoreAllMocks();
});

async function open() {
   const api = createFakePracticeApi();
   const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
   installFakeDiagram(api, store);
   const token = api.signIn("ada");
   const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
   const created = await client.createAttempt({ content_id: SD, mode: "self", target_seniority: "senior" }, "seed-key-aaaaaaaaaaaa");
   if (created.status !== "ok") throw new Error("seed failed");
   render(
      <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
         <AttemptRoute attemptId={created.data.id} />
      </PracticeGate>,
   );
   await screen.findByRole("heading", { level: 1 });
   await screen.findByText("", { selector: "[data-diagram-stub=design]" });
   const editor = editors.at(-1)!;
   act(() => editor.apply((draft) => addNode(draft, "service", { label: "Loans service", at: { x: 100, y: 100 } })));
   act(() => editor.apply((draft) => addNode(draft, "database", { label: "Loans database", at: { x: 100, y: 260 } })));
   return { api, store, id: created.data.id, editor: () => editors.at(-1)!, namingAdd: () => namingAdds.at(-1)! };
}

const margin = () => screen.getByRole("complementary", { name: "Notes in the margin" });

describe("the margin of the approved screen-6 arrangement", () => {
   it("opens the part's note in the margin when the part is picked on the canvas", async () => {
      const { editor } = await open();
      const node = editor().draft.graph.nodes.find((n) => n.label === "Loans service")!;
      act(() => editor().select({ kind: "node", id: node.id }));
      const entry = within(margin()).getByRole("button", { name: /^Loans service/ });
      expect(entry).toHaveAttribute("aria-expanded", "true");
      expect(within(margin()).getByRole("textbox", { name: /explanation/i })).toBeInTheDocument();
   });

   it("picking the part's entry in the margin selects it on the canvas, one shared selection", async () => {
      const { editor } = await open();
      const node = editor().draft.graph.nodes.find((n) => n.label === "Loans database")!;
      fireEvent.click(within(margin()).getByRole("button", { name: /^Loans database/ }));
      expect(editor().selection).toEqual({ kind: "node", id: node.id });
   });

   it("keeps one entry open at a time, and text typed in a closed entry is kept", async () => {
      await open();
      // The stage's first written field starts open, so the skip link always has a target.
      fireEvent.change(screen.getByRole("textbox", { name: "Restate the task" }), { target: { value: "kept while closed" } });
      fireEvent.click(within(margin()).getByRole("button", { name: /^Clarifying questions/ }));
      expect(screen.queryByRole("textbox", { name: "Restate the task" })).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Clarifying questions" })).toBeInTheDocument();
      fireEvent.click(within(margin()).getByRole("button", { name: /^Restate the task/ }));
      expect(screen.getByRole("textbox", { name: "Restate the task" })).toHaveValue("kept while closed");
   });

   it("shows the deterministic diagram summary when nothing is picked", async () => {
      await open();
      expect(within(margin()).getByText("2 components, 0 connections, 2 not yet explained.")).toBeInTheDocument();
   });

   it("switches between the notes and the Outline, the contract's keyboard editing surface", async () => {
      await open();
      fireEvent.click(within(margin()).getByRole("button", { name: "Outline" }));
      expect(within(margin()).queryByRole("button", { name: /^Restate the task/ })).not.toBeInTheDocument();
      expect(within(margin()).getByRole("searchbox", { name: "Search the outline" })).toBeInTheDocument();
      fireEvent.click(within(margin()).getByRole("button", { name: "Notes" }));
      expect(within(margin()).getByRole("button", { name: /^Restate the task/ })).toBeInTheDocument();
   });

   it("folds to a strip of part icons, and a part icon unfolds the margin with that note open", async () => {
      const { editor, namingAdd } = await open();
      fireEvent.click(screen.getByRole("button", { name: "Fold the margin" }));
      expect(screen.queryByRole("button", { name: "Fold the margin" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Restate the task/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Loans service: open its note/ }));
      expect(screen.getByRole("complementary", { name: "Notes in the margin" })).toBeInTheDocument();
      const node = editor().draft.graph.nodes.find((n) => n.label === "Loans service")!;
      expect(editor().selection).toEqual({ kind: "node", id: node.id });
      expect(within(margin()).getByRole("button", { name: /^Loans service/ })).toHaveAttribute("aria-expanded", "true");
   });

   it("keeps the written work usable while the diagram failed to load", async () => {
      const api = createFakePracticeApi();
      const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
      installFakeDiagram(api, store);
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const created = await client.createAttempt({ content_id: SD, mode: "self", target_seniority: "senior" }, "seed-key-aaaaaaaaaaaa");
      if (created.status !== "ok") throw new Error("seed failed");
      api.script("get_diagram", () => ({ status: 500, body: { error: "internal_error" } }));
      render(
         <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
            <AttemptRoute attemptId={created.data.id} />
         </PracticeGate>,
      );
      await screen.findByRole("heading", { level: 1 });
      fireEvent.click(within(screen.getByRole("navigation", { name: "Interview stages" })).getByRole("button", { name: /^Design/ }));
      await screen.findByText(/We could not load your diagram/);
      // The margin is present without an editor: every stage field is still there to write in (the first starts open).
      fireEvent.change(screen.getByRole("textbox", { name: "Core entities" }), { target: { value: "still writable" } });
      expect(screen.getByRole("textbox", { name: "Core entities" })).toHaveValue("still writable");
   });

   it("never remounts the margin when the diagram read finishes: focus, the open entry and the view survive", async () => {
      const api = createFakePracticeApi();
      const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
      installFakeDiagram(api, store);
      const token = api.signIn("ada");
      const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
      const created = await client.createAttempt({ content_id: SD, mode: "self", target_seniority: "senior" }, "seed-key-aaaaaaaaaaaa");
      if (created.status !== "ok") throw new Error("seed failed");
      // The diagram read hangs until the test releases it, so the margin is in use while the diagram is still loading.
      let release!: (value: never) => void;
      const gate = new Promise((resolve) => {
         release = resolve;
      });
      const realFetch = api.fetch;
      const delayedFetch: typeof realFetch = async (input, init) => {
         if (String(input).includes("/diagram")) await gate;
         return realFetch(input, init);
      };
      render(
         <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={delayedFetch}>
            <AttemptRoute attemptId={created.data.id} />
         </PracticeGate>,
      );
      await screen.findByText(/Loading your diagram/);
      fireEvent.change(await screen.findByRole("textbox", { name: "Restate the task" }), { target: { value: "typed while loading" } });
      fireEvent.click(within(screen.getByRole("complementary", { name: "Notes in the margin" })).getByRole("button", { name: /^Clarifying questions/ }));
      const field = screen.getByRole("textbox", { name: "Clarifying questions" });
      field.focus();
      expect(document.activeElement).toBe(field);
      // The read finishes: the margin is the same tree, so the textarea keeps focus and the view is untouched.
      act(() => release(undefined as never));
      await screen.findByText("", { selector: "[data-diagram-stub=design]" });
      expect(document.activeElement).toBe(field);
      expect(screen.getByRole("textbox", { name: "Clarifying questions" })).toBeInTheDocument();
      fireEvent.click(within(screen.getByRole("complementary", { name: "Notes in the margin" })).getByRole("button", { name: /^Restate the task/ }));
      expect(screen.getByRole("textbox", { name: "Restate the task" })).toHaveValue("typed while loading");
   });

   it("keeps the status, save trouble and stage navigation in reach in the Outline view", async () => {
      await open();
      fireEvent.click(within(margin()).getByRole("button", { name: "Outline" }));
      expect(within(margin()).getByTestId("stage-status")).toBeInTheDocument();
      expect(within(margin()).getByRole("button", { name: /Continue to/ })).toBeInTheDocument();
      expect(within(margin()).getByRole("button", { name: "Mark this stage done" })).toBeInTheDocument();
   });

   it("switching stage with a part's note open starts the new stage's first written field open", async () => {
      const { editor } = await open();
      const node = editor().draft.graph.nodes.find((n) => n.label === "Loans service")!;
      act(() => editor().select({ kind: "node", id: node.id }));
      expect(within(margin()).getByRole("button", { name: /^Loans service/ })).toHaveAttribute("aria-expanded", "true");
      fireEvent.click(within(screen.getByRole("navigation", { name: "Interview stages" })).getByRole("button", { name: /^Design/ }));
      await screen.findByRole("textbox", { name: "Core entities" });
      expect(within(margin()).getByRole("button", { name: /^Core entities/ })).toHaveAttribute("aria-expanded", "true");
   });

   it("the folded strip shows a save problem and opens the margin to resolve it", async () => {
      const { api } = await open();
      fireEvent.change(screen.getByRole("textbox", { name: "Restate the task" }), { target: { value: "unsaved words" } });
      api.script("patch_stage", () => ({ status: 500, body: { error: "internal_error" } }));
      // Let the autosave fire and fail.
      await vi.waitFor(() => expect(within(margin()).queryByRole("group", { name: "Save problem" })).toBeInTheDocument(), { timeout: 8000 });
      fireEvent.click(screen.getByRole("button", { name: "Fold the margin" }));
      expect(within(margin()).queryByRole("group", { name: "Save problem" })).not.toBeInTheDocument();
      const alertButton = screen.getByRole("button", { name: /There is a save problem/ });
      fireEvent.click(alertButton);
      expect(within(margin()).getByRole("group", { name: "Save problem" })).toBeInTheDocument();
   });

   it("the folded strip shows no warning in the ordinary saved state", async () => {
      await open();
      fireEvent.change(screen.getByRole("textbox", { name: "Restate the task" }), { target: { value: "saved words" } });
      // The save succeeds (the fake server is healthy): the strip must not cry wolf.
      await vi.waitFor(() => expect(screen.getByText("Saved", { exact: true })).toBeInTheDocument(), { timeout: 8000 });
      fireEvent.click(screen.getByRole("button", { name: "Fold the margin" }));
      expect(screen.queryByRole("button", { name: /There is a save problem/ })).not.toBeInTheDocument();
   });

   it("adding a part unfolds the folded margin straight onto its note, so the naming focus has somewhere to land", async () => {
      const { editor, namingAdd } = await open();
      fireEvent.click(screen.getByRole("button", { name: "Fold the margin" }));
      expect(within(margin()).queryByRole("textbox", { name: "Name" })).not.toBeInTheDocument();
      act(() => {
         const result = editor().apply((draft) => addNode(draft, "service", { label: "Inventory service", at: { x: 300, y: 100 } }), { select: (r) => ({ kind: "node", id: r.id }) });
         if (result.ok) namingAdd()((result as { id: string }).id);
      });
      // The margin unfolds by itself and the new part's note is open.
      await vi.waitFor(() => expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument());
      const node = editor().draft.graph.nodes.find((n) => n.label === "Inventory service")!;
      expect(document.querySelector(`[data-margin-note="${node.id}"]`)).not.toBeNull();
   });

   it("adding a part with the Outline view open switches to the notes and opens its note", async () => {
      const { editor, namingAdd } = await open();
      fireEvent.click(within(margin()).getByRole("button", { name: "Outline" }));
      expect(within(margin()).getByRole("searchbox", { name: "Search the outline" })).toBeInTheDocument();
      act(() => {
         const result = editor().apply((draft) => addNode(draft, "service", { label: "Billing service", at: { x: 300, y: 100 } }), { select: (r) => ({ kind: "node", id: r.id }) });
         if (result.ok) namingAdd()((result as { id: string }).id);
      });
      await vi.waitFor(() => expect(within(margin()).queryByRole("searchbox", { name: "Search the outline" })).not.toBeInTheDocument());
      const node = editor().draft.graph.nodes.find((n) => n.label === "Billing service")!;
      expect(document.querySelector(`[data-margin-note="${node.id}"]`)).not.toBeNull();
   });

   it("typed-but-unrecorded assumption text survives the accordion closing the guide entry", async () => {
      const { editor } = await open();
      // reveal the guide (it sits in the accordion as its own entry)
      const guideBtn = within(margin()).getByRole("button", { name: /hints and guidance/i });
      fireEvent.click(guideBtn);
      fireEvent.click(await within(margin()).findByRole("button", { name: "Skip my questions" }));
      const area = await within(margin()).findByLabelText(/proceed with an assumption/i);
      fireEvent.change(area, { target: { value: "Assuming 10k rps." } });
      // closing the guide's accordion entry unmounts it — the typed text must survive
      fireEvent.click(guideBtn);
      expect(within(margin()).queryByLabelText(/proceed with an assumption/i)).toBeNull();
      fireEvent.click(guideBtn);
      const again = within(margin()).getByLabelText(/proceed with an assumption/i);
      expect((again as HTMLTextAreaElement).value).toBe("Assuming 10k rps.");
   });

   it("the strip's part icon answers with the notes view even when folded from the Outline", async () => {
      const { editor } = await open();
      fireEvent.click(within(margin()).getByRole("button", { name: "Outline" }));
      expect(margin().querySelector(".pg-outline")).not.toBeNull();
      // fold
      fireEvent.click(within(margin()).getByRole("button", { name: /fold/i }));
      const icon = await screen.findByRole("button", { name: "Loans service: open its note" });
      fireEvent.click(icon);
      // margin open again, in notes, with the part's note open — not the Outline it was folded from
      expect(margin().querySelector(".pg-outline")).toBeNull();
      expect(within(margin()).getByRole("textbox", { name: /explanation/i })).toBeInTheDocument();
   });

   it("adding through the Outline's own form keeps the Outline open and focus inside it", async () => {
      const { editor } = await open();
      fireEvent.click(within(margin()).getByRole("button", { name: "Outline" }));
      const outline = margin().querySelector(".pg-outline")!;
      const name = within(outline as HTMLElement).getByLabelText("Name", { exact: true });
      fireEvent.change(name, { target: { value: "Payments service" } });
      const submit = within(outline as HTMLElement).getByRole("button", { name: "Add component" });
      submit.focus();
      fireEvent.submit(submit.closest("form")!);
      expect(editor().draft.graph.nodes.some((n) => n.label === "Payments service")).toBe(true);
      // The learner stays in the Outline: no switch to the notes, focus never leaves it.
      expect(within(margin()).getByRole("searchbox", { name: "Search the outline" })).toBeInTheDocument();
      expect((outline as HTMLElement).contains(document.activeElement)).toBe(true);
      expect(document.querySelector("[data-margin-note]")).toBeNull();
   });

   it("the diagram's first population never unfolds a folded margin", async () => {
      const { editor, namingAdd } = await open();
      fireEvent.click(screen.getByRole("button", { name: "Fold the margin" }));
      // Restoring a part through undo does not select it — the margin stays folded.
      const node = editor().draft.graph.nodes.find((n) => n.label === "Loans service")!;
      act(() => editor().select({ kind: "node", id: node.id }));
      expect(screen.queryByRole("button", { name: "Fold the margin" })).not.toBeInTheDocument();
   });

   it("the part's note lists its arrows and adds one from a list of parts, the phone and keyboard way", async () => {
      const { editor } = await open();
      const service = editor().draft.graph.nodes.find((n) => n.label === "Loans service")!;
      const database = editor().draft.graph.nodes.find((n) => n.label === "Loans database")!;
      // Open the service's note and add the arrow entirely from the margin, no canvas gesture.
      fireEvent.click(within(margin()).getByRole("button", { name: /^Loans service/ }));
      const note = document.querySelector(`[data-margin-note="${service.id}"]`)!;
      fireEvent.click(within(note as HTMLElement).getByRole("button", { name: "Add an arrow" }));
      fireEvent.click(within(note as HTMLElement).getByRole("button", { name: /^Loans database$/ }));
      expect(editor().draft.graph.edges).toHaveLength(1);
      expect(editor().draft.graph.edges[0]).toMatchObject({ from: service.id, to: database.id });
      // The note lists the arrow, and a part already connected is no longer offered (a third part still is).
      expect(within(note as HTMLElement).getByText("Arrows go to")).toBeInTheDocument();
      act(() => editor().apply((draft) => addNode(draft, "cache", { label: "Loans cache", at: { x: 400, y: 100 } })));
      fireEvent.click(within(note as HTMLElement).getByRole("button", { name: "Add an arrow" }));
      expect(within(note as HTMLElement).queryByRole("button", { name: /^Loans database$/ })).not.toBeInTheDocument();
      expect(within(note as HTMLElement).getByRole("button", { name: /^Loans cache$/ })).toBeInTheDocument();
      // The target's name opens its note.
      fireEvent.click(within(note as HTMLElement).getByRole("button", { name: "Loans database, request arrow: open its note" }));
      expect(editor().selection).toEqual({ kind: "node", id: database.id });
   });

   it("removing an arrow from a note acts on the note's own part, never a part picked afterwards", async () => {
      const { editor } = await open();
      const service = editor().draft.graph.nodes.find((n) => n.label === "Loans service")!;
      const database = editor().draft.graph.nodes.find((n) => n.label === "Loans database")!;
      act(() => editor().apply((draft) => addEdge(draft, service.id, database.id)));
      act(() => editor().apply((draft) => addEdge(draft, database.id, service.id)));
      expect(editor().draft.graph.edges).toHaveLength(2);
      // Pick the database afterwards, then remove through the service's note: the service's own arrow goes, the database's stays.
      act(() => editor().select({ kind: "node", id: database.id }));
      // Two buttons carry the name now — the database's open note links its arrow's target — the entry is the one with aria-expanded.
      const entry = within(margin())
         .getAllByRole("button", { name: /^Loans service/ })
         .find((button) => button.hasAttribute("aria-expanded"))!;
      fireEvent.click(entry);
      const note = document.querySelector(`[data-margin-note="${service.id}"]`)!;
      fireEvent.click(within(note as HTMLElement).getByRole("button", { name: "Remove the request arrow to Loans database" }));
      expect(editor().draft.graph.edges).toHaveLength(1);
      expect(editor().draft.graph.edges[0]).toMatchObject({ from: database.id, to: service.id });
   });

   it("two arrows to the same part are told apart by their kind and tag, in the row and in the removal control", async () => {
      const { editor } = await open();
      const service = editor().draft.graph.nodes.find((n) => n.label === "Loans service")!;
      const database = editor().draft.graph.nodes.find((n) => n.label === "Loans database")!;
      let firstId = "";
      act(() => {
         firstId = (editor().apply((draft) => addEdge(draft, service.id, database.id, "request")) as { id: string }).id;
      });
      act(() => editor().apply((draft) => updateEdge(draft, firstId, { tag: "loan writes" })));
      act(() => editor().apply((draft) => addEdge(draft, service.id, database.id, "read")));
      expect(editor().draft.graph.edges).toHaveLength(2);
      const entry = within(margin())
         .getAllByRole("button", { name: /^Loans service/ })
         .find((button) => button.hasAttribute("aria-expanded"))!;
      fireEvent.click(entry);
      const note = document.querySelector(`[data-margin-note="${service.id}"]`)!;
      // Each removal control names its own arrow: kind first, then the tag — no two labels are alike.
      const first = within(note as HTMLElement).getByRole("button", { name: "Remove the request arrow · loan writes to Loans database" });
      within(note as HTMLElement).getByRole("button", { name: "Remove the read arrow to Loans database" });
      fireEvent.click(first);
      expect(editor().draft.graph.edges).toHaveLength(1);
      expect(editor().draft.graph.edges[0]).toMatchObject({ kind: "read" });
      fireEvent.click(within(note as HTMLElement).getByRole("button", { name: "Remove the read arrow to Loans database" }));
      expect(editor().draft.graph.edges).toHaveLength(0);
   });
});
