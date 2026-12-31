import { AutosaveEngine, type LoadOutcome, type Resource, type SaveOutcome } from "@/lib/practice-workspace/autosave";
import type { DiagramOut } from "@/lib/practice-workspace/types";
import { checkDraft, diffDiagram, type DiagramEngine, type DiagramPatch, type Refusal } from "@/lib/practice-graph/diagramSave";
import { draftOfDiagram, type DiagramDraft } from "@/lib/practice-graph/model";
import type { MemoryDiagramAttemptDetail, MemoryDiagramGraphSave } from "./types";
import type { MemoryDiagramClient, MemoryDiagramResult } from "./client";

/** The memory routes return the same canonical graph shape as Practice's diagram route, without structure findings. */
export function diagramOutOf(saved: MemoryDiagramAttemptDetail | MemoryDiagramGraphSave): DiagramOut {
   return {
      version: saved.version,
      graph: saved.graph,
      layout: saved.layout,
      graph_hash: saved.graph_hash,
      topology_hash: saved.topology_hash,
      structure_findings: [],
      tombstones: saved.tombstones,
   };
}

function outcomeOf(result: MemoryDiagramResult<MemoryDiagramGraphSave>, refused: (refusal: Refusal | null) => void): SaveOutcome<DiagramOut> {
   refused(null);
   switch (result.status) {
      case "ok":
         return { kind: "ok", saved: diagramOutOf(result.data) };
      case "unauthenticated":
         return { kind: "signin" };
      case "notFound":
      case "disabled":
         return { kind: "gone" };
      case "unavailable":
         return result.cause === "aborted" ? { kind: "aborted" } : { kind: "offline" };
      default:
         if (result.code === "version_conflict") return { kind: "conflict" };
         if (result.code === "invalid_transition") return { kind: "not_active" };
         if (result.code === "graph_invalid" || result.code === "graph_too_large" || result.code === "validation_error") {
            refused({ reasons: result.reasons ?? [] });
            return { kind: "invalid" };
         }
         return { kind: "offline" };
   }
}

export function memoryDiagramResource(client: MemoryDiagramClient, attemptId: string, refused: (refusal: Refusal | null) => void): Resource<DiagramDraft, DiagramOut, DiagramPatch> {
   return {
      draftOf: draftOfDiagram,
      diff: diffDiagram,
      check: checkDraft,
      keepMine: (mine) => mine,
      combine: (mine) => ({ draft: mine }),
      async send(saved, patch, signal) {
         return outcomeOf(await client.putGraph(attemptId, { version: saved.version, graph: patch.graph, layout: patch.layout }, { signal }), refused);
      },
      async load(signal): Promise<LoadOutcome<DiagramOut>> {
         const result = await client.getAttempt(attemptId, { signal });
         if (result.status === "unauthenticated") return { kind: "signin" };
         if (result.status === "notFound" || result.status === "disabled") return { kind: "gone" };
         if (result.status === "unavailable" && result.cause === "aborted") return { kind: "aborted" };
         if (result.status !== "ok") return { kind: "offline" };
         return { kind: "ok", saved: diagramOutOf(result.data), active: result.data.status === "active" };
      },
   };
}

export function createMemoryDiagramEngine(client: MemoryDiagramClient, attemptId: string, initial: MemoryDiagramAttemptDetail, refused: (refusal: Refusal | null) => void, onTerminal?: () => void): DiagramEngine {
   return new AutosaveEngine({ resource: memoryDiagramResource(client, attemptId, refused), initial: diagramOutOf(initial), onTerminal });
}
