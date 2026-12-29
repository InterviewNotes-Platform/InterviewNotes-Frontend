import { describe, expect, it } from "vitest";
import { chevronPath, endDirection, returnDirection, startDirection } from "./shapes";

describe("arrow directions", () => {
   // The line leaves the source rightward and travels on: the end arrow points forward along the travel,
   // the return arrow at the start points back into the source — never both the same way (Devin Review on
   // e7572ed: a two-way link whose chevrons faced the same way read as one-way under the source box).
   const points = [
      { x: 100, y: 50 },
      { x: 180, y: 50 },
      { x: 180, y: 140 },
   ];

   it("the end arrow points along the travel and the return arrow exactly opposite the start travel", () => {
      // The vectors are raw travel deltas (chevronPath normalizes them); the signs carry the direction.
      const forward = endDirection(points);
      expect(forward.x).toBeCloseTo(0);
      expect(forward.y).toBeGreaterThan(0);
      const start = startDirection(points);
      expect(start.x).toBeGreaterThan(0);
      expect(start.y).toBeCloseTo(0);
      const back = returnDirection(points);
      expect(back.x).toBeCloseTo(-start.x);
      expect(back.y).toBeCloseTo(-start.y);
   });

   it("the return chevron's tip leads its back points towards the source", () => {
      // chevronPath(tip, direction) opens backwards along direction: with the reversed direction the two
      // back points sit INSIDE the line (positive x of the tip), so the visible arrowhead points back at
      // the source box instead of hiding beneath it.
      const tip = points[0];
      const d = chevronPath(tip, returnDirection(points));
      const numbers = d.match(/-?\d+(\.\d+)?/g)!.map(Number);
      const [ax, , tipX, , bx] = [numbers[0], numbers[1], numbers[2], numbers[3], numbers[4]];
      expect(tipX).toBeLessThan(ax);
      expect(tipX).toBeLessThan(bx);
   });
});
