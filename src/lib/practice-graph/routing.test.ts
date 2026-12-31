import { describe, expect, it } from "vitest";
import { routeOne, type Rect } from "./routing";

// Shapes at the editor's real sizes (a service is 140 by 60). Scenarios are axis-aligned so the intent reads off the numbers.
const box = (x: number, y: number, w = 140, h = 60): Rect => ({ x, y, w, h });

/** Sample the winning path's curve itself (not the control points — a Bezier never touches most of its hull) and report whether any sample falls inside the obstacle. */
function passesThrough(d: string, obstacle: Rect): boolean {
   const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
   const [sx, sy] = numbers;
   const inside = (x: number, y: number) => x > obstacle.x && x < obstacle.x + obstacle.w && y > obstacle.y && y < obstacle.y + obstacle.h;
   // Each cubic is six numbers after the move's two: sample twenty points per segment independently of the router's own clipping.
   for (let seg = 0; seg * 6 + 8 <= numbers.length; seg++) {
      const o = 2 + seg * 6;
      const [x1, y1, x2, y2, x3, y3] = numbers.slice(o, o + 6);
      const [x0, y0] = seg === 0 ? [sx, sy] : numbers.slice(o - 2, o);
      for (let k = 1; k <= 20; k++) {
         const t = k / 20;
         const u = 1 - t;
         const x = u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
         const y = u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
         if (inside(x, y)) return true;
      }
   }
   return false;
}

describe("the bounded router, against the contract's arrow routing (§5.2)", () => {
   it("a direct arrow with nothing in the way stays direct and clear", () => {
      const a = box(0, 0);
      const b = box(400, 0);
      const { route } = routeOne(a, b, [], -1);
      expect(route.clear).toBe(true);
      expect(route.family).toBe("direct");
   });

   it("an arrow that would hide behind a part arcs over or under it instead of passing through", () => {
      const a = box(0, 0);
      const b = box(400, 0);
      const obstacle = box(200 - 70, -30); // squarely on the straight line between them
      const { route } = routeOne(a, b, [obstacle], -1);
      expect(route.clear).toBe(true);
      expect(route.family).not.toBe("direct");
      expect(passesThrough(route.d, obstacle)).toBe(false);
   });

   it("routing avoids obstacles in the vertical direction too: parts stacked above one another never connect through an unrelated third part", () => {
      const a = box(0, 0);
      const b = box(0, 400); // directly below
      const obstacle = box(10, 170, 120, 60); // between them on the vertical line (the direct path runs down x = 70)
      const { route } = routeOne(a, b, [obstacle], -1);
      expect(route.clear).toBe(true);
      expect(route.family).not.toBe("direct");
      expect(passesThrough(route.d, obstacle)).toBe(false);
   });

   it("a return arrow never shares the forward arrow's path: the pair arcs opposite ways and both stay clear", () => {
      const a = box(0, 0);
      const b = box(400, 0);
      // In the real graph the return edge's endpoints are swapped: its route mirrors the forward one, and the perpendicular
      // bend flips side with the direction — so the pair arcs opposite ways even before obstacles enter it.
      const forward = routeOne(a, b, [], 0).route;
      const back = routeOne(b, a, [], 1).route;
      expect(forward.d).not.toBe(back.d);
      const centreY = 30;
      expect(Math.sign(forward.mid.y - centreY)).not.toBe(Math.sign(back.mid.y - centreY));
      // With an obstacle on the shared straight path, both members of the pair still route clear.
      const obstacle = box(200 - 70, -30);
      expect(routeOne(a, b, [obstacle], 0).route.clear).toBe(true);
      expect(routeOne(b, a, [obstacle], 1).route.clear).toBe(true);
   });

   it("the candidate count stays bounded no matter how bad the obstacle field is", () => {
      const a = box(0, 0);
      const b = box(400, 400);
      const wall = Array.from({ length: 12 }, (_, i) => box(100 + i * 30, 100 + i * 25, 40, 200));
      const { route } = routeOne(a, b, wall, -1);
      expect(route.candidates).toBeLessThanOrEqual(60);
      expect(typeof route.clear).toBe("boolean");
   });
});
