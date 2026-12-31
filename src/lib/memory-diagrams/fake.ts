import type { ArchGraph, ArchLayout } from "@/lib/practice-workspace/types";
import type { MemoryDiagramAttemptDetail, MemoryDiagramComparison, MemoryDiagramGraphSave, MemoryDiagramReference } from "./types";

/** Synthetic reference payload used by fake-server tests only. It is not copied from any design file or real content. */
export function fakeMemoryReference(overrides: Record<string, unknown> = {}): Record<string, unknown> {
   return {
      schema: "educational-interaction@1",
      kind: "architecture_flow",
      kind_version: 1,
      interaction_id: "shape.main",
      owner_type: "problem",
      owner_id: "problem.synthetic-memory-diagram",
      title: "Synthetic request path",
      summary: "A small synthetic diagram for draw-from-memory tests.",
      capabilities: {
         static_diagram: true,
         requirement_highlighting: false,
         walkthrough: true,
         what_if: false,
         decision_pins: false,
         component_inspector: false,
         comparisons: false,
         keep_in_view: false,
         depth_notes: false,
      },
      scene: {
         lanes: [
            { lane_id: "outside", label: "Outside", order: 1 },
            { lane_id: "service", label: "Service", order: 2 },
         ],
         nodes: [
            { node_id: "reader", label: "Reader", lane_id: "outside", kind: "actor", initial_state: "normal" },
            { node_id: "api", label: "API", lane_id: "service", kind: "component", initial_state: "normal" },
            { node_id: "store", label: "Store", lane_id: "service", kind: "data_store", initial_state: "normal" },
         ],
         edges: [
            { edge_id: "reader-api", source: "reader", target: "api", direction: "forward", semantics: "data", label: "asks" },
            { edge_id: "api-store", source: "api", target: "store", direction: "forward", semantics: "data", label: "writes" },
         ],
      },
      scenarios: [
         {
            scenario_id: "normal",
            kind: "normal_flow",
            title: "Normal flow",
            purpose: "Follow one synthetic request.",
            steps: [
               { step_id: "ask", title: "The reader asks", explanation: "The request reaches the API.", active_node_ids: ["reader", "api"], active_edge_ids: ["reader-api"], focus_node_ids: ["reader", "api"] },
               { step_id: "write", title: "The API writes", explanation: "The API stores the request.", active_node_ids: ["api", "store"], active_edge_ids: ["api-store"], focus_node_ids: ["api", "store"] },
            ],
         },
      ],
      text_equivalent: [
         { scenario_id: "normal", step_id: "ask", title: "The reader asks", body: "The request reaches the API." },
         { scenario_id: "normal", step_id: "write", title: "The API writes", body: "The API stores the request." },
      ],
      ...overrides,
   };
}

const EMPTY_GRAPH: ArchGraph = { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] };

type Row = MemoryDiagramAttemptDetail & { reference_state?: "available" | "unavailable"; reference_interaction?: unknown | null; pinned_reference?: unknown | null };

type Store = {
   rows: Row[];
   idempotency: Map<string, { fingerprint: string; response: unknown; status: number }>;
   referenceAvailable: boolean;
   comparisonFailures: number;
   saveOffline: boolean;
   saveInvalid: boolean;
   sequence: number;
};

function json(status: number, body?: unknown): Response {
   return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: body === undefined ? undefined : { "content-type": "application/json" } });
}

function failure(status: number, code: string, members: Record<string, unknown> = {}): Response {
   return json(status, { detail: code, code, ...members });
}

function userOf(headers: Headers): string | null {
   const token = headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
   return token ? token : null;
}

function now(): string {
   return new Date().toISOString();
}

function hashOf(graph: ArchGraph): string {
   let hash = 0;
   const text = JSON.stringify(graph);
   for (let index = 0; index < text.length; index++) hash = (hash * 31 + text.charCodeAt(index)) >>> 0;
   return hash.toString(16).padStart(8, "0").repeat(8).slice(0, 64);
}

function withoutInternal(row: Row): Partial<Row> {
   const out: Partial<Row> = { ...row };
   delete out.reference_state;
   delete out.reference_interaction;
   delete out.pinned_reference;
   return out;
}

function publicRow(row: Row): Omit<Row, "reference_state" | "reference_interaction" | "pinned_reference" | "graph" | "layout" | "tombstones"> {
   const out = withoutInternal(row);
   delete out.graph;
   delete out.layout;
   delete out.tombstones;
   return out as Omit<Row, "reference_state" | "reference_interaction" | "pinned_reference" | "graph" | "layout" | "tombstones">;
}

