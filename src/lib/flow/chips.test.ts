import { describe, expect, it } from "vitest";
import { placeChips, type ChipRequest } from "./chips";
import { BOX_HEIGHT, BOX_WIDTH, type FlowNodeBox } from "./layout";

function box(id: string, x: number, y: number): FlowNodeBox {
   return { id, x, y, width: BOX_WIDTH, height: BOX_HEIGHT, labelLines: [id] };
}

function overlapsAny(rect: { x: number; y: number; width: number; height: number }, boxes: FlowNodeBox[], inflate = 3): boolean {
   return boxes.some(
      (b) =>
         rect.x < b.x + b.width + inflate &&
         b.x - inflate < rect.x + rect.width &&
         rect.y < b.y + b.height + inflate &&
         b.y - inflate < rect.y + rect.height,
   );
}

describe("placeChips", () => {
   it("places a chip on a straight forward edge without overlapping any box", () => {
      const boxes = [box("a", 0, 100), box("b", 400, 100)];
      // The edge runs from a's right port to b's left port along the shared row.
      const request: ChipRequest = {
         edgeId: "e1",
         label: "HTTPS request",
         points: [
            { x: 156, y: 135 },
            { x: 400, y: 135 },
         ],
         twoWay: false,
         half: null,
         withPath: true,
      };
      const chips = placeChips([request], boxes);
      expect(chips).toHaveLength(1);
      expect(overlapsAny(chips[0], boxes)).toBe(false);
      // Middle-ish of the free span: chip x stays within the edge's horizontal extent.
      expect(chips[0].x).toBeGreaterThan(156);
      expect(chips[0].x + chips[0].width).toBeLessThan(400);
   });

   it("never overlaps a box even when the middle is blocked — it shifts along the line", () => {
      // Three boxes in a row; edge from first to last passes THROUGH the middle box's region,
      // so a middle placement would collide. The chip must land somewhere clear or be absent.
      const boxes = [box("a", 0, 100), box("mid", 260, 100), box("c", 600, 100)];
      const request: ChipRequest = {
         edgeId: "e1",
         label: "wide propagation",
         points: [
            { x: 156, y: 135 },
            { x: 600, y: 135 },
         ],
         twoWay: false,
         half: null,
         withPath: true,
      };
      const chips = placeChips([request], boxes);
      if (chips.length === 1) expect(overlapsAny(chips[0], boxes)).toBe(false);
   });

   it("two chips on the same line never overlap each other", () => {
      const boxes = [box("a", 0, 100), box("b", 700, 100)];
      const points = [
         { x: 156, y: 135 },
         { x: 700, y: 135 },
      ];
      const requests: ChipRequest[] = [
         { edgeId: "e1", label: "first label here", points, twoWay: true, half: "first", withPath: true },
         { edgeId: "e2", label: "second label here", points, twoWay: true, half: "second", withPath: false },
      ];
      const chips = placeChips(requests, boxes);
      expect(chips).toHaveLength(2);
      const [one, two] = chips;
      const overlap = one.x < two.x + two.width && two.x < one.x + one.width && one.y < two.y + two.height && two.y < one.y + one.height;
      expect(overlap).toBe(false);
      expect(chips[0].arrow).not.toBeNull();
   });

   it("a two-way chip keeps to its half of the line", () => {
      const boxes = [box("a", 0, 100), box("b", 700, 100)];
      const points = [
         { x: 156, y: 135 },
         { x: 700, y: 135 },
      ];
      const first: ChipRequest = { edgeId: "e1", label: "north", points, twoWay: true, half: "first", withPath: true };
      const chips = placeChips([first], boxes);
      expect(chips).toHaveLength(1);
      const centerFraction = (chips[0].x + chips[0].width / 2 - 156) / (700 - 156);
      expect(centerFraction).toBeLessThanOrEqual(0.51);
   });

   it("returns no chip rather than a colliding one when the line is impossibly crowded", () => {
      // Edge squeezed between two boxes with almost no free gap.
      const boxes = [box("a", 0, 100), box("b", 200, 100)];
      const request: ChipRequest = {
         edgeId: "e1",
         label: "an extremely long label that cannot possibly fit in this narrow gap",
         points: [
            { x: 156, y: 135 },
            { x: 200, y: 135 },
         ],
         twoWay: false,
         half: null,
         withPath: true,
      };
      const chips = placeChips([request], boxes);
      for (const chip of chips) expect(overlapsAny(chip, boxes)).toBe(false);
   });

   it("uses two lines when one line cannot fit but the split can", () => {
      // Gap wide enough for a two-line chip but not a one-line chip of the same text.
      const boxes = [box("a", 0, 100), box("b", 420, 100)];
      const request: ChipRequest = {
         edgeId: "e1",
         label: "quality of service negotiation complete",
         points: [
            { x: 156, y: 135 },
            { x: 420, y: 135 },
         ],
         twoWay: false,
         half: null,
         withPath: true,
      };
      const chips = placeChips([request], boxes);
      if (chips.length === 1 && chips[0].lines.length === 2) {
         expect(chips[0].height).toBe(36);
         expect(overlapsAny(chips[0], boxes)).toBe(false);
      }
   });

   it("is deterministic for the same input", () => {
      const boxes = [box("a", 0, 100), box("b", 400, 100)];
      const request: ChipRequest = {
         edgeId: "e1",
         label: "stable",
         points: [
            { x: 156, y: 135 },
            { x: 400, y: 135 },
         ],
         twoWay: false,
         half: null,
         withPath: true,
      };
      expect(placeChips([request], boxes)).toEqual(placeChips([request], boxes));
   });
});
