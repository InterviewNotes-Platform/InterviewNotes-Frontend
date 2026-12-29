import "server-only";
import type { FlowNodeBox, LayoutPoint } from "./layout";

/**
 * Label chips on lit arrows (RD-1 §6b item 6). Server-side geometry: each active edge with a `short_label`
 * earns one outlined chip on its own line, placed by a collision search along the path — positions from 10 %
 * to 90 % nearest the middle first, one line then two lines split at the space nearest the middle, also just
 * beside the line offset perpendicular. A chip may never overlap a box (inflated 3 px) or another chip; when
 * nothing fits the edge carries no chip — its text stays in "What moves", and a chip is never drawn away from
 * its line with a pointer.
 *
 * Text width is measured by a deterministic per-character table at 12.5 px weight 600, biased wide: exact
 * font metrics belong to the browser, but a chip that estimates narrow and lands wide would collide, so the
 * table rounds up. Measurement never changes placement inputs, so the geometry stays reproducible server-side.
 */

export interface ChipPlacement {
   edgeId: string;
   /** Top-left of the chip rectangle in layout coordinates. */
   x: number;
   y: number;
   width: number;
   height: number;
   lines: [string] | [string, string];
   /** Direction arrow prefix for a two-way link, taken from the line's direction at the chip's point. */
   arrow: "→" | "←" | "↑" | "↓" | null;
   /** Path fraction the chip anchors at, for drawing order stability. */
   at: number;
}

const CHIP_HEIGHT_ONE = 22;
const CHIP_HEIGHT_TWO = 36;
const PAD_X = 7;
const BOX_INFLATE = 3;
/** Per-character width at 12.5 px sans weight 600, biased wide so collisions err on the safe side. */
function textWidth(text: string): number {
   let width = 0;
   for (const char of text) {
      if ("iljtf.,'".includes(char)) width += 3.5;
      else if ("mwMW".includes(char)) width += 11;
      else if (char === " ") width += 3.5;
      else if (char >= "0" && char <= "9") width += 7.5;
      else if (char >= "A" && char <= "Z") width += 8.5;
      else width += 7;
   }
   return width;
}

/** Split a label at the space nearest the middle for the two-line trial; never inside a word. */
function splitTwoLines(label: string): [string, string] | null {
   const middle = label.length / 2;
   let best = -1;
   let bestDistance = Infinity;
   for (let i = 0; i < label.length; i++) {
      if (label[i] !== " ") continue;
      const distance = Math.abs(i - middle);
      if (distance < bestDistance) {
         best = i;
         bestDistance = distance;
      }
   }
   if (best < 0) return null;
   const first = label.slice(0, best).trim();
   const second = label.slice(best + 1).trim();
   return first && second ? [first, second] : null;
}

interface Rect {
   x: number;
   y: number;
   width: number;
   height: number;
}

