import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { newId } from "@/lib/practice-graph/ids";
import type { DiagramDraft } from "@/lib/practice-graph/model";
import { StaticLearnerGraph } from "./StaticLearnerGraph";

function draftWithBend(): { draft: DiagramDraft; edgeId: string } {
   const a = newId("n", 3000);
   const b = newId("n", 3001);
   const edgeId = newId("e", 3002);
   return {
      edgeId,
      draft: {
         graph: {
            schema: "in.arch-graph/1",
            nodes: [
               { id: a, type: "service", subtype: null, label: "API", explanation: "", boundary: null },
               { id: b, type: "database", subtype: null, label: "Store", explanation: "", boundary: null },
            ],
            edges: [{ id: edgeId, from: a, to: b, kind: "write", tag: "", explanation: "" }],
            boundaries: [],
         },
         layout: {
            nodes: {
               [a]: { x: 0, y: 0, w: 140, h: 64 },
               [b]: { x: 300, y: 0, w: 140, h: 64 },
            },
            edges: { [edgeId]: [{ x: 180, y: 120 }] },
         },
      },
   };
}

describe("static learner graph", () => {
   it("draws the learner's saved bend instead of merging the connection into a straight overlapping line", () => {
      const { draft } = draftWithBend();
      const { container } = render(<StaticLearnerGraph draft={draft} ariaLabel="Saved drawing" />);
      const polyline = container.querySelector("polyline");
      expect(polyline?.getAttribute("points")).toBe("70,32 180,120 370,32");
      expect(container.querySelector("svg")?.getAttribute("viewBox")).toBe("-16 -16 472 152");
   });
});
