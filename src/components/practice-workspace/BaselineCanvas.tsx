"use client";

import { ReactFlowProvider } from "@xyflow/react";
import { CanvasView } from "@/components/practice-graph/CanvasView";
import type { GraphEditor } from "@/components/practice-graph/useGraphEditor";

/**
 * The frozen before-view drawing, in its own chunk with everything from `@xyflow/react`: the same canvas the margin
 * uses, view-only end to end — the learner can pan, zoom and select to read, and nothing in it accepts a write.
 */
export function BaselineCanvas({ editor }: { editor: GraphEditor }) {
   return (
      <ReactFlowProvider>
         <div className="pg-editor pg-design h-full min-h-[24rem]" data-baseline-canvas="">
            <CanvasView editor={editor} viewOnly />
         </div>
      </ReactFlowProvider>
   );
}
