"use client";

import dynamic from "next/dynamic";
import { Component, useCallback, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useGraphEditorMaybe } from "@/components/practice-graph/useGraphEditor";
import type { DiagramEditorViewProps } from "@/components/practice-graph/DiagramEditor";
import { LIMITS } from "@/lib/practice-graph/vocabulary";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DiagramEngine, Refusal } from "@/lib/practice-graph/diagramSave";
import type { MlSubsection } from "@/lib/practice-workspace/stages";
import type { StageEngine } from "@/lib/practice-workspace/stageSave";
import type { Position, ChallengeOut } from "@/lib/practice-workspace/types";
import { MarginPanel } from "./MarginPanel";
// The canvas is the one piece of the board that needs `@xyflow/react`: it stays in its own lazy chunk, so nothing from
// React Flow is in the margin chrome's chunk — the graph model and the editor state load with the workspace, the drawing
// library only when the canvas actually mounts. One lazy payload per download attempt: a failed download rejects the
// payload forever, so the failure boundary's retry mounts a fresh one rather than rethrowing the same rejection.
function createLazyMarginCanvas() {
   return dynamic(() => import("./MarginCanvas").then((module) => module.MarginCanvas), {
      ssr: false,
      loading: () => (
         <p role="status" className="py-12 text-center text-body text-muted-foreground">
            Loading the drawing…
         </p>
      ),
   });
}
const LazyMarginCanvas = createLazyMarginCanvas();

/** What the canvas area shows when the drawing cannot be used, data or download alike: the written work beside it is untouched. */
function CanvasFailure({ retry }: { retry: () => void }) {
   return (
      <div className="grid h-full place-items-center p-6">
         <div role="alert" className="grid justify-items-center gap-3 rounded-lg bg-surface px-6 py-10 text-center">
            <p className="m-0 text-body text-muted-foreground">We could not load your diagram. Your written work is not affected.</p>
            <Button type="button" className="min-h-11" onClick={retry}>
               Try again
            </Button>
         </div>
      </div>
   );
}

/**
 * Catches a failed canvas download before it reaches the route error boundary: replacing the whole workspace would unmount
 * the margin with it, cancelling the autosave of a note the learner is still writing. Here only the canvas area degrades —
 * to the same failure state a failed diagram read shows — and the notes, the Outline and their saves carry on beside it.
 */
export class CanvasDownloadBoundary extends Component<{ onRetry: () => void; children: ReactNode }, { failed: boolean }> {
   state = { failed: false };
   static getDerivedStateFromError() {
      return { failed: true };
   }
   render() {
      if (this.state.failed) {
         return (
            <CanvasFailure
               retry={() => {
                  this.setState({ failed: false });
                  this.props.onRetry();
               }}
            />
         );
      }
      return this.props.children;
   }
}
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
   /** Incremented by the skip link: the margin unfolds so the written field exists to focus. */
   unfoldNonce: number;
   /** Incremented by the changed constraint's Answer: like the skip link, but the follow-ups field opens unconditionally. */
   answerNonce?: number;
   previous: Position | null;
   next: Position | null;
   onGo: (position: Position) => void;
}

