"use client";

import { ReactFlowProvider } from "@xyflow/react";
import { DiagramEditorView } from "@/components/practice-graph/DiagramEditor";
import type { DiagramEditorViewProps } from "@/components/practice-graph/DiagramEditor";
import type { Refusal } from "@/lib/practice-graph/diagramSave";

/**
 * The live canvas half of the margin board, in its own chunk: everything from `@xyflow/react` — the provider the editor's
 * canvas hooks read and the editor view itself — loads only when this mounts, never with the margin's chrome. The editor
 * state stays hoisted in the board, so the canvas, the notes and the Outline still share one draft and one selection.
 */
export function MarginCanvas(props: DiagramEditorViewProps & { refusal: Refusal | null }) {
   return (
      <ReactFlowProvider>
         <DiagramEditorView {...props} />
      </ReactFlowProvider>
   );
}
