import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DiagramTrouble } from "@/components/practice-graph/DiagramTrouble";
import { useGraphEditor, type GraphEditor } from "@/components/practice-graph/useGraphEditor";
import { createMemoryDiagramClient } from "@/lib/memory-diagrams/client";
import { createMemoryDiagramFakeApi, type MemoryDiagramFakeApi } from "@/lib/memory-diagrams/fake";
import { createMemoryDiagramEngine } from "@/lib/memory-diagrams/graphResource";
import { addNode } from "@/lib/practice-graph/model";
import { newId } from "@/lib/practice-graph/ids";
import type { DiagramEngine } from "@/lib/practice-graph/diagramSave";

const API = "https://api.example.test";

async function rig(): Promise<{ api: MemoryDiagramFakeApi; engine: DiagramEngine; editor: GraphEditor; attemptId: string }> {
   const api = createMemoryDiagramFakeApi();
   const row = api.seedAttempt();
   const client = createMemoryDiagramClient({ baseUrl: API, getAccessToken: async () => "ada", fetch: api.fetch });
   const detail = await client.getAttempt(row.id);
   if (detail.status !== "ok") throw new Error("setup");
   const engine = createMemoryDiagramEngine(client, row.id, detail.data, () => undefined);
   let current: GraphEditor | null = null;
   function Harness() {
      current = useGraphEditor(engine, false, true);
      return <DiagramTrouble editor={current} refusal={null} />;
   }
   render(<Harness />);
   if (!current) throw new Error("editor");
   return { api, engine, editor: current, attemptId: row.id };
}

async function autosaveRound(): Promise<void> {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1700));
   });
}

function addNamed(editor: GraphEditor, label: string): void {
   act(() => {
      editor.apply((draft) => addNode(draft, "service", { label }));
   });
}

describe("memory drawing save trouble", () => {
   it("shows offline retry visibly and saves only after the learner retries", async () => {
      const { api, engine, editor, attemptId } = await rig();
      api.store.saveOffline = true;
      addNamed(editor, "Local retry part");
      await autosaveRound();
      expect(await screen.findByText("Your diagram is not saved")).toBeInTheDocument();
      expect(screen.getByText(/we could not reach the server/i)).toBeInTheDocument();
      expect(api.store.rows.find((row) => row.id === attemptId)?.graph.nodes).toHaveLength(0);
      api.store.saveOffline = false;
      fireEvent.click(screen.getByRole("button", { name: "Try again now" }));
      await vi.waitFor(() => expect(api.store.rows.find((row) => row.id === attemptId)?.graph.nodes.some((node) => node.label === "Local retry part")).toBe(true));
      expect(engine.getSnapshot().phase).toBe("saved");
      engine.dispose();
   });

   it("shows a version conflict and resolves it only through the learner's choice", async () => {
      const { api, engine, editor, attemptId } = await rig();
      addNamed(editor, "Mine before conflict");
      await autosaveRound();
      await vi.waitFor(() => expect(engine.getSnapshot().phase).toBe("saved"));
      const row = api.store.rows.find((candidate) => candidate.id === attemptId);
      if (!row) throw new Error("row");
      row.graph.nodes.push({ id: newId("n"), type: "database", subtype: null, label: "Other tab part", explanation: "", boundary: null });
      row.version += 1;
      addNamed(editor, "Mine after conflict");
      await autosaveRound();
      expect(await screen.findByText("Your diagram was changed somewhere else")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Review" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Keep mine" }));
      await vi.waitFor(() => expect(row.graph.nodes.some((node) => node.label === "Mine after conflict")).toBe(true));
      expect(row.graph.nodes.some((node) => node.label === "Mine before conflict")).toBe(true);
      expect(row.graph.nodes.some((node) => node.label === "Other tab part")).toBe(false);
      expect(engine.getSnapshot().phase).toBe("saved");
      engine.dispose();
   });
});
