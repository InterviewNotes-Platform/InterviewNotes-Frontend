import { describe, expect, it } from "vitest";
import { createMemoryDiagramClient } from "./client";
import { createMemoryDiagramFakeApi, fakeMemoryReference } from "./fake";

const API = "https://api.example.test";

function rig() {
   const api = createMemoryDiagramFakeApi();
   const client = createMemoryDiagramClient({ baseUrl: API, getAccessToken: async () => "ada", fetch: api.fetch });
   return { api, client };
}

describe("memory diagram client and fake server", () => {
   it("creates an empty attempt idempotently and preserves active-exists attempt_id", async () => {
      const { client, api } = rig();
      const body = { content_id: "problem.synthetic-memory-diagram", interaction_id: "shape.main" };
      const first = await client.createAttempt(body, "create-key-aaaaaaaa");
      const replay = await client.createAttempt(body, "create-key-aaaaaaaa");
      expect(first.status).toBe("ok");
      expect(replay.status).toBe("ok");
      if (first.status !== "ok" || replay.status !== "ok") return;
      expect(first.data.id).toBe(replay.data.id);
      expect(first.data.version).toBe(1);
      const detail = await client.getAttempt(first.data.id);
      expect(detail.status).toBe("ok");
      if (detail.status !== "ok") return;
      expect(detail.data.graph).toEqual({ schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] });
      const again = await client.createAttempt(body, "create-key-bbbbbbbb");
      expect(again.status).toBe("failed");
      if (again.status === "failed") {
         expect(again.code).toBe("memory_diagram_active_exists");
         expect(again.attemptId).toBe(first.data.id);
      }
      expect(api.calls("/me/prep/preparation/memory-diagrams").length).toBeGreaterThan(0);
   });

   it("serves the pinned reference only as available or honestly unavailable", async () => {
      const { client } = rig();
      const created = await client.createAttempt({ content_id: "problem.synthetic-memory-diagram", interaction_id: "shape.main" }, "create-key-cccccccc");
      if (created.status !== "ok") throw new Error("setup");
      const reference = await client.getReference(created.data.id);
      expect(reference.status).toBe("ok");
      if (reference.status !== "ok") return;
      expect(reference.data.reference_state).toBe("available");
      expect(reference.data.reference_interaction).toEqual(fakeMemoryReference());
   });

   it("carries version_conflict current_version, invalid_transition and validation members", async () => {
      const { client } = rig();
      const created = await client.createAttempt({ content_id: "problem.synthetic-memory-diagram", interaction_id: "shape.main" }, "create-key-dddddddd");
      if (created.status !== "ok") throw new Error("setup");
      const wrong = await client.putGraph(created.data.id, { version: 99, graph: { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] }, layout: { schema: "in.arch-layout/1", nodes: {}, edges: {}, boundaries: {} } });
      expect(wrong.status).toBe("failed");
      if (wrong.status === "failed") {
         expect(wrong.code).toBe("version_conflict");
         expect(wrong.currentVersion).toBe(1);
      }
      const completed = await client.completeAttempt(created.data.id, { version: 1 });
      expect(completed.status).toBe("ok");
      const saveAfterEnd = await client.putGraph(created.data.id, { version: 2, graph: { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] }, layout: { schema: "in.arch-layout/1", nodes: {}, edges: {}, boundaries: {} } });
      expect(saveAfterEnd.status).toBe("failed");
      if (saveAfterEnd.status === "failed") expect(saveAfterEnd.code).toBe("invalid_transition");
      const comparison = await client.getComparison(created.data.id);
      expect(comparison.status).toBe("ok");
   });
});
