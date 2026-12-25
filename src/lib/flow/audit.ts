import "server-only";
import type { FlowDiagramModel } from "./model";
import type { LayoutPoint } from "./layout";

/**
 * The acceptance measurement of §6b: no line may pass through a box. Every display path is sampled every
 * 4 px and each sample is checked against every box's bounding rectangle. Shared by the all-scenes audit
 * and the browser evidence.
 */

export interface Crossing {
   edgeId: string;
   nodeId: string;
   at: LayoutPoint;
}

function samplePath(points: LayoutPoint[], step = 4): LayoutPoint[] {
   const samples: LayoutPoint[] = [];
   for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const count = Math.max(1, Math.ceil(length / step));
      for (let k = 0; k < count; k++) {
         samples.push({ x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count });
      }
   }
   samples.push(points[points.length - 1]);
   return samples;
}

/** Every crossing of a display path through a box it does not belong to, endpoints of the box's own edge excepted. */
export function lineCrossings(model: FlowDiagramModel): Crossing[] {
   const crossings: Crossing[] = [];
   for (const edge of model.edges) {
      const samples = samplePath(edge.points);
      for (const box of model.boxes) {
         // An edge legitimately touches its own two endpoints' boxes; everything else is a crossing.
         if (box.nodeId === edge.source || box.nodeId === edge.target) continue;
         for (const at of samples) {
            if (at.x >= box.x && at.x <= box.x + box.width && at.y >= box.y && at.y <= box.y + box.height) {
               crossings.push({ edgeId: edge.edgeId, nodeId: box.nodeId, at });
               break;
            }
         }
      }
   }
   return crossings;
}

/** Every chip overlapping a box (inflated 3 px, as placed) or another chip — should be none by construction. */
export function chipOverlaps(model: FlowDiagramModel): string[] {
   const problems: string[] = [];
   const views = [...model.steps.map((step) => step.chips), ...Object.values(model.parts).map((part) => part.chips)];
   for (const chips of views) {
      for (const chip of chips) {
         for (const box of model.boxes) {
            const inflate = 3;
            const hit =
               chip.x < box.x + box.width + inflate &&
               box.x - inflate < chip.x + chip.width &&
               chip.y < box.y + box.height + inflate &&
               box.y - inflate < chip.y + chip.height;
            if (hit) problems.push(`chip on ${chip.edgeId} overlaps box ${box.nodeId}`);
         }
         for (const other of chips) {
            if (other === chip) continue;
            const hit = chip.x < other.x + other.width && other.x < chip.x + chip.width && chip.y < other.y + other.height && other.y < chip.y + chip.height;
            if (hit) problems.push(`chip on ${chip.edgeId} overlaps another chip`);
         }
      }
   }
   return [...new Set(problems)];
}
