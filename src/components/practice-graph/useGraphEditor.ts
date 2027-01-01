"use client";

import { useCallback, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import type { DiagramEngine } from "@/lib/practice-graph/diagramSave";
import { AutosaveEngine } from "@/lib/practice-workspace/autosave";
import { draftOfDiagram } from "@/lib/practice-graph/model";
import type { DiagramPatch } from "@/lib/practice-graph/diagramSave";
import type { DiagramOut } from "@/lib/practice-workspace/types";
import { GraphHistory } from "@/lib/practice-graph/history";
import type { DiagramDraft, Op } from "@/lib/practice-graph/model";
import { boundaryName, EDGE_KIND_LABEL, nodeName } from "@/lib/practice-graph/vocabulary";

export type Selection = { kind: "node" | "edge" | "boundary"; id: string } | null;

export interface ApplyOptions<T> {
   /** Continues one undo step while it stays the same (one typing run in one field, one nudge run of one component). */
   key?: string;
   announce?: string | ((result: { draft: DiagramDraft } & T) => string);
   select?: (result: { draft: DiagramDraft } & T) => Selection;
}


/** Copies learner-entered text for elements that exist in both drafts. Memory drawing uses this only as a
    presentation undo rule, so undoing a structure step cannot silently revert later note text. */
function overlayText(target: DiagramDraft, current: DiagramDraft): DiagramDraft {
   const copyNodeText = (nodes: DiagramDraft["graph"]["nodes"]) =>
      nodes.map((node) => {
         const later = current.graph.nodes.find((candidate) => candidate.id === node.id);
         return later ? { ...node, label: later.label, explanation: later.explanation } : node;
      });
   const copyEdgeText = (edges: DiagramDraft["graph"]["edges"]) =>
      edges.map((edge) => {
         const later = current.graph.edges.find((candidate) => candidate.id === edge.id);
         return later ? { ...edge, tag: later.tag, explanation: later.explanation } : edge;
      });
   return {
      ...target,
      graph: {
         ...target.graph,
         nodes: copyNodeText(target.graph.nodes),
         edges: copyEdgeText(target.graph.edges),
         boundaries: target.graph.boundaries.map((boundary) => {
            const later = current.graph.boundaries.find((candidate) => candidate.id === boundary.id);
            return later ? { ...boundary, label: later.label } : boundary;
         }),
      },
   };
}

// A never-saved engine behind the null-tolerant hook: it exists only so the hook order is stable while the diagram read is in the
// air or failed. Nothing renders the editor then, so its resource never answers and its draft is never shown.
const INERT_ENGINE: DiagramEngine = new AutosaveEngine<DiagramDraft, DiagramOut, DiagramPatch>({
   resource: {
      draftOf: draftOfDiagram,
      diff: () => null,
      keepMine: (mine) => mine,
      send: () => new Promise(() => {}),
      load: () => new Promise(() => {}),
      combine: (mine) => ({ draft: mine }),
   },
   initial: { version: 0, graph: { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] }, layout: null, graph_hash: "", topology_hash: "", structure_findings: [], tombstones: [] },
});

/**
 * The editor's single source of truth: the draft is the autosave engine's, so the canvas, the Inspector and the Outline can never hold
 * diverging copies. Selection is shared UI state (never saved). History is per engine, so a new session or attempt starts with none.
 */
