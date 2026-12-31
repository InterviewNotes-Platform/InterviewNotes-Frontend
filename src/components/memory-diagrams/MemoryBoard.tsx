"use client";

import dynamic from "next/dynamic";
import type { MemoryBoardProps } from "./MemoryEditorInner";

export type { MemoryBoardProps, MemoryDiagramState } from "./MemoryEditorInner";

const LazyMemoryEditor = dynamic(() => import("./MemoryEditorInner").then((module) => module.MemoryEditorInner), {
   ssr: false,
   loading: () => (
      <div className="grid min-h-96 place-items-center rounded-lg border border-border bg-background p-6">
         <p role="status" className="m-0 text-body text-muted-foreground">
            Loading your diagram…
         </p>
      </div>
   ),
});

/** The memory editor is one lazy chunk: graph editing, React Flow and the margin never enter the ordinary reader bundle. */
export function MemoryBoard(props: MemoryBoardProps) {
   return <LazyMemoryEditor {...props} />;
}
