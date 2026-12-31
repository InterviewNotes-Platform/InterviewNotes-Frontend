import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useGraphEditor, type GraphEditor } from "@/components/practice-graph/useGraphEditor";
import { createMemoryDiagramClient } from "@/lib/memory-diagrams/client";
import { createMemoryDiagramFakeApi } from "@/lib/memory-diagrams/fake";
import { createMemoryDiagramEngine } from "@/lib/memory-diagrams/graphResource";
import { addEdge, addNode } from "@/lib/practice-graph/model";
import { MemoryMargin } from "./MemoryMargin";

const API = "https://api.example.test";

async function rig() {
   const api = createMemoryDiagramFakeApi();
   const row = api.seedAttempt();
   const client = createMemoryDiagramClient({ baseUrl: API, getAccessToken: async () => "ada", fetch: api.fetch });
   const detail = await client.getAttempt(row.id);
   if (detail.status !== "ok") throw new Error("setup");
   const engine = createMemoryDiagramEngine(client, row.id, detail.data, () => undefined);
   let editor: GraphEditor | null = null;
   function Harness() {
      editor = useGraphEditor(engine, false, true);
      return <MemoryMargin editor={editor!} readOnly={false} confirmLargeDelete={() => true} folded={false} onFold={() => undefined} />;
   }
   render(<Harness />);
   if (!editor) throw new Error("editor");
   return { editor: editor as GraphEditor, engine };
}

describe("memory margin note ownership", () => {
   it("Remove acts on the part whose note is open, not on a part dragged or added afterwards", async () => {
      const { editor, engine } = await rig();
      let first = "";
      let second = "";
      act(() => {
         const a = editor.apply((draft) => addNode(draft, "service", { label: "First part" }));
         if (a.ok) first = a.id;
         const b = editor.apply((draft) => addNode(draft, "service", { label: "Newly dragged part" }), { select: (result) => ({ kind: "node", id: result.id }) });
         if (b.ok) second = b.id;
         editor.apply((draft) => addEdge(draft, first, second));
      });
      // Reopen the first part's note after the new part was picked; ownership follows that open note.
      fireEvent.click(screen.getAllByRole("button", { name: /First part/ })[0]);
      const note = document.querySelector(`[data-margin-note="${first}"]`);
      expect(note).not.toBeNull();
      fireEvent.click(within(note as HTMLElement).getByRole("button", { name: "Delete component" }));
      expect(engine.getSnapshot().draft.graph.nodes.some((node) => node.id === first)).toBe(false);
      expect(engine.getSnapshot().draft.graph.nodes.some((node) => node.id === second)).toBe(true);
   });

   it("removes only an outgoing arrow of the part whose note is open", async () => {
      const { editor, engine } = await rig();
      let first = "";
      let second = "";
      let third = "";
      act(() => {
         const a = editor.apply((draft) => addNode(draft, "service", { label: "First part" }));
         if (a.ok) first = a.id;
         const b = editor.apply((draft) => addNode(draft, "service", { label: "Second part" }));
         if (b.ok) second = b.id;
         const c = editor.apply((draft) => addNode(draft, "service", { label: "Third part" }));
         if (c.ok) third = c.id;
         editor.apply((draft) => addEdge(draft, first, second));
         editor.apply((draft) => addEdge(draft, second, third));
      });
      fireEvent.click(screen.getByRole("button", { name: /First part/ }));
      fireEvent.click(screen.getByRole("button", { name: /Remove the request arrow to Second part/ }));
      expect(engine.getSnapshot().draft.graph.edges.some((edge) => edge.from === first && edge.to === second)).toBe(false);
      expect(engine.getSnapshot().draft.graph.edges.some((edge) => edge.from === second && edge.to === third)).toBe(true);
   });

   it("still offers a request arrow when a different arrow kind already connects the parts", async () => {
      const { editor, engine } = await rig();
      let first = "";
      let second = "";
      act(() => {
         const a = editor.apply((draft) => addNode(draft, "service", { label: "First part" }));
         if (a.ok) first = a.id;
         const b = editor.apply((draft) => addNode(draft, "service", { label: "Second part" }));
         if (b.ok) second = b.id;
         editor.apply((draft) => addEdge(draft, first, second, "write"));
      });
      fireEvent.click(screen.getByRole("button", { name: /First part/ }));
      fireEvent.click(screen.getByRole("button", { name: "Add an arrow" }));
      fireEvent.click(screen.getByRole("button", { name: "Second part" }));
      expect(engine.getSnapshot().draft.graph.edges.some((edge) => edge.from === first && edge.to === second && edge.kind === "write")).toBe(true);
      expect(engine.getSnapshot().draft.graph.edges.some((edge) => edge.from === first && edge.to === second && edge.kind === "request")).toBe(true);
   });
});