function overlaps(a: Rect, b: Rect): boolean {
   return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** The point at fraction `at` along a polyline, and the line's direction there. */
function alongPath(points: LayoutPoint[], at: number): { point: LayoutPoint; direction: LayoutPoint } {
   const lengths: number[] = [];
   let total = 0;
   for (let i = 0; i < points.length - 1; i++) {
      const length = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
      lengths.push(length);
      total += length;
   }
   let remaining = total * at;
   for (let i = 0; i < lengths.length; i++) {
      if (remaining <= lengths[i] || i === lengths.length - 1) {
         const fraction = lengths[i] === 0 ? 0 : remaining / lengths[i];
         const [a, b] = [points[i], points[i + 1]];
         return {
            point: { x: a.x + (b.x - a.x) * fraction, y: a.y + (b.y - a.y) * fraction },
            direction: { x: b.x - a.x, y: b.y - a.y },
         };
      }
      remaining -= lengths[i];
   }
   return { point: points[points.length - 1], direction: { x: 1, y: 0 } };
}

function arrowOf(direction: LayoutPoint, forward: boolean): "→" | "←" | "↑" | "↓" {
   const horizontal = Math.abs(direction.x) >= Math.abs(direction.y);
   let arrow: "→" | "←" | "↑" | "↓";
   if (horizontal) arrow = direction.x >= 0 ? "→" : "←";
   else arrow = direction.y >= 0 ? "↓" : "↑";
   if (!forward) {
      arrow = { "→": "←", "←": "→", "↑": "↓", "↓": "↑" }[arrow] as typeof arrow;
   }
   return arrow;
}

export interface ChipRequest {
   edgeId: string;
   label: string;
   /** The edge's route in layout coordinates. */
   points: LayoutPoint[];
   /** On a two-way link the chip text opens with the line's direction arrow at the chip's point. */
   twoWay: boolean;
   /** Two-way links place one chip per half; the direction running with the path goes in the first half. */
   half: "first" | "second" | null;
   /** True when this label's direction runs with the path direction (decides arrow orientation). */
   withPath: boolean;
}

/**
 * Place the chips for one view's active edges. Chips are attempted in input order; a placed chip becomes
 * an obstacle for the next. Edges without a fit carry no chip — absence is the spec's outcome, not an error.
 */
export function placeChips(requests: ChipRequest[], boxes: FlowNodeBox[]): ChipPlacement[] {
   const inflated: Rect[] = boxes.map((box) => ({
      x: box.x - BOX_INFLATE,
      y: box.y - BOX_INFLATE,
      width: box.width + BOX_INFLATE * 2,
      height: box.height + BOX_INFLATE * 2,
   }));
   const placed: Rect[] = [];
   const out: ChipPlacement[] = [];
   for (const request of requests) {
      const oneLine = request.label;
      const twoLines = splitTwoLines(request.label);
      // Positions from 10 % to 90 % nearest the middle first; a two-way chip keeps to its half.
      const fractions: number[] = [];
      const [low, high] = request.half === "first" ? [0.1, 0.5] : request.half === "second" ? [0.5, 0.9] : [0.1, 0.9];
      const center = (low + high) / 2;
      for (let step = 0; step <= 8; step++) {
         const delta = (step / 8) * ((high - low) / 2);
         if (step === 0) fractions.push(center);
         else {
            fractions.push(center - delta);
            fractions.push(center + delta);
         }
      }
      const clamped = [...new Set(fractions.filter((fraction) => fraction >= low - 0.001 && fraction <= high + 0.001))];
      let fitted: ChipPlacement | null = null;
      outer: for (const at of clamped) {
         // One line first, then two lines split at the space nearest the middle; each on the line, then beside it.
         const variants: { lines: [string] | [string, string]; width: number; height: number }[] = [
            { lines: [oneLine], width: textWidth(oneLine) + PAD_X * 2, height: CHIP_HEIGHT_ONE },
         ];
         if (twoLines) {
            variants.push({
               lines: twoLines,
               width: Math.max(textWidth(twoLines[0]), textWidth(twoLines[1])) + PAD_X * 2,
               height: CHIP_HEIGHT_TWO,
            });
         }
         const { point, direction } = alongPath(request.points, at);
         const length = Math.hypot(direction.x, direction.y) || 1;
         const normal = { x: -direction.y / length, y: direction.x / length };
         for (const variant of variants) {
            for (const offset of [0, variant.height * 0.75 + 6, -(variant.height * 0.75 + 6)]) {
               const cx = point.x + normal.x * offset;
               const cy = point.y + normal.y * offset;
               const rect: Rect = { x: cx - variant.width / 2, y: cy - variant.height / 2, width: variant.width, height: variant.height };
               if (inflated.some((box) => overlaps(rect, box))) continue;
               if (placed.some((other) => overlaps(rect, other))) continue;
               placed.push(rect);
               fitted = {
                  edgeId: request.edgeId,
                  x: rect.x,
                  y: rect.y,
                  width: rect.width,
                  height: rect.height,
                  lines: variant.lines,
                  arrow: request.twoWay ? arrowOf(direction, request.withPath) : null,
                  at,
               };
               break outer;
            }
         }
      }
      if (fitted) out.push(fitted);
   }
   return out;
}
