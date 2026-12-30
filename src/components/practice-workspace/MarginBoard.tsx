"use client";

import { useCallback, type ReactNode } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import { DiagramEditorView } from "@/components/practice-graph/DiagramEditor";
import { useGraphEditorMaybe } from "@/components/practice-graph/useGraphEditor";
import { LIMITS } from "@/lib/practice-graph/vocabulary";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DiagramEngine, Refusal } from "@/lib/practice-graph/diagramSave";
import type { MlSubsection } from "@/lib/practice-workspace/stages";
import type { StageEngine } from "@/lib/practice-workspace/stageSave";
import type { Position, ChallengeOut } from "@/lib/practice-workspace/types";
import { MarginPanel } from "./MarginPanel";
import type { useStageGuide } from "./useStageGuide";

export type MarginDiagram =
   | { kind: "loading" }
   | { kind: "failed"; retry: () => void }
   | { kind: "ready"; engine: DiagramEngine; refusal: Refusal | null };

interface Props {
   diagram: MarginDiagram;
   readOnly: boolean;
   canvasOverlay?: ReactNode;
   attemptId: string;
   position: Position;
   stageEngine: StageEngine;
   mlSubsections?: readonly MlSubsection[];
   guide: ReturnType<typeof useStageGuide>;
   challenge: ChallengeOut | null;
   ownQuestionsSaved: boolean;
   marginFolded: boolean;
   onFoldMargin: (folded: boolean) => void;
   previous: Position | null;
   next: Position | null;
   onGo: (position: Position) => void;
}

function Frame({ editor, diagram, readOnly, canvasOverlay, attemptId, position, stageEngine, mlSubsections, guide, challenge, ownQuestionsSaved, marginFolded, onFoldMargin, previous, next, onGo }: Omit<Props, "diagram"> & { editor: import("@/components/practice-graph/useGraphEditor").GraphEditor | null; diagram: MarginDiagram }) {
   const confirmLargeDelete = useCallback(
      (count: number) => window.confirm(`Deleting this component also deletes ${count - 1} connections. That is more than the ${LIMITS.max_tombstoned_elements} elements the server can keep for restoring, so once it is saved it cannot be undone. Delete it?`),
      [],
   );
   return (
      <div className={cn("flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background", marginFolded ? "md:flex-row" : "lg:flex-row")} data-margin-board="">
         <div className="min-w-0 flex-1">
            {diagram.kind === "ready" && editor ? (
               <DiagramEditorView editor={editor} refusal={diagram.refusal} variant="design" canvasOverlay={canvasOverlay} hideSide />
            ) : diagram.kind === "failed" ? (
               <div className="grid h-full place-items-center p-6">
                  <div role="alert" className="grid justify-items-center gap-3 rounded-lg bg-surface px-6 py-10 text-center">
                     <p className="m-0 text-body text-muted-foreground">We could not load your diagram. Your written work is not affected.</p>
                     <Button type="button" className="min-h-11" onClick={diagram.retry}>
                        Try again
                     </Button>
                  </div>
               </div>
            ) : (
               <div className="grid h-full place-items-center p-6">
                  <p role="status" className="py-12 text-center text-body text-muted-foreground">
                     Loading your diagram…
                  </p>
               </div>
            )}
         </div>
         <MarginPanel editor={editor} readOnly={readOnly} confirmLargeDelete={confirmLargeDelete} attemptId={attemptId} position={position} stageEngine={stageEngine} mlSubsections={mlSubsections} guide={guide} challenge={challenge} ownQuestionsSaved={ownQuestionsSaved} folded={marginFolded} onFold={onFoldMargin} previous={previous} next={next} onGo={onGo} />
      </div>
   );
}

/**
 * The approved screen-6 arrangement ("The margin"): the drawing takes the page and every writing surface sits in the margin
 * beside it — under it at full width on a phone. The editor state is hoisted here, so the canvas, the margin's notes and the
 * Outline share one draft, one selection and one undo history, and React Flow stays inside the attempt route's own chunk.
 */
export function MarginBoard({ diagram, readOnly, canvasOverlay, ...margin }: Props) {
   // The tree is stable across the diagram read: the hook runs behind an inert engine until the real one exists, so the margin
   // never remounts — text typed while the diagram loads keeps its focus, the open entry and the Notes/Outline view.
   const editor = useGraphEditorMaybe(diagram.kind === "ready" ? diagram.engine : null, readOnly);
   return (
      <ReactFlowProvider>
         <Frame editor={editor} diagram={diagram} readOnly={readOnly} canvasOverlay={canvasOverlay} {...margin} />
      </ReactFlowProvider>
   );
}
