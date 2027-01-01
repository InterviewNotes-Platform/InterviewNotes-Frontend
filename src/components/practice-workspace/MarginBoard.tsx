"use client";

import dynamic from "next/dynamic";
import { Component, useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from "react";
import { Maximize, Minimize, X, PenLine } from "lucide-react";
import { useGraphEditorMaybe, type GraphEditor } from "@/components/practice-graph/useGraphEditor";
import type { DiagramEditorViewProps, ZoomBridge } from "@/components/practice-graph/DiagramEditor";
import { NodeFields } from "@/components/practice-graph/ElementFields";
import { LIMITS, NODE_TYPE, nodeName } from "@/lib/practice-graph/vocabulary";
import { Silhouette } from "@/components/practice-graph/silhouette";
import type { DNode } from "@/lib/practice-graph/model";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DiagramEngine, Refusal } from "@/lib/practice-graph/diagramSave";
import type { MlSubsection } from "@/lib/practice-workspace/stages";
import type { StageEngine } from "@/lib/practice-workspace/stageSave";
import type { Position, ChallengeOut } from "@/lib/practice-workspace/types";
import { MarginPanel, NoteArrows } from "./MarginPanel";
import { useFullscreenBoard } from "./useFullscreenBoard";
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

/**
 * The full-screen bar of the approved design: the Problem's title, the size group — smaller, fit, bigger — and Close.
 * The zoom acts on the live canvas through the bridge the editor fills, so the bar never needs React Flow itself.
 */
function FullscreenBar({ title, zoom, closeRef, onClose }: { title: string; zoom: { current: ZoomBridge | null }; closeRef: { current: HTMLButtonElement | null }; onClose: () => void }) {
   return (
      <div className="flex min-h-12 shrink-0 items-center gap-2 border-b border-border px-3" data-fullscreen-bar="">
         <h2 className="m-0 mr-auto min-w-0 truncate font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-body font-semibold">{title}</h2>
         <span role="group" aria-label="Size" className="flex rounded-lg border border-border">
            <button type="button" aria-label="Smaller" onClick={() => zoom.current?.smaller()} className="flex min-h-11 min-w-11 items-center justify-center rounded-l-lg text-muted-foreground transition-micro hover:bg-surface hover:text-foreground">
               <svg className="size-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" focusable="false">
                  <path d="M3 8h10" />
               </svg>
            </button>
            <button type="button" aria-label="Fit to the screen" onClick={() => zoom.current?.fit()} className="flex min-h-11 items-center border-x border-border px-3 text-body font-medium text-muted-foreground transition-micro hover:bg-surface hover:text-foreground">
               Fit
            </button>
            <button type="button" aria-label="Bigger" onClick={() => zoom.current?.bigger()} className="flex min-h-11 min-w-11 items-center justify-center rounded-r-lg text-muted-foreground transition-micro hover:bg-surface hover:text-foreground">
               <svg className="size-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true" focusable="false">
                  <path d="M3 8h10M8 3v10" />
               </svg>
            </button>
         </span>
         <button ref={closeRef} type="button" onClick={onClose} className="flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-body font-medium text-muted-foreground transition-micro hover:bg-surface hover:text-foreground">
            <Minimize aria-hidden="true" className="size-4" />
            Close
         </button>
      </div>
   );
}

/**
 * The full-screen note (the design's slip): the picked part's note beside the drawing, one press away from the strip,
 * with the drawing making room for it as an inline panel rather than covering anything. On a computer it is the note
 * itself — same fields, same draft as the margin. On a phone full screen is for looking and reading: the note reads
 * and choosing to write returns the page upright, with the part's note open in the margin (contract §5.1).
 */
function SlipNote({ editor, node, locked, phone, onClose, onWrite }: { editor: GraphEditor; node: DNode; locked: boolean; phone: boolean; onClose: () => void; onWrite: () => void }) {
   const confirmLargeDelete = useCallback(
      (count: number) => window.confirm(`Deleting this component also deletes ${count - 1} connections. That is more than the ${LIMITS.max_tombstoned_elements} elements the server can keep for restoring, so once it is saved it cannot be undone. Delete it?`),
      [],
   );
   const name = nodeName(node.label, node.type);
   return (
      <section aria-label={`Note: ${name}`} data-fullscreen-slip="" className="flex w-72 shrink-0 flex-col overflow-y-auto border-l border-border bg-surface sm:w-80">
         <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <svg className="size-5 shrink-0 text-muted-foreground" viewBox={`-2 -2 ${NODE_TYPE[node.type].w + 4} ${NODE_TYPE[node.type].h + 4}`} aria-hidden="true" focusable="false">
               <Silhouette type={node.type} w={NODE_TYPE[node.type].w} h={NODE_TYPE[node.type].h} />
            </svg>
            <h3 className="m-0 min-w-0 flex-1 truncate text-body font-semibold text-foreground">{name}</h3>
            <button type="button" aria-label="Close this note" onClick={onClose} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground transition-micro hover:bg-background hover:text-foreground">
               <X aria-hidden="true" className="size-4" />
            </button>
         </div>
         {phone ? (
            <div className="grid gap-3 px-3 py-3">
               <p className={cn("m-0 text-body leading-relaxed", !node.explanation.trim() && "italic text-muted-foreground")}>{node.explanation.trim() || "No note yet."}</p>
               {!locked ? (
                  <Button type="button" variant="outline" className="min-h-11 gap-2" onClick={onWrite}>
                     <PenLine aria-hidden="true" className="size-4" />
                     Write
                  </Button>
               ) : null}
            </div>
         ) : (
            <div className="px-3 py-3">
               <NoteArrows editor={editor} node={node} locked={locked} />
               <NodeFields key={node.id} editor={editor} id={node.id} onEscape={() => document.querySelector<HTMLElement>(".pg-canvas")?.focus()} confirmLargeDelete={confirmLargeDelete} />
            </div>
         )}
      </section>
   );
}

