import type { Scene, SceneNode } from "@/components/learning/sceneTypes";
import { framesOf } from "@/lib/practice-graph/layout";
import type { DNode, DiagramDraft } from "@/lib/practice-graph/model";
import { NODE_TYPE, EDGE_KIND_LABEL, boundaryName, nodeName } from "@/lib/practice-graph/vocabulary";

/** The comparison key (screen contract §6): trim, collapse whitespace runs and fold case. */
export function comparisonName(value: string): string {
   return value.trim().replace(/\s+/g, " ").toLowerCase();
}

interface OrderedReference {
   node: SceneNode;
   x: number;
   y: number;
}

function orderedReference(scene: Scene): OrderedReference[] {
   const lanes = [...scene.lanes].sort((a, b) => a.order - b.order);
   const laneX = new Map(lanes.map((lane, index) => [lane.lane_id, index]));
   const withinLane = new Map<string, number>();
   const rows = scene.nodes.map((node) => {
      const y = withinLane.get(node.lane_id) ?? 0;
      withinLane.set(node.lane_id, y + 1);
      return { node, x: laneX.get(node.lane_id) ?? 0, y };
   });
   return rows.sort((a, b) => a.x - b.x || a.y - b.y || (a.node.node_id < b.node.node_id ? -1 : a.node.node_id > b.node.node_id ? 1 : 0));
}

function orderedLearner(draft: DiagramDraft): { node: DNode; x: number; y: number }[] {
   const frames = framesOf(draft);
   return draft.graph.nodes
      .map((node) => {
         const frame = frames.get(node.id)!;
         return { node, x: frame.x, y: frame.y };
      })
      .sort((a, b) => a.x - b.x || a.y - b.y || (a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0));
}

export interface NameMatches {
   learnerToReference: Map<string, string>;
   referenceToLearner: Map<string, string>;
}

/** Automatic visible-name matching only. Duplicate names pair one-to-one in deterministic rendered order. */
export function automaticNameMatches(scene: Scene, draft: DiagramDraft): NameMatches {
   const reference = orderedReference(scene).filter(({ node }) => comparisonName(node.label) !== "");
   const learner = orderedLearner(draft).filter(({ node }) => comparisonName(node.label) !== "");
   const learnerToReference = new Map<string, string>();
   const referenceToLearner = new Map<string, string>();
   const byName = new Map<string, OrderedReference[]>();
   for (const row of reference) {
      const key = comparisonName(row.node.label);
      byName.set(key, [...(byName.get(key) ?? []), row]);
   }
   for (const mine of learner) {
      const key = comparisonName(mine.node.label);
      const candidates = byName.get(key) ?? [];
      const referenceRow = candidates.shift();
      if (!referenceRow) continue;
      learnerToReference.set(mine.node.id, referenceRow.node.node_id);
      referenceToLearner.set(referenceRow.node.node_id, mine.node.id);
   }
   return { learnerToReference, referenceToLearner };
}

/** Plain reading-order sentences for the learner graph's visible terminal data only. */
export function learnerGraphText(draft: DiagramDraft): string[] {
   const rows = orderedLearner(draft);
   if (rows.length === 0) return ["The drawing has no parts."];
   const names = new Map(rows.map(({ node }) => [node.id, nodeName(node.label, node.type)]));
   const lines = rows.map(({ node }) => {
      const type = NODE_TYPE[node.type].label.toLowerCase();
      const note = node.explanation.trim();
      const article = /^[aeiou]/.test(type) ? "an" : "a";
      return `${names.get(node.id)} is ${article} ${type}.${note ? ` Note: ${note}` : ""}`;
   });
   for (const edge of draft.graph.edges) {
      const from = names.get(edge.from);
      const to = names.get(edge.to);
      if (!from || !to) continue;
      const kind = EDGE_KIND_LABEL[edge.kind].toLowerCase();
      const tag = edge.tag.trim();
      const note = edge.explanation.trim();
      lines.push(`${from} has a ${kind} connection to ${to}${tag ? ` named ${tag}` : ""}.${note ? ` Note: ${note}` : ""}`);
   }
   for (const boundary of draft.graph.boundaries) {
      const members = rows.filter(({ node }) => node.boundary === boundary.id).map(({ node }) => names.get(node.id)).filter((name): name is string => Boolean(name));
      if (members.length === 0) continue;
      lines.push(`${members.join(", ")} ${members.length === 1 ? "is" : "are"} inside ${boundaryName(boundary.label, boundary.type)}.`);
   }
   return lines;
}