function detail(row: Row): MemoryDiagramAttemptDetail {
   return structuredClone(withoutInternal(row)) as MemoryDiagramAttemptDetail;
}

function asSave(row: Row): MemoryDiagramGraphSave {
   return { version: row.version, graph: structuredClone(row.graph), layout: structuredClone(row.layout), graph_hash: row.graph_hash, topology_hash: row.topology_hash, tombstones: structuredClone(row.tombstones) };
}

export interface MemoryDiagramFakeApi {
   fetch: typeof fetch;
   store: Store;
   seedAttempt(overrides?: Partial<Row>): Row;
   /** Move the synthetic current publication pointer. Existing attempts keep their creation-pinned copy. */
   replaceCurrentReference(reference: unknown | null): void;
   calls(path?: string): { method: string; path: string; body: unknown; headers: Record<string, string> }[];
}

/** An in-memory contract double for the memory-diagram routes. Synthetic only; no network or real learner data. */
export function createMemoryDiagramFakeApi(options: { reference?: unknown | null; referenceAvailable?: boolean; contentId?: string; interactionId?: string } = {}): MemoryDiagramFakeApi {
   const store: Store = { rows: [], idempotency: new Map(), referenceAvailable: options.referenceAvailable ?? true, comparisonFailures: 0, saveOffline: false, saveInvalid: false, sequence: 0 };
   const contentId = options.contentId ?? "problem.synthetic-memory-diagram";
   const interactionId = options.interactionId ?? "shape.main";
   let currentReferencePayload: unknown | null = options.reference === undefined ? fakeMemoryReference({ owner_id: contentId }) : options.reference;
   const log: { method: string; path: string; body: unknown; headers: Record<string, string> }[] = [];

   function seedAttempt(overrides: Partial<Row> = {}): Row {
      store.sequence += 1;
      const stamp = now();
      const row: Row = {
         id: overrides.id ?? `00000000-0000-4000-8000-${String(store.sequence).padStart(12, "0")}`,
         content_id: contentId,
         interaction_id: interactionId,
         status: "active",
         newer_content_available: false,
         version: 1,
         graph_hash: hashOf(EMPTY_GRAPH),
         topology_hash: hashOf(EMPTY_GRAPH),
         created_at: stamp,
         updated_at: stamp,
         completed_at: null,
         abandoned_at: null,
         graph: structuredClone(EMPTY_GRAPH),
         layout: null,
         tombstones: [],
         ...overrides,
      } as Row;
      if (!("pinned_reference" in row)) row.pinned_reference = structuredClone(row.reference_interaction !== undefined ? row.reference_interaction : currentReferencePayload);
      row.graph_hash = hashOf(row.graph);
      row.topology_hash = hashOf(row.graph);
      store.rows.push(row);
      return row;
   }

   async function handle(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const method = (init.method ?? "GET").toUpperCase();
      const headers = new Headers(init.headers);
      const user = userOf(headers);
      if (!user) return failure(401, "unauthenticated");
      let body: unknown;
      try {
         body = typeof init.body === "string" && init.body ? JSON.parse(init.body) : undefined;
      } catch {
         return failure(422, "validation_error", { fields: [{ field: "body", reason: "invalid_value" }] });
      }
      log.push({ method, path: url.pathname + url.search, body, headers: Object.fromEntries(headers.entries()) });
      const prefix = "/me/prep/preparation/memory-diagrams";
      if (!url.pathname.startsWith(prefix)) return failure(404, "not_found");
      const rest = url.pathname.slice(prefix.length).split("/").filter(Boolean).map(decodeURIComponent);
      if (rest.length === 0) {
         if (method === "GET") {
            const limit = Number(url.searchParams.get("limit") ?? 25);
            const offset = Number(url.searchParams.get("offset") ?? 0);
            const rows = [...store.rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id));
            return json(200, { items: rows.slice(offset, offset + limit).map((row) => structuredClone(publicRow(row))), total: rows.length });
         }
         if (method === "POST") {
            const inputBody = (body ?? {}) as Record<string, unknown>;
            if (typeof inputBody.content_id !== "string" || typeof inputBody.interaction_id !== "string") return failure(422, "validation_error", { fields: [{ field: "body", reason: "required" }] });
            const key = headers.get("idempotency-key") ?? "";
            if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) return failure(422, "validation_error", { fields: [{ field: "Idempotency-Key", reason: "invalid_format" }] });
            const fingerprint = JSON.stringify(inputBody);
            const replay = store.idempotency.get(key);
            if (replay) {
               if (replay.fingerprint !== fingerprint) return failure(409, "idempotency_conflict");
               return json(replay.status, replay.response);
            }
            if (inputBody.content_id !== contentId || inputBody.interaction_id !== interactionId) return failure(409, "memory_diagram_not_available");
            const existing = store.rows.find((row) => row.content_id === inputBody.content_id && row.interaction_id === inputBody.interaction_id && row.status === "active");
            if (existing) return failure(409, "memory_diagram_active_exists", { attempt_id: existing.id });
            if (store.rows.filter((row) => row.status === "active").length >= 20 || store.rows.length >= 100) return failure(409, "preparation_limit_reached");
            const row = seedAttempt({ content_id: inputBody.content_id, interaction_id: inputBody.interaction_id });
            const response = structuredClone(publicRow(row));
            store.idempotency.set(key, { fingerprint, response, status: 201 });
            return json(201, response);
         }
         return failure(404, "not_found");
      }
      const row = store.rows.find((candidate) => candidate.id === rest[0]);
      if (!row) return failure(404, "not_found");
      if (rest.length === 1) {
         if (method === "GET") return json(200, detail(row));
         if (method === "DELETE") {
            store.rows.splice(store.rows.indexOf(row), 1);
            return json(204);
         }
         return failure(404, "not_found");
      }
      if (rest[1] === "graph" && method === "PUT") {
         if (store.saveOffline) throw new TypeError("synthetic offline save");
         if (store.saveInvalid) return failure(422, "graph_invalid", { reasons: [{ rule: "element_id", element_id: "bad" }] });
         if (row.status !== "active") return failure(409, "invalid_transition", { status: row.status });
         const inputBody = (body ?? {}) as Record<string, unknown>;
         if (inputBody.version !== row.version) return failure(409, "version_conflict", { current_version: row.version });
         if (typeof inputBody.graph !== "object" || inputBody.graph === null) return failure(422, "validation_error", { fields: [{ field: "graph", reason: "required" }] });
         row.graph = structuredClone(inputBody.graph) as ArchGraph;
         row.layout = structuredClone((inputBody.layout ?? null) as ArchLayout | null);
         row.version += 1;
         row.updated_at = now();
         row.graph_hash = hashOf(row.graph);
         row.topology_hash = hashOf(row.graph);
         return json(200, asSave(row));
      }
      if ((rest[1] === "complete" || rest[1] === "abandon") && method === "POST") {
         const target = rest[1] === "complete" ? "completed" : "abandoned";
         if (row.status === target) return json(200, structuredClone(publicRow(row)));
         if (row.status !== "active") return failure(409, "invalid_transition", { status: row.status });
         const inputBody = (body ?? {}) as Record<string, unknown>;
         if (inputBody.version !== row.version) return failure(409, "version_conflict", { current_version: row.version });
         row.status = target;
         row.version += 1;
         row.updated_at = now();
         if (target === "completed") row.completed_at = row.updated_at;
         else row.abandoned_at = row.updated_at;
         return json(200, structuredClone(publicRow(row)));
      }
      if (rest[1] === "reference" && method === "GET") {
         const available = (row.reference_state ?? (store.referenceAvailable ? "available" : "unavailable")) === "available";
         const out: MemoryDiagramReference = {
            attempt_id: row.id,
            newer_content_available: row.newer_content_available,
            reference_state: available ? "available" : "unavailable",
            reference_interaction: available ? structuredClone(row.pinned_reference) : null,
         };
         return json(200, out);
      }
      if (rest[1] === "comparison" && method === "GET") {
         if (row.status === "active") return failure(409, "invalid_transition", { status: row.status });
         if (store.comparisonFailures > 0) {
            store.comparisonFailures -= 1;
            return failure(500, "internal_error");
         }
         const available = (row.reference_state ?? (store.referenceAvailable ? "available" : "unavailable")) === "available";
         const out: MemoryDiagramComparison = {
            attempt: structuredClone(publicRow(row)),
            graph: structuredClone(row.graph),
            layout: structuredClone(row.layout),
            newer_content_available: row.newer_content_available,
            reference_state: available ? "available" : "unavailable",
            reference_interaction: available ? structuredClone(row.pinned_reference) : null,
         } as MemoryDiagramComparison;
         return json(200, out);
      }
      return failure(404, "not_found");
   }

   return {
      fetch: handle,
      store,
      seedAttempt,
      replaceCurrentReference(reference: unknown | null) {
         currentReferencePayload = reference;
      },
      calls(path?: string) {
         return log.filter((entry) => !path || entry.path.startsWith(path));
      },
   };
}
