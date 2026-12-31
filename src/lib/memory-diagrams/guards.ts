import type { TombstoneOut } from "@/lib/practice-workspace/types";
import type { MemoryDiagramAttempt, MemoryDiagramAttemptDetail, MemoryDiagramAttemptList, MemoryDiagramComparison, MemoryDiagramGraphSave, MemoryDiagramReference } from "./types";

type Rec = Record<string, unknown>;
const isRec = (value: unknown): value is Rec => typeof value === "object" && value !== null && !Array.isArray(value);
const isStr = (value: unknown): value is string => typeof value === "string";
const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isBool = (value: unknown): value is boolean => typeof value === "boolean";
const nullableStr = (value: unknown): value is string | null => value === null || isStr(value);
const oneOf = <T extends string>(values: readonly T[]) => (value: unknown): value is T => typeof value === "string" && (values as readonly string[]).includes(value);
const arrayOf = <T>(check: (value: unknown) => value is T) => (value: unknown): value is T[] => Array.isArray(value) && value.every(check);
const isStatus = oneOf(["active", "completed", "abandoned"] as const);

const isGraphShape = (value: unknown): boolean =>
   isRec(value) && value.schema === "in.arch-graph/1" && Array.isArray(value.nodes) && Array.isArray(value.edges) && Array.isArray(value.boundaries) && [value.nodes, value.edges, value.boundaries].every((list) => (list as unknown[]).every(isRec));

const isLayoutShape = (value: unknown): boolean =>
   value === null || (isRec(value) && value.schema === "in.arch-layout/1" && isRec(value.nodes) && isRec(value.edges) && isRec(value.boundaries));

const isTombstone = (value: unknown): value is TombstoneOut =>
   isRec(value) && isStr(value.id) && oneOf(["node", "edge", "boundary"] as const)(value.kind) && isStr(value.group) && isNum(value.deleted_at_version) && isRec(value.element);

export function isMemoryDiagramAttempt(body: unknown): body is MemoryDiagramAttempt {
   return (
      isRec(body) &&
      isStr(body.id) &&
      isStr(body.content_id) &&
      isStr(body.interaction_id) &&
      isStatus(body.status) &&
      isBool(body.newer_content_available) &&
      isNum(body.version) &&
      isStr(body.graph_hash) &&
      isStr(body.topology_hash) &&
      isStr(body.created_at) &&
      isStr(body.updated_at) &&
      nullableStr(body.completed_at) &&
      nullableStr(body.abandoned_at)
   );
}

export function isMemoryDiagramAttemptList(body: unknown): body is MemoryDiagramAttemptList {
   return isRec(body) && arrayOf(isMemoryDiagramAttempt)(body.items) && isNum(body.total);
}

export function isMemoryDiagramAttemptDetail(body: unknown): body is MemoryDiagramAttemptDetail {
   return isMemoryDiagramAttempt(body) && isRec(body) && isGraphShape(body.graph) && isLayoutShape(body.layout) && arrayOf(isTombstone)(body.tombstones);
}

export function isMemoryDiagramGraphSave(body: unknown): body is MemoryDiagramGraphSave {
   return isRec(body) && isNum(body.version) && isGraphShape(body.graph) && isLayoutShape(body.layout) && isStr(body.graph_hash) && isStr(body.topology_hash) && arrayOf(isTombstone)(body.tombstones);
}

export function isMemoryDiagramReference(body: unknown): body is MemoryDiagramReference {
   return isRec(body) && isStr(body.attempt_id) && isBool(body.newer_content_available) && (body.reference_state === "available" || body.reference_state === "unavailable") && (body.reference_interaction === null || isRec(body.reference_interaction));
}

export function isMemoryDiagramComparison(body: unknown): body is MemoryDiagramComparison {
   return (
      isRec(body) &&
      isMemoryDiagramAttempt(body.attempt) &&
      isGraphShape(body.graph) &&
      isLayoutShape(body.layout) &&
      isBool(body.newer_content_available) &&
      (body.reference_state === "available" || body.reference_state === "unavailable") &&
      (body.reference_interaction === null || isRec(body.reference_interaction))
   );
}
