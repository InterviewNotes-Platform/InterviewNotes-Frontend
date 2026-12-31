"use client";

import dynamic from "next/dynamic";
import { Component, useCallback, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useGraphEditorMaybe } from "@/components/practice-graph/useGraphEditor";
import type { DiagramEditorViewProps } from "@/components/practice-graph/DiagramEditor";
import { LIMITS } from "@/lib/practice-graph/vocabulary";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { DiagramEngine, Refusal } from "@/lib/practice-graph/diagramSave";
import { MemoryMargin } from "./MemoryMargin";

function createLazyMemoryCanvas() {
   return dynamic(() => import("@/components/practice-workspace/MarginCanvas").then((module) => module.MarginCanvas), {
      ssr: false,
      loading: () => (
         <p role="status" className="py-12 text-center text-body text-muted-foreground">
            Loading the drawing…
         </p>
      ),
   });
}
const LazyMemoryCanvas = createLazyMemoryCanvas();

function CanvasFailure({ retry }: { retry: () => void }) {
   return (
      <div className="grid h-full place-items-center p-6">
         <div role="alert" className="grid justify-items-center gap-3 rounded-lg bg-surface px-6 py-10 text-center">
            <p className="m-0 text-body text-muted-foreground">We could not load your diagram. Your written notes are not affected.</p>
            <Button type="button" className="min-h-11" onClick={retry}>
               Try again
            </Button>
         </div>
      </div>
   );
}

class CanvasDownloadBoundary extends Component<{ onRetry: () => void; children: ReactNode }, { failed: boolean }> {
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

export type MemoryDiagramState = { kind: "ready"; engine: DiagramEngine; refusal: Refusal | null };

export interface MemoryBoardProps {
   diagram: MemoryDiagramState;
   readOnly: boolean;
   canvasOverlay?: ReactNode;
}

function Frame({ editor, diagram, readOnly, canvasOverlay, marginFolded, onFoldMargin, naming, onNamingAdd }: MemoryBoardProps & { marginFolded: boolean; onFoldMargin: (folded: boolean) => void; naming: { nonce: number; id: string | null }; onNamingAdd: (id: string) => void; editor: import("@/components/practice-graph/useGraphEditor").GraphEditor | null }) {
   const confirmLargeDelete = useCallback(
      (count: number) => window.confirm(`Deleting this component also deletes ${count - 1} connections. That is more than the ${LIMITS.max_tombstoned_elements} elements the server can keep for restoring, so once it is saved it cannot be undone. Delete it?`),
      [],
   );
   const openOutlineRef = useRef<(() => void) | null>(null);
   const [LazyCanvas, setLazyCanvas] = useState<ComponentType<DiagramEditorViewProps & { refusal: Refusal | null }>>(() => LazyMemoryCanvas);
   return (
      <div className={cn("flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background", marginFolded ? "md:flex-row" : "lg:flex-row")} data-memory-board="">
         <div className="min-w-0 flex-1">
            {editor ? (
               <CanvasDownloadBoundary onRetry={() => setLazyCanvas(() => createLazyMemoryCanvas())}>
                  <LazyCanvas editor={editor} refusal={diagram.refusal} variant="design" canvasOverlay={canvasOverlay} hideSide onNamingAdd={onNamingAdd} onOutlineRequest={() => openOutlineRef.current?.()} />
               </CanvasDownloadBoundary>
            ) : (
               <div className="grid h-full place-items-center p-6">
                  <p role="status" className="py-12 text-center text-body text-muted-foreground">
                     Loading your diagram…
                  </p>
               </div>
            )}
         </div>
         {editor ? <MemoryMargin editor={editor} readOnly={readOnly} confirmLargeDelete={confirmLargeDelete} folded={marginFolded} onFold={onFoldMargin} namingNonce={naming.nonce} namingId={naming.id} openOutlineRef={openOutlineRef} /> : null}
      </div>
   );
}

/** The owner-approved margin arrangement for memory drawing. The editor uses memory's scoped presentation undo:
    structure steps can be undone without reverting note text typed afterwards. */
export function MemoryEditorInner({ diagram, readOnly, canvasOverlay }: MemoryBoardProps) {
   const editor = useGraphEditorMaybe(diagram.engine, readOnly, true);
   const [marginFolded, setMarginFolded] = useState(() => typeof window !== "undefined" && window.innerWidth >= 768 && window.innerWidth < 1280);
   const [naming, setNaming] = useState<{ nonce: number; id: string | null }>({ nonce: 0, id: null });
   const [seenNaming, setSeenNaming] = useState(naming.nonce);
   if (seenNaming !== naming.nonce) {
      setSeenNaming(naming.nonce);
      if (marginFolded) setMarginFolded(false);
   }
   return <Frame editor={editor} diagram={diagram} readOnly={readOnly} canvasOverlay={canvasOverlay} naming={naming} onNamingAdd={(id) => setNaming((n) => ({ nonce: n.nonce + 1, id }))} marginFolded={marginFolded} onFoldMargin={setMarginFolded} />;
}
