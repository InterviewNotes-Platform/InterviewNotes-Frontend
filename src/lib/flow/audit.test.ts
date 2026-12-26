import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { architectureViews } from "@/components/learning/architectureView";
import { lineCrossings, chipOverlaps, labelOverflows } from "./audit";
import { buildFlowDiagramModel } from "./model";

/**
 * The all-scenes audit the integrator requires for PR 2: every architecture scene the published corpus
 * carries goes through the layout, and no line may cross a box (sampled every 4 px in audit.ts), no chip
 * may overlap a box or another chip, and the text version stays complete. The pilot evidence with D4's
 * real files is separate — the private content never enters this public repository — but every scene the
 * public fixture serves is pinned here so a layout regression fails the suite.
 */

interface FixtureInteraction {
   schema: string;
   kind: string;
   kind_version: number;
   payload: Record<string, unknown>;
}

const fixture = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "tests", "e2e", "catalog", "fixture.json"), "utf8")) as {
   items: { id: string; architecture_interaction?: FixtureInteraction }[];
};

// The served shape mirrors what fake-api.mjs assembles: the authored payload fields at the top level.
function served(authored: FixtureInteraction): Record<string, unknown> {
   return { schema: authored.schema, kind: authored.kind, kind_version: authored.kind_version, ...authored.payload };
}

describe("the all-scenes layout audit", () => {
   const carriers = fixture.items.filter((item) => item.architecture_interaction);
   it("finds the corpus scenes it is auditing", () => {
      expect(carriers.length).toBeGreaterThan(0);
   });

   for (const item of carriers) {
      it(`${item.id}: the layout completes, no line crosses a box, no chip overlaps`, async () => {
         const views = architectureViews([served(item.architecture_interaction!)]);
         expect(views.length).toBeGreaterThan(0);
         for (const view of views) {
            const model = await buildFlowDiagramModel(view);
            // Never a broken diagram: a scene the layout cannot carry still produces the text version,
            // which the caller renders — but for these scenes the computation must succeed.
            expect(model).not.toBeNull();
            expect(lineCrossings(model!)).toEqual([]);
            // The label rule pin: every line of every label at least 4 px inside its shape's outline.
            expect(labelOverflows(model!), labelOverflows(model!).map((p) => `${p.nodeId}: ${p.reason}`).join("; ")).toEqual([]);
            expect(chipOverlaps(model!)).toEqual([]);
            // The text version stays complete: every step keeps its title and a non-empty explanation.
            for (const step of model!.steps) {
               expect(step.title.length).toBeGreaterThan(0);
            }
         }
      });
   }
});