function useGraphEditorCore(engine: DiagramEngine, readOnly: boolean, scopedUndo = false) {
   const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
   // eslint-disable-next-line react-hooks/exhaustive-deps -- one history per engine: a new engine (session, attempt) starts empty
   const history = useMemo(() => new GraphHistory(), [engine]);
   const [, rerender] = useReducer((n: number) => n + 1, 0);
   const [rawSelection, setSelection] = useState<Selection>(null);
   const [announcement, setAnnouncement] = useState("");
   const [shortcuts, setShortcuts] = useState(true);
   const [markers, setMarkers] = useState(true);
   const draft = snapshot.draft;
   const locked = readOnly || snapshot.phase === "terminal";

   const exists = (selection: Selection) =>
      selection !== null &&
      (selection.kind === "node" ? draft.graph.nodes : selection.kind === "edge" ? draft.graph.edges : draft.graph.boundaries).some((e) => e.id === selection.id);
   const selection = exists(rawSelection) ? rawSelection : null;

   const announce = useCallback((message: string) => setAnnouncement((previous) => (previous === message ? `${message} ` : message)), []);

   const apply = useCallback(
      <T extends object>(operation: (draft: DiagramDraft) => Op<T>, options: ApplyOptions<T> = {}): Op<T> => {
         if (locked) {
            announce("This attempt has ended, so the diagram can no longer change.");
            return { ok: false, reason: "locked" };
         }
         // The engine's draft is the one truth; it updates synchronously, so consecutive actions build on each other.
         const before = engine.getSnapshot().draft;
         const result = operation(before);
         if (!result.ok) {
            announce(result.reason);
            return result;
         }
         if (result.draft !== before) {
            // Memory drawing scopes undo to diagram structure. Note text is learner writing, not a hidden
            // attachment to the last shape or arrow step, so it is not consumed by that undo history.
            if (scopedUndo && options.key?.startsWith("text:")) history.seal();
            else history.record(before, options.key);
            engine.edit(() => result.draft);
         }
         if (options.select) setSelection(options.select(result));
         if (options.announce) announce(typeof options.announce === "string" ? options.announce : options.announce(result));
         rerender();
         return result;
      },
      [announce, engine, history, locked, scopedUndo],
   );

   const step = useCallback(
      (direction: "undo" | "redo") => {
         if (locked) return;
         const current = engine.getSnapshot().draft;
         const entry = direction === "undo" ? history.undoDetailed(current) : history.redoDetailed(current);
         if (!entry) return announce(direction === "undo" ? "Nothing to undo." : "Nothing to redo.");
         const target = scopedUndo && !entry.textOperation ? overlayText(entry.draft, current) : entry.draft;
         engine.edit(() => target);
         announce(direction === "undo" ? "Undone." : "Redone.");
         rerender();
      },
      [announce, engine, history, locked, scopedUndo],
   );

   /** The other version replaced this one (Take theirs, Review): earlier steps no longer describe it, so they are dropped. */
   const forgetHistory = useCallback(() => {
      history.clear();
      rerender();
   }, [history]);

   const describe = useCallback(
      (kind: "node" | "edge" | "boundary", id: string): string => {
         const current = engine.getSnapshot().draft;
         const nodeCalled = (nodeId: string) => {
            const node = current.graph.nodes.find((n) => n.id === nodeId);
            return node ? nodeName(node.label, node.type) : "a component";
         };
         if (kind === "node") return nodeCalled(id);
         if (kind === "boundary") {
            const boundary = current.graph.boundaries.find((b) => b.id === id);
            return boundary ? boundaryName(boundary.label, boundary.type) : "a boundary";
         }
         const edge = current.graph.edges.find((e) => e.id === id);
         return edge ? `${EDGE_KIND_LABEL[edge.kind]} from ${nodeCalled(edge.from)} to ${nodeCalled(edge.to)}` : "a connection";
      },
      [engine],
   );

   return {
      engine,
      snapshot,
      draft,
      locked,
      selection,
      select: setSelection,
      apply,
      undo: () => step("undo"),
      redo: () => step("redo"),
      canUndo: !locked && history.canUndo,
      canRedo: !locked && history.canRedo,
      sealHistory: () => history.seal(),
      forgetHistory,
      announcement,
      announce,
      describe,
      shortcuts,
      setShortcuts,
      markers,
      setMarkers,
   };
}

export function useGraphEditor(engine: DiagramEngine, readOnly: boolean, scopedUndo = false) {
   return useGraphEditorCore(engine, readOnly, scopedUndo);
}

/**
 * The same editor where the diagram may still be loading or unreadable: the hook order never depends on the read, so the tree
 * holding the margin survives the read finishing — text typed into the margin while the diagram loads keeps its focus and state.
 * Null means there is no diagram editor yet (or at all); callers already null-gate every use.
 */
export function useGraphEditorMaybe(engine: DiagramEngine | null, readOnly: boolean, scopedUndo = false): GraphEditor | null {
   const editor = useGraphEditorCore(engine ?? INERT_ENGINE, readOnly, scopedUndo);
   return engine ? editor : null;
}

export type GraphEditor = ReturnType<typeof useGraphEditor>;
