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

/**
 * The label rule pin (design answer (b)): every line of every box's label sits at least 4 px inside the
 * shape's outline — for a data store, inside the body region below the cap.
 *
 * Text width is estimated, never measured (there is no font server-side): per-character widths
 * calibrated against system-ui at the 13.5 px box size — lowercase/digit 7.0, uppercase 8.8, space 3.7,
 * hyphen/slash 4.5, other punctuation 4.0 — verified within 2 % on the corpus's real lines. The exact
 * browser-side pin rides the e2e layer; this one fails only genuine overflows.
 *
 * The horizontal room depends on the shape: a pill's round ends narrow the usable width only where the
 * line actually sits — at the vertical centre the full width is available; near the top or bottom the
 * end caps curve in. A cylinder's body has straight sides.
 */

function charWidth(line: string): number {
   let width = 0;
   for (const char of line) {
      if (char === " ") width += 3.7;
      else if (char === "-" || char === "/") width += 4.5;
      else if (char >= "A" && char <= "Z") width += 8.8;
      else if (char >= "a" && char <= "z") width += 7.0;
      else if (char >= "0" && char <= "9") width += 7.0;
      else width += 4.0;
   }
   return width;
}

const LINE_PITCH = 17;
const TEXT_SIZE = 13.5;

export interface LabelOverflow {
   nodeId: string;
   label: string;
   reason: string;
}

/** The horizontal inset of the shape's outline at vertical distance `d` from the box centre. */
function horizontalInset(kind: "component" | "data_store" | "actor" | "outside", boxHeight: number, d: number): number {
   if (kind === "actor" || kind === "outside") {
      // A stadium: semicircular ends of radius h/2. At the centre the inset is zero; it grows towards
      // the top and bottom edges exactly as the circle curves in.
      const r = boxHeight / 2;
      const clamped = Math.min(Math.abs(d), r);
      return r - Math.sqrt(r * r - clamped * clamped);
   }
   // Rounded boxes and cylinder bodies have straight sides for any practical corner radius.
   return 0;
}

export function labelOverflows(model: FlowDiagramModel): LabelOverflow[] {
   const problems: LabelOverflow[] = [];
   for (const box of model.boxes) {
      const lines = box.labelLines;
      // The vertical placement mirrors the renderer: centred in the box, except the data store, whose
      // text sits in the body region between the cap and the base curve.
      const regionTop = box.kind === "data_store" ? box.y + 24 : box.y + 4;
      const regionBottom = box.kind === "data_store" ? box.y + box.height - 14 : box.y + box.height - 4;
      const regionCentre = (regionTop + regionBottom) / 2;
      const blockHeight = (lines.length - 1) * LINE_PITCH + TEXT_SIZE;
      // Vertical clearance: the whole block inside the safe region. The region already carries the
      // clearance — the cylinder body's bounds are "cap plus 4" and "base minus 4" by definition, and
      // the design's height arithmetic leaves exactly 3.5 px of slack inside it — so an extra 4 px here
      // would contradict the spec's own numbers.
      if (blockHeight > regionBottom - regionTop) {
         problems.push({ nodeId: box.nodeId, label: box.label, reason: `${lines.length} lines (${Math.round(blockHeight)} px) taller than the safe region (${Math.round(regionBottom - regionTop)} px)` });
         continue;
      }
      const firstCentre = regionCentre - blockHeight / 2 + TEXT_SIZE / 2;
      for (let index = 0; index < lines.length; index += 1) {
         const line = lines[index];
         const centreY = firstCentre + index * LINE_PITCH;
         const d = centreY - (box.y + box.height / 2);
         const inset = horizontalInset(box.kind, box.height, d);
         const halfRoom = box.width / 2 - inset - 4;
         const halfText = charWidth(line) / 2;
         if (halfText > halfRoom) {
            problems.push({ nodeId: box.nodeId, label: box.label, reason: `line "${line}" (~${Math.round(charWidth(line))} px) line ${index + 1} crosses the outline (room ${Math.round(halfRoom * 2)} px)` });
            break;
         }
      }
   }
   return problems;
}
