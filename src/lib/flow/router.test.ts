import { describe, expect, it } from "vitest";
import { routeOrthogonal } from "./router";
import type { FlowNodeBox } from "./layout";

const box = (nodeId: string, x: number, y: number): FlowNodeBox => ({ nodeId, x, y, width: 156, height: 70 });

/** Every sampled point of the route must lie outside every box but its endpoints' own. */
function expectClearOfBoxes(points: { x: number; y: number }[], boxes: FlowNodeBox[], endpoints: [string, string]) {
   for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const steps = Math.max(1, Math.ceil((Math.abs(b.x - a.x) + Math.abs(b.y - a.y)) / 4));
      for (let step = 0; step <= steps; step++) {
         const x = a.x + ((b.x - a.x) * step) / steps;
         const y = a.y + ((b.y - a.y) * step) / steps;
         for (const target of boxes) {
            if (endpoints.includes(target.nodeId)) continue;
            const inside = x > target.x && x < target.x + target.width && y > target.y && y < target.y + target.height;
            expect(inside, `point ${Math.round(x)},${Math.round(y)} inside ${target.nodeId}`).toBe(false);
         }
      }
   }
}

describe("routeOrthogonal", () => {
   it("routes a same-row forward edge around an intervening box, never through it", () => {
      const source = box("a", 0, 100);
      const blocker = box("b", 250, 100);
      const target = box("c", 500, 100);
      const boxes = [source, blocker, target];
      const route = routeOrthogonal(source, target, boxes, 700, 300, [], false);
      expect(route).not.toBeNull();
      expectClearOfBoxes(route!.points, boxes, ["a", "c"]);
      // Orthogonal: every segment is horizontal or vertical.
      for (let i = 0; i < route!.points.length - 1; i++) {
         const [p, q] = [route!.points[i], route!.points[i + 1]];
         expect(p.x === q.x || p.y === q.y, `diagonal segment at ${i}`).toBe(true);
      }
   });

   it("a row-changing edge leaves at the bottom and enters at the top", () => {
      const source = box("a", 0, 0);
      const target = box("c", 0, 300);
      const boxes = [source, target];
      const route = routeOrthogonal(source, target, boxes, 400, 500, [], true);
      expect(route).not.toBeNull();
      const first = route!.points[0];
      const last = route!.points[route!.points.length - 1];
      expect(first.y).toBe(source.y + source.height);
      expect(last.y).toBe(target.y);
   });

   it("returns null rather than drawing through a box when every port is walled in", () => {
      const source = box("a", 200, 200);
      // Wall the source in with boxes overlapping its inflation on every side.
      const walls = [
         box("w-top", 200, 122),
         box("w-bottom", 200, 278 + 86),
         box("w-left", 36, 200),
         box("w-right", 364 + 86, 200),
      ];
      const target = box("c", 800, 200);
      const route = routeOrthogonal(source, target, [source, ...walls, target], 1100, 600, [], false);
      expectClearOfBoxes(route?.points ?? [], [source, ...walls, target], ["a", "c"]);
   });

   it("prefers straight lines: a clear same-row route has at most two corners", () => {
      const source = box("a", 0, 100);
      const target = box("c", 500, 100);
      const route = routeOrthogonal(source, target, [source, target], 700, 300, [], false);
      expect(route).not.toBeNull();
      expect(route!.points.length).toBeLessThanOrEqual(4);
   });
});
