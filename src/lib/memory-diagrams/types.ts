import type { ArchGraph, ArchLayout, TombstoneOut } from "@/lib/practice-workspace/types";

export type MemoryDiagramStatus = "active" | "completed" | "abandoned";

export interface MemoryDiagramAttempt {
   id: string;
   content_id: string;
   interaction_id: string;
   status: MemoryDiagramStatus;
   newer_content_available: boolean;
   version: number;
   graph_hash: string;
   topology_hash: string;
   created_at: string;
   updated_at: string;
   completed_at: string | null;
   abandoned_at: string | null;
}

export interface MemoryDiagramAttemptList {
   items: MemoryDiagramAttempt[];
   total: number;
}

export interface MemoryDiagramAttemptDetail extends MemoryDiagramAttempt {
   graph: ArchGraph;
   layout: ArchLayout | null;
   tombstones: TombstoneOut[];
}

export interface MemoryDiagramGraphSave {
   version: number;
   graph: ArchGraph;
   layout: ArchLayout | null;
   graph_hash: string;
   topology_hash: string;
   tombstones: TombstoneOut[];
}

export interface MemoryDiagramReference {
   attempt_id: string;
   newer_content_available: boolean;
   reference_state: "available" | "unavailable";
   reference_interaction: unknown | null;
}

export interface MemoryDiagramComparison {
   attempt: MemoryDiagramAttempt;
   graph: ArchGraph;
   layout: ArchLayout | null;
   newer_content_available: boolean;
   reference_state: "available" | "unavailable";
   reference_interaction: unknown | null;
}

export interface MemoryDiagramErrorShape {
   code: string | null;
   status: number | null;
   attemptId?: string;
   currentVersion?: number;
   reasons?: { rule: string; elementId?: string }[];
}
