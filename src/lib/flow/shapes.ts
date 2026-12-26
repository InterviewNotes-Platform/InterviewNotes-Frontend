import type { LayoutPoint } from "./layout";

/**
 * Pure SVG geometry for the flow diagram (RD-1 §6b items 2-4). Every helper returns a path `d` string in
 * layout coordinates; nothing here knows about React, themes or scaling — the renderer composes them.
 * Deliberately NOT server-only: the client island re-renders the same geometry after hydration, and only
 * the elkjs layout itself (layout.ts) is forbidden in browser bundles.
 */

/** Rounded rectangle (component shape): 8 px corners on a 156 x 70 box. */
export function rectPath(x: number, y: number, width: number, height: number, radius = 8): string {
   const r = Math.min(radius, width / 2, height / 2);
   return [
      `M ${x + r} ${y}`,
      `H ${x + width - r}`,
      `A ${r} ${r} 0 0 1 ${x + width} ${y + r}`,
      `V ${y + height - r}`,
      `A ${r} ${r} 0 0 1 ${x + width - r} ${y + height}`,
      `H ${x + r}`,
      `A ${r} ${r} 0 0 1 ${x} ${y + height - r}`,
      `V ${y + r}`,
      `A ${r} ${r} 0 0 1 ${x + r} ${y}`,
      "Z",
   ].join(" ");
}

/** Cylinder (data store): ellipse cap and base on a rectangular body. */
export function cylinderPath(x: number, y: number, width: number, height: number): string {
   const rx = width / 2;
   const ry = Math.min(10, height / 4);
   return [
      `M ${x} ${y + ry}`,
      `A ${rx} ${ry} 0 0 1 ${x + width} ${y + ry}`,
      `V ${y + height - ry}`,
      `A ${rx} ${ry} 0 0 1 ${x} ${y + height - ry}`,
      "Z",
      `M ${x} ${y + ry}`,
      `A ${rx} ${ry} 0 0 0 ${x + width} ${y + ry}`,
   ].join(" ");
}

/** Pill (actor or outside system): fully rounded ends, drawn dashed by the caller. */
export function pillPath(x: number, y: number, width: number, height: number): string {
   const r = height / 2;
   return [
      `M ${x + r} ${y}`,
      `H ${x + width - r}`,
      `A ${r} ${r} 0 0 1 ${x + width - r} ${y + height}`,
      `H ${x + r}`,
      `A ${r} ${r} 0 0 1 ${x + r} ${y}`,
      "Z",
   ].join(" ");
}

/**
 * Cubic spline chain through every point (item 4): control points sit one third of the way along each
 * segment so the curve passes through all of them and stays inside the layout's corridor behaviour.
 */
export function splinePath(points: LayoutPoint[]): string {
   if (points.length < 2) return "";
   const parts = [`M ${points[0].x} ${points[0].y}`];
   for (let i = 0; i < points.length - 1; i++) {
      const [p0, p1, p2] = [points[Math.max(0, i - 1)], points[i], points[i + 1]];
      const p3 = points[Math.min(points.length - 1, i + 2)];
      const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
      const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
      parts.push(`C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`);
   }
   return parts.join(" ");
}

/**
 * Orthogonal path with corners rounded to at most `radius` px (item 3): at every interior turn a quarter
 * arc replaces the corner. Radius shrinks at short segments so adjacent arcs never overlap.
 */
export function orthogonalPath(points: LayoutPoint[], radius: number): string {
   if (points.length < 2) return "";
   if (points.length === 2 || radius <= 0) {
      return `M ${points[0].x} ${points[0].y} ` + points.slice(1).map((p) => `L ${p.x} ${p.y}`).join(" ");
   }
   const parts = [`M ${points[0].x} ${points[0].y}`];
   for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1];
      const corner = points[i];
      const next = points[i + 1];
      if (!next) {
         parts.push(`L ${corner.x} ${corner.y}`);
         break;
      }
      const inLength = Math.hypot(corner.x - prev.x, corner.y - prev.y);
      const outLength = Math.hypot(next.x - corner.x, next.y - corner.y);
      const r = Math.min(radius, inLength / 2, outLength / 2);
      if (r < 1) {
         parts.push(`L ${corner.x} ${corner.y}`);
         continue;
      }
      const inUnit = { x: (corner.x - prev.x) / inLength, y: (corner.y - prev.y) / inLength };
      const outUnit = { x: (next.x - corner.x) / outLength, y: (next.y - corner.y) / outLength };
      const before = { x: corner.x - inUnit.x * r, y: corner.y - inUnit.y * r };
      const after = { x: corner.x + outUnit.x * r, y: corner.y + outUnit.y * r };
      parts.push(`L ${before.x} ${before.y}`);
      parts.push(`Q ${corner.x} ${corner.y} ${after.x} ${after.y}`);
   }
   return parts.join(" ");
}

/**
 * Chevron arrowhead (item 4): an open chevron 9 px long, 8 px wide, pointing along `direction`, with its
 * tip at `tip`. Returns the two strokes as one path.
 */
export function chevronPath(tip: LayoutPoint, direction: LayoutPoint): string {
   const length = Math.hypot(direction.x, direction.y) || 1;
   const unit = { x: direction.x / length, y: direction.y / length };
   const normal = { x: -unit.y, y: unit.x };
   const back = { x: tip.x - unit.x * 9, y: tip.y - unit.y * 9 };
   const a = { x: back.x + normal.x * 4, y: back.y + normal.y * 4 };
   const b = { x: back.x - normal.x * 4, y: back.y - normal.y * 4 };
   return `M ${a.x} ${a.y} L ${tip.x} ${tip.y} L ${b.x} ${b.y}`;
}

/** The direction of travel at the end of a polyline, for orienting arrowheads. */
export function endDirection(points: LayoutPoint[]): LayoutPoint {
   for (let i = points.length - 1; i > 0; i--) {
      const dx = points[i].x - points[i - 1].x;
      const dy = points[i].y - points[i - 1].y;
      if (Math.hypot(dx, dy) > 0.5) return { x: dx, y: dy };
   }
   return { x: 1, y: 0 };
}

/** The direction a RETURN arrow at the line's start must point: back into the source, opposite the
    direction of travel (Devin Review on e7572ed — same-facing chevrons hid two-way links under the box). */
export function returnDirection(points: LayoutPoint[]): LayoutPoint {
   const d = startDirection(points);
   return { x: -d.x, y: -d.y };
}

export function startDirection(points: LayoutPoint[]): LayoutPoint {
   for (let i = 0; i < points.length - 1; i++) {
      const dx = points[i + 1].x - points[i].x;
      const dy = points[i + 1].y - points[i].y;
      if (Math.hypot(dx, dy) > 0.5) return { x: dx, y: dy };
   }
   return { x: 1, y: 0 };
}
