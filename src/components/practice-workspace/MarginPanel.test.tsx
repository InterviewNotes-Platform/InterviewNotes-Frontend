import type { ComponentProps, ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import { installFakeDiagram } from "@/lib/practice-graph/fakeDiagram";
import { addNode } from "@/lib/practice-graph/model";
import type { GraphEditor } from "@/components/practice-graph/useGraphEditor";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// The canvas view (React Flow) is stubbed; the editor state object is captured so a test can drive selection
// exactly as picking on the canvas would. The margin itself is the production composition.
const editors: GraphEditor[] = [];
vi.mock("@/components/practice-graph/DiagramEditor", async () => {
   const { createElement } = await import("react");
   return {
      DiagramEditorView: (props: { editor: GraphEditor; canvasOverlay?: ReactNode }) => {
         editors.push(props.editor);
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
   return { api, store, id: created.data.id, editor: () => editors.at(-1)! };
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
      const { editor } = await open();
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
});
