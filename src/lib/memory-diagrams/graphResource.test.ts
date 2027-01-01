import { describe, expect, it, vi } from "vitest";
import { createMemoryDiagramClient } from "./client";
import { createMemoryDiagramFakeApi } from "./fake";
import { memoryDiagramResource } from "./graphResource";
import { EMPTY_DRAFT } from "@/lib/practice-graph/model";
import { wireLayout } from "@/lib/practice-graph/canonical";

const API = "https://api.example.test";

function rig() {
   const api = createMemoryDiagramFakeApi();
   const row = api.seedAttempt();
   const client = createMemoryDiagramClient({ baseUrl: API, getAccessToken: async () => "ada", fetch: api.fetch });
   const refused = vi.fn();
   return { api, row, client, refused, resource: memoryDiagramResource(client, row.id, refused) };
}

describe("memory diagram autosave resource mapping", () => {
   it("maps a server version conflict to conflict, never a successful merge", async () => {
      const { api, row, resource } = rig();
      row.version = 3;
      const outcome = await resource.send({ version: 1, graph: EMPTY_DRAFT.graph, layout: wireLayout(EMPTY_DRAFT), graph_hash: "", topology_hash: "", structure_findings: [], tombstones: [] }, { graph: EMPTY_DRAFT.graph, layout: wireLayout(EMPTY_DRAFT) }, new AbortController().signal);
      expect(outcome.kind).toBe("conflict");
      expect(api.calls().some((call) => call.method === "PUT")).toBe(true);
   });

   it("maps terminal invalid transitions to not_active so the editor halts read-only", async () => {
      const { row, resource } = rig();
      row.status = "completed";
      const outcome = await resource.send({ version: row.version, graph: EMPTY_DRAFT.graph, layout: wireLayout(EMPTY_DRAFT), graph_hash: "", topology_hash: "", structure_findings: [], tombstones: [] }, { graph: EMPTY_DRAFT.graph, layout: wireLayout(EMPTY_DRAFT) }, new AbortController().signal);
      expect(outcome.kind).toBe("not_active");
   });

   it("passes server graph-invalid reasons to the visible refusal instead of inventing a save", async () => {
      const { api, resource, refused } = rig();
      api.store.saveInvalid = true;
      const outcome = await resource.send({ version: 1, graph: EMPTY_DRAFT.graph, layout: wireLayout(EMPTY_DRAFT), graph_hash: "", topology_hash: "", structure_findings: [], tombstones: [] }, { graph: EMPTY_DRAFT.graph, layout: wireLayout(EMPTY_DRAFT) }, new AbortController().signal);
      expect(outcome.kind).toBe("invalid");
      expect(refused).toHaveBeenCalledWith({ reasons: [{ rule: "element_id", elementId: "bad" }] });
   });
});