function Frame({ editor, diagram, readOnly, canvasOverlay, attemptId, position, stageEngine, mlSubsections, guide, challenge, ownQuestionsSaved, marginFolded, onFoldMargin, naming, onNamingAdd, unfoldNonce, answerNonce, previous, next, onGo }: Omit<Props, "diagram" | "unfoldNonce"> & { unfoldNonce: number; marginFolded: boolean; onFoldMargin: (folded: boolean) => void; naming: { nonce: number; id: string | null }; onNamingAdd: (id: string) => void; editor: import("@/components/practice-graph/useGraphEditor").GraphEditor | null; diagram: MarginDiagram }) {
   const confirmLargeDelete = useCallback(
      (count: number) => window.confirm(`Deleting this component also deletes ${count - 1} connections. That is more than the ${LIMITS.max_tombstoned_elements} elements the server can keep for restoring, so once it is saved it cannot be undone. Delete it?`),
      [],
   );
   const openOutlineRef = useRef<(() => void) | null>(null);
   // One lazy payload per download attempt: a failed download poisons its lazy payload — the rejection is cached forever —
   // so the boundary's retry mounts a fresh type, created in the event handler rather than here. The first mount reuses the
   // module's own, so the ordinary path creates nothing. The initializer form is not optional: the state value is itself a
   // function component, and the direct form would have React call it as the initializer instead of storing it.
   const [LazyCanvas, setLazyCanvas] = useState<ComponentType<DiagramEditorViewProps & { refusal: Refusal | null }>>(() => LazyMarginCanvas);
   return (
      <div className={cn("flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background", marginFolded ? "md:flex-row" : "lg:flex-row")} data-margin-board="">
         <div className="min-w-0 flex-1">
            {diagram.kind === "ready" && editor ? (
               <CanvasDownloadBoundary onRetry={() => setLazyCanvas(() => createLazyMarginCanvas())}>
                  <LazyCanvas editor={editor} refusal={diagram.refusal} variant="design" canvasOverlay={canvasOverlay} hideSide onNamingAdd={onNamingAdd} onOutlineRequest={() => openOutlineRef.current?.()} />
               </CanvasDownloadBoundary>
            ) : diagram.kind === "failed" ? (
               <CanvasFailure retry={diagram.retry} />
            ) : (
               <div className="grid h-full place-items-center p-6">
                  <p role="status" className="py-12 text-center text-body text-muted-foreground">
                     Loading your diagram…
                  </p>
               </div>
            )}
         </div>
         <MarginPanel editor={editor} readOnly={readOnly} confirmLargeDelete={confirmLargeDelete} attemptId={attemptId} position={position} stageEngine={stageEngine} mlSubsections={mlSubsections} guide={guide} challenge={challenge} ownQuestionsSaved={ownQuestionsSaved} folded={marginFolded} onFold={onFoldMargin} namingNonce={naming.nonce} namingId={naming.id} unfoldNonce={unfoldNonce} answerNonce={answerNonce} openOutlineRef={openOutlineRef} previous={previous} next={next} onGo={onGo} />
      </div>
   );
}

/**
 * The approved screen-6 arrangement ("The margin"): the drawing takes the page and every writing surface sits in the margin
 * beside it — under it at full width on a phone. The editor state is hoisted here, so the canvas, the margin's notes and the
 * Outline share one draft, one selection and one undo history, and React Flow stays inside the attempt route's own chunk.
 */
export function MarginBoard({ diagram, readOnly, canvasOverlay, unfoldNonce, answerNonce, ...margin }: Props) {
   // The tree is stable across the diagram read: the hook runs behind an inert engine until the real one exists, so the margin
   // never remounts — text typed while the diagram loads keeps its focus, the open entry and the Notes/Outline view.
   const editor = useGraphEditorMaybe(diagram.kind === "ready" ? diagram.engine : null, readOnly);
   // The fold lives here: the strip exists only in the contract's folding range (768 to 1279 px, §5.1) — wider starts open
   // beside the drawing, and a phone starts open under it, folding to a full-width "Your notes" block rather than a column.
   const [marginFolded, setMarginFolded] = useState(() => typeof window !== "undefined" && window.innerWidth >= 768 && window.innerWidth < 1280);
   // Two render-time adjustments of that own state: the skip link's nonce unfolds so the written field exists to focus, and a
   // freshly added part unfolds so its note exists for the naming focus (the notes half of the pair lives in the margin).
   const [seenNonce, setSeenNonce] = useState(unfoldNonce);
   if (seenNonce !== unfoldNonce) {
      setSeenNonce(unfoldNonce);
      if (marginFolded) setMarginFolded(false);
   }
   // Answering the changed task unfolds exactly as the skip link does: the answer box must exist to take focus.
   const [seenAnswer, setSeenAnswer] = useState(answerNonce ?? 0);
   if (seenAnswer !== (answerNonce ?? 0)) {
      setSeenAnswer(answerNonce ?? 0);
      if (marginFolded) setMarginFolded(false);
   }
   // A toolbar or keyboard add asks for naming in the margin — an explicit signal from the editor, never inference from
   // selection: an add through the Outline's own form keeps the learner where they are (contract §5.4). The board's half of
   // the answer is unfolding; the margin's half (the notes view and the open entry) is its own state.
   const [naming, setNaming] = useState<{ nonce: number; id: string | null }>({ nonce: 0, id: null });
   const [seenNaming, setSeenNaming] = useState(naming.nonce);
   if (seenNaming !== naming.nonce) {
      setSeenNaming(naming.nonce);
      if (marginFolded) setMarginFolded(false);
   }
   return (
      <Frame editor={editor} diagram={diagram} readOnly={readOnly} canvasOverlay={canvasOverlay} unfoldNonce={unfoldNonce} answerNonce={answerNonce} naming={naming} onNamingAdd={(id) => setNaming((n) => ({ nonce: n.nonce + 1, id }))} marginFolded={marginFolded} onFoldMargin={setMarginFolded} {...margin} />
   );
}
