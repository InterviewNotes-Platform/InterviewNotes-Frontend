import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useGraphEditor, type GraphEditor } from "@/components/practice-graph/useGraphEditor";
import { createMemoryDiagramClient } from "@/lib/memory-diagrams/client";
import { createMemoryDiagramFakeApi } from "@/lib/memory-diagrams/fake";
import { createMemoryDiagramEngine } from "@/lib/memory-diagrams/graphResource";
import { addEdge, addNode, moveNode, updateNode } from "@/lib/practice-graph/model";

const API = "https://api.example.test";

async function rig(scoped: boolean) {
   const api = createMemoryDiagramFakeApi();
   const row = api.seedAttempt();
   const client = createMemoryDiagramClient({ baseUrl: API, getAccessToken: async () => "ada", fetch: api.fetch });
   const detail = await client.getAttempt(row.id);
   if (detail.status !== "ok") throw new Error("setup");
   const engine = createMemoryDiagramEngine(client, row.id, detail.data, () => undefined);
   let editor: GraphEditor | null = null;
   function Harness() {
      editor = useGraphEditor(engine, false, scoped);
      return null;
   }
   render(<Harness />);
   if (!editor) throw new Error("editor");
   return { editor: editor as GraphEditor, engine };
}

describe("memory operation-scoped undo", () => {
   it("undoing an arrow never reverts note text typed after it", async () => {
      const { editor, engine } = await rig(true);
      let first = "";
      let second = "";
      act(() => {
         const a = editor.apply((draft) => addNode(draft, "service"));
         if (a.ok) first = a.id;
         const b = editor.apply((draft) => addNode(draft, "service"));
         if (b.ok) second = b.id;
         editor.apply((draft) => addEdge(draft, first, second));
         editor.apply((draft) => updateNode(draft, first, { explanation: "typed after the arrow" }), { key: `text:${first}:explanation` });
      });
      expect(engine.getSnapshot().draft.graph.edges).toHaveLength(1);
      act(() => editor.undo());
      expect(engine.getSnapshot().draft.graph.edges).toHaveLength(0);
      expect(engine.getSnapshot().draft.graph.nodes.find((node) => node.id === first)?.explanation).toBe("typed after the arrow");
      act(() => editor.redo());
      expect(engine.getSnapshot().draft.graph.edges).toHaveLength(1);
      expect(engine.getSnapshot().draft.graph.nodes.find((node) => node.id === first)?.explanation).toBe("typed after the arrow");
   });

   it("keeps structural undo operation-scoped while positions and notes remain independent", async () => {
      const { editor, engine } = await rig(true);
      let first = "";
      act(() => {
         const a = editor.apply((draft) => addNode(draft, "service"));
         if (a.ok) first = a.id;
         editor.apply((draft) => updateNode(draft, first, { explanation: "still mine" }), { key: `text:${first}:explanation` });
         editor.apply((draft) => moveNode(draft, first, { x: 300, y: 40 }));
      });
      act(() => editor.undo());
      expect(engine.getSnapshot().draft.layout.nodes[first]).toBeUndefined();
      expect(engine.getSnapshot().draft.graph.nodes.find((node) => node.id === first)?.explanation).toBe("still mine");
      expect(editor.canUndo).toBe(false);
   });
});