function Frame({ editor, diagram, readOnly, canvasOverlay, attemptId, position, stageEngine, mlSubsections, guide, challenge, ownQuestionsSaved, marginFolded, onFoldMargin, naming, onNamingAdd, unfoldNonce, answerNonce, previous, next, onGo }: Omit<Props, "diagram" | "unfoldNonce"> & { unfoldNonce: number; marginFolded: boolean; onFoldMargin: (folded: boolean) => void; naming: { nonce: number; id: string | null }; onNamingAdd: (id: string) => void; editor: GraphEditor | null; diagram: MarginDiagram }) {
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

   const { open: fsOpen, phone: fsPhone, show: fsShow, close: fsClose, containerRef: fsContainerRef, openButtonRef: fsOpenButtonRef, closeButtonRef: fsCloseButtonRef } = useFullscreenBoard();
   const zoomRef = useRef<ZoomBridge | null>(null);
   // Entering full screen folds the margin to its strip, whatever the width: the full screen is the drawing's, and the
   // notes stay one press away in the strip and the slip. Leaving does not second-guess the learner's own unfolding.
   // An effect, never a render-time adjustment: the fold is the board's state, and a child updating its parent mid-render
   // is the one setState-in-render React does not forgive. marginFolded is deliberately not a dependency — the fold answers
   // entering, and nothing here second-guesses what the learner does inside the full screen afterwards.
   // The fold at entry is remembered so Close can restore it: entering always folds for the drawing's sake, but that
   // is the full screen's own arrangement, not the learner's fold — leaving puts back what was there unless the learner
   // changed the fold inside or pressed Write (which returns upright precisely so its writing surface stays open).
   // The mirror ref is what lets the entry effect read the pre-fold value without depending on it: depending on it
   // would re-run the effect on the very fold it performs.
   const foldedMirror = useRef(marginFolded);
   const entryFoldRef = useRef<boolean | null>(null);
   const foldIntentRef = useRef(false);
   const wasOpenRef = useRef(false);
   // The mirror syncs in an effect, never during render: effects run in declaration order, and this one answers every
   // fold change, so by the time the entry effect below reads the mirror it holds the fold as entering found it.
   useEffect(() => {
      foldedMirror.current = marginFolded;
   }, [marginFolded]);

   useEffect(() => {
      if (!fsOpen) return;
      entryFoldRef.current = foldedMirror.current;
      foldIntentRef.current = false;
      onFoldMargin(true);
      // Full screen is for looking at the drawing, so it opens fitted wherever it opens: on a phone the sheet rotates
      // and the upright canvas's zoom would leave the drawing tiny, and on a computer the initial fit races the layout
      // often enough that the canvas can open at a fraction of its proper size. The zoom is the learner's afterwards.
      // The canvas mounted with the page, so the bridge is long registered — the one losing race (opening before the
      // canvas chunk even arrives) merely leaves the zoom as it was, with Fit one press away.
      zoomRef.current?.fit();
      // fsPhone is deliberately not a dependency: this answers entering and nothing else. A phone physically rotating
      // inside the full screen must not re-run it — the re-run would record the temporary fold as the entry fold and
      // clear the learner's intent, so Close would leave a margin that started open folded (the integrator's rotation case).
   }, [fsOpen, onFoldMargin]);

   useEffect(() => {
      if (wasOpenRef.current && !fsOpen && entryFoldRef.current !== null) {
         if (!foldIntentRef.current) onFoldMargin(entryFoldRef.current);
         entryFoldRef.current = null;
      }
      wasOpenRef.current = fsOpen;
   }, [fsOpen, onFoldMargin]);

   // On a phone the looking glass is for looking and reading (contract §5.1): a writing path never unfolds the margin
   // inside the rotated sheet — it returns the page upright first, exactly as the slip's Write does, and the unfold then
   // lands on the upright page. Every such return is a fold intent: restoring the entry fold would refold the very
   // surface the learner returned to write in. This one wrapper covers the strip's trouble button, Show all and the
   // Outline's own unfold, because they all travel the fold callback.
   const handleFold = useCallback(
      (folded: boolean) => {
         if (!folded && fsOpen && fsPhone) {
            foldIntentRef.current = true;
            fsClose();
         } else if (fsOpen) {
            foldIntentRef.current = true;
         }
         onFoldMargin(folded);
      },
      [fsOpen, fsPhone, fsClose, onFoldMargin],
   );

   // Adding a part on the phone's looking glass is writing too: the page returns upright before the margin opens the
   // new part's note for naming. On a computer the margin may unfold beside the drawing — the slip then steps aside
   // for it, so there is still only one note editor.
   const handleNamingAdd = useCallback(
      (id: string) => {
         if (fsOpen && fsPhone) {
            fsClose();
         }
         // Wherever the add happens inside the full screen, the margin unfolds for the naming — and Close must not fold
         // it back over the name field the learner is writing in. The unfold is theirs to keep, so it is a fold intent.
         if (fsOpen) foldIntentRef.current = true;
         onNamingAdd(id);
      },
      [fsOpen, fsPhone, fsClose, onNamingAdd],
   );

   // The slip follows the canvas selection exactly the way the margin's entries do: picking a part opens its note,
   // closing the note clears the pick. Only in full screen — outside it the margin itself answers the selection.
   const selection = editor?.selection ?? null;
   // The slip steps aside whenever the margin is unfolded: on the Notes view the margin edits the note, and on the
   // Outline the pick's own row expands with the same fields — either way a slip beside them would be a second editor.
   const slipNode = fsOpen && marginFolded && selection?.kind === "node" ? (editor?.draft.graph.nodes.find((node) => node.id === selection.id) ?? null) : null;

   // Choosing to write on a phone returns the page upright (contract §5.1): leave full screen; the selection stays,
   // so the margin — unfolded here — opens the same part's note for writing.
   const writeUpright = useCallback(
      (id: string) => {
         foldIntentRef.current = true;
         fsClose();
         // The same channel a toolbar add uses: the margin unfolds, yields the Outline to the notes and opens this
         // part's entry — landing on the Outline instead would leave the note the learner asked for nowhere.
         onNamingAdd(id);
      },
      [fsClose, onNamingAdd],
   );

   const openSlip = useCallback(
      (id: string) => {
         editor?.select({ kind: "node", id });
      },
      [editor],
   );

   const fullScreenButton = fsOpen ? undefined : (
      <button
         ref={fsOpenButtonRef}
         type="button"
         className="pg-icon-button"
         aria-label="Full screen"
         title="Full screen (Alt+F)"
         aria-keyshortcuts="Alt+F"
         onClick={fsShow}
      >
         <Maximize aria-hidden="true" className="size-4" />
      </button>
   );

   return (
      <div
         ref={fsContainerRef}
         role={fsOpen ? "dialog" : undefined}
         aria-modal={fsOpen || undefined}
         aria-label={fsOpen ? "Your drawing, full screen" : undefined}
         className={cn(
            "flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background",
            fsOpen && "fixed inset-0 z-50 rounded-none border-0",
            // On a phone full screen turns to landscape: the whole sheet rotates, so the drawing gets the long axis
            // while the phone stays upright in the hand. In landscape it simply fills the screen.
            fsOpen && fsPhone && "pgh-fs-phone",
         )}
         data-margin-board=""
         data-fullscreen={fsOpen || undefined}
      >
         {fsOpen ? <FullscreenBar title={challenge?.title ?? "Practice attempt"} zoom={zoomRef} closeRef={fsCloseButtonRef} onClose={fsClose} /> : null}
         <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", marginFolded || fsOpen ? "md:flex-row" : "lg:flex-row", fsOpen && "flex-row")}>
            <div className="min-w-0 flex-1">
               {diagram.kind === "ready" && editor ? (
                  <CanvasDownloadBoundary onRetry={() => setLazyCanvas(() => createLazyMarginCanvas())}>
                     <LazyCanvas editor={editor} refusal={diagram.refusal} variant="design" canvasOverlay={canvasOverlay} hideSide onNamingAdd={handleNamingAdd} canvasViewOnly={fsOpen && fsPhone} onOutlineRequest={() => openOutlineRef.current?.()} toolbarEnd={fullScreenButton} zoomRef={zoomRef} />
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
            {slipNode && editor ? (
               <SlipNote editor={editor} node={slipNode} locked={readOnly} phone={fsPhone} onClose={() => editor.select(null)} onWrite={() => writeUpright(slipNode.id)} />
            ) : null}
            <MarginPanel
               editor={editor}
               readOnly={readOnly}
               confirmLargeDelete={confirmLargeDelete}
               attemptId={attemptId}
               position={position}
               stageEngine={stageEngine}
               mlSubsections={mlSubsections}
               guide={guide}
               challenge={challenge}
               ownQuestionsSaved={ownQuestionsSaved}
               folded={marginFolded}
               onFold={handleFold}
               namingNonce={naming.nonce}
               namingId={naming.id}
               unfoldNonce={unfoldNonce}
               answerNonce={answerNonce}
               openOutlineRef={openOutlineRef}
               previous={previous}
               next={next}
               onGo={onGo}
               fullscreen={fsOpen}
               onOpenSlip={openSlip}
            />
         </div>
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
