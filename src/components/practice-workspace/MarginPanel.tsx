"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MAX_FIELD_CHARS, STAGE_COPY, STATUS_LABEL, stageFields, withSavedFields, type MlSubsection } from "@/lib/practice-workspace/stages";
import { diffStage, type StageEngine, type StageDraft } from "@/lib/practice-workspace/stageSave";
import type { Position, StageStatus } from "@/lib/practice-workspace/types";
import { EDGE_KIND_LABEL, nodeName, NODE_TYPE } from "@/lib/practice-graph/vocabulary";
import { addEdge, deleteEdge, type DNode } from "@/lib/practice-graph/model";
import { NodeFields, EdgeFields, BoundaryFields } from "@/components/practice-graph/ElementFields";
import { Outline } from "@/components/practice-graph/Outline";
import { Silhouette } from "@/components/practice-graph/silhouette";
import type { GraphEditor } from "@/components/practice-graph/useGraphEditor";
import { SaveTrouble } from "./SaveTrouble";
import { StageGuide } from "./StageGuide";
import type { useStageGuide } from "./useStageGuide";

interface Props {
   editor: GraphEditor | null;
   attemptId: string;
   position: Position;
   stageEngine: StageEngine;
   readOnly: boolean;
   mlSubsections?: readonly MlSubsection[];
   guide: ReturnType<typeof useStageGuide>;
   challenge: Parameters<typeof StageGuide>[0]["challenge"];
   ownQuestionsSaved: boolean;
   confirmLargeDelete: (count: number) => boolean;
   /** Starts open on wide screens; the fold state is the workspace's so the strip survives stage switches. */
   folded: boolean;
   onFold: (folded: boolean) => void;
   /** The board watches the view: in full screen the slip answers a pick the Outline surface leaves unseen. */
   onViewChange?: (view: "notes" | "outline") => void;
   /** A toolbar or keyboard add asking for naming in the margin: the nonce changes per add, the id is the new part. */
   namingNonce?: number;
   namingId?: string | null;
   /** Registered with the margin's open-the-Outline action, so the canvas "/" shortcut can reach it. */
   openOutlineRef?: { current: (() => void) | null };
   /** The skip link's unfold signal — shared with the board, which owns the fold itself. */
   unfoldNonce?: number;
   /** The changed task's Answer: the follow-ups answer box itself opens, even over an open part note. */
   answerNonce?: number;
   previous: Position | null;
   next: Position | null;
   onGo: (position: Position) => void;
   /** In full screen the margin is the strip: a part's icon opens its note in the slip beside the drawing, never the page's margin. */
   fullscreen?: boolean;
   onOpenSlip?: (nodeId: string) => void;
}

const nextStatus = (draft: StageDraft, value: string): StageStatus => (draft.status === "not_started" && value.trim() !== "" ? "in_progress" : draft.status);

function useStageSnapshot(engine: StageEngine) {
   return useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
}

/** One written field of the active stage, as a margin entry: the label, a first line of the text, and the field itself when open. */
function StageFieldEntry({
   entryKey,
   label,
   hint,
   value,
   locked,
   open,
   onToggle,
   onChange,
}: {
   entryKey: string;
   label: string;
   hint?: string;
   value: string;
   locked: boolean;
   open: boolean;
   onToggle: () => void;
   onChange: (value: string) => void;
}) {
   const firstLine = value.trim().split("\n")[0] ?? "";
   const atLimit = value.length >= MAX_FIELD_CHARS;
   return (
      <li>
         <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-micro hover:bg-surface">
            <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
            <span className="min-w-0">
               <b className="block truncate text-body font-medium text-foreground">{label}</b>
               <em className="block truncate text-supporting not-italic text-muted-foreground">{firstLine || "Nothing written yet"}</em>
            </span>
         </button>
         {open ? (
            <div className="px-2 pb-3">
               <Field
                  label={label}
                  description={
                     <>
                        {hint ? <span>{hint} </span> : null}
                        <span className={cn(atLimit && "font-semibold text-destructive")}>
                           {value.length.toLocaleString("en-US")} of {MAX_FIELD_CHARS.toLocaleString("en-US")} characters{atLimit ? ". Limit reached." : ""}
                        </span>
                     </>
                  }
               >
                  <Textarea value={value} maxLength={MAX_FIELD_CHARS} readOnly={locked} onChange={(event) => onChange(event.target.value)} className="min-h-28 text-base leading-relaxed md:text-sm" data-margin-field={entryKey} />
               </Field>
            </div>
         ) : null}
      </li>
   );
}

/**
/**
 * The part note's arrows (contract §5.2): the phone and keyboard way to connect. Removal always acts on the part
 * whose note is open — the edges listed here are the entry's own outgoing edges by construction, never captured
 * from a part that was picked or dragged afterwards. On a phone the list sits above the note text.
 */
export function NoteArrows({ editor, node, locked }: { editor: GraphEditor; node: DNode; locked: boolean }) {
   const [picking, setPicking] = useState(false);
   const outgoing = editor.draft.graph.edges.filter((edge) => edge.from === node.id);
   const targets = new Set(outgoing.map((edge) => edge.to));
   const candidates = editor.draft.graph.nodes.filter((other) => other.id !== node.id && !targets.has(other.id));
   const remove = (id: string, name: string, detail: string) =>
      editor.apply((d) => deleteEdge(d, id), { announce: `Removed the ${detail} to ${name}. Undo brings it back.` });
   const add = (target: DNode) => {
      setPicking(false);
      // No selection: picking the arrow would close the note through the selection sync, and this is the phone and keyboard
      // way to connect several parts in a row — the note stays open.
      editor.apply((d) => addEdge(d, node.id, target.id), {
         announce: (r) => (r.existing ? `${nodeName(node.label, node.type)} already connects to ${nodeName(target.label, target.type)}.` : `Connected ${nodeName(node.label, node.type)} to ${nodeName(target.label, target.type)}. Request, not yet explained.`),
      });
   };
   return (
      <div className="mb-2" data-note-arrows="">
         <b className="text-supporting font-semibold tracking-wide text-muted-foreground uppercase">{outgoing.length ? "Arrows go to" : "No arrows from here yet"}</b>
         {outgoing.length ? (
            <ul className="m-0 mt-1 grid list-none gap-1 p-0">
               {outgoing.map((edge) => {
                  const target = editor.draft.graph.nodes.find((other) => other.id === edge.to);
                  if (!target) return null;
                  const name = nodeName(target.label, target.type);
                  // Two arrows can reach the same part with a different kind or tag: each row names its own arrow — by kind, then
                  // tag — so neither the row nor its removal control is ever indistinguishable from the other's.
                  const detail = `${EDGE_KIND_LABEL[edge.kind].toLowerCase()} arrow${edge.tag ? ` · ${edge.tag}` : ""}`;
                  return (
                     <li key={edge.id} className="flex items-center gap-1.5">
                        <svg className="size-4 shrink-0 text-muted-foreground" viewBox={`-2 -2 ${NODE_TYPE[target.type].w + 4} ${NODE_TYPE[target.type].h + 4}`} aria-hidden="true" focusable="false">
                           <Silhouette type={target.type} w={NODE_TYPE[target.type].w} h={NODE_TYPE[target.type].h} />
                        </svg>
                        <button type="button" aria-label={`${name}, ${detail}: open its note`} title={`${name} — ${detail}`} onClick={() => editor.select({ kind: "node", id: target.id })} className="min-w-0 flex-1 truncate rounded px-1 py-2 text-left text-body text-foreground transition-micro hover:bg-surface">
                           {name} <span className="text-supporting text-muted-foreground">({detail})</span>
                        </button>
                        {!locked ? (
                           <button type="button" aria-label={`Remove the ${detail} to ${name}`} onClick={() => remove(edge.id, name, detail)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground transition-micro hover:bg-surface hover:text-foreground">
                              ×
                           </button>
                        ) : null}
                     </li>
                  );
               })}
            </ul>
         ) : null}
         {!locked && candidates.length > 0 ? (
            <div className="mt-1">
               <button type="button" aria-expanded={picking} onClick={() => setPicking((value) => !value)} className="min-h-11 rounded-lg px-3 text-body font-medium text-primary transition-micro hover:bg-surface">
                  Add an arrow
               </button>
               {picking ? (
                  <div role="group" aria-label="The arrow goes to" className="mt-1 rounded-lg border border-border p-2">
                     <span className="text-supporting text-muted-foreground">Which part does it go to?</span>
                     <div className="mt-1 grid gap-0.5">
                        {candidates.map((target) => (
                           <button key={target.id} type="button" onClick={() => add(target)} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-left text-body text-foreground transition-micro hover:bg-surface">
                              <svg className="size-4 shrink-0 text-muted-foreground" viewBox={`-2 -2 ${NODE_TYPE[target.type].w + 4} ${NODE_TYPE[target.type].h + 4}`} aria-hidden="true" focusable="false">
                                 <Silhouette type={target.type} w={NODE_TYPE[target.type].w} h={NODE_TYPE[target.type].h} />
                              </svg>
                              {nodeName(target.label, target.type)}
                           </button>
                        ))}
                     </div>
                  </div>
               ) : null}
            </div>
         ) : null}
      </div>
   );
}

/**
 * The margin of the approved screen-6 design: every writing surface beside the drawing — one entry per part of the diagram,
 * one per written field of the active stage, and the stage guide. Picking a part on the canvas opens its entry; opening an
 * entry picks the part. The Outline (the contract's keyboard and phone editing surface, §5.4) is the margin's second view.
 * Folding hands the room to the drawing and never loses text.
 */
export function MarginPanel({ editor, attemptId, position, stageEngine, readOnly, mlSubsections, guide, challenge, ownQuestionsSaved, confirmLargeDelete, folded, onFold, namingNonce, namingId, unfoldNonce, answerNonce, previous, next, onGo, openOutlineRef, fullscreen, onOpenSlip, onViewChange }: Props) {
   const [view, setView] = useState<"notes" | "outline">("notes");
   const effectiveView = editor ? view : "notes";

   useEffect(() => {
      onViewChange?.(effectiveView);
   }, [effectiveView, onViewChange]);
   const [openEntry, setOpenEntry] = useState<string | null>(() => `field:${withSavedFields(stageFields(position, mlSubsections), stageEngine.getSnapshot().saved.fields)[0]?.key}`);
   const searchRef = useRef<HTMLInputElement>(null);
   const stage = useStageSnapshot(stageEngine);
   const locked = readOnly || stage.phase === "terminal";
   const selection = editor?.selection ?? null;
   const nodes = editor?.draft.graph.nodes ?? [];
   const edges = editor?.draft.graph.edges ?? [];
   const unexplained = nodes.filter((n) => !n.explanation.trim()).length + edges.filter((e) => !e.explanation.trim()).length;

   const fields = withSavedFields(stageFields(position, mlSubsections), stage.saved.fields);

   // The first written field of the stage starts open, so there is always one writing surface in reach (the skip link's
   // target), and picking on the canvas opens the element's entry. Both are render-time adjustments of the open entry
   // (the documented pattern for state that derives from a changing prop or store value), never effects.
   const [prevPosition, setPrevPosition] = useState(position);
   if (prevPosition !== position) {
      setPrevPosition(position);
      setOpenEntry(`field:${fields[0]?.key}`);
   }
   // An add that asks for naming in the margin (the toolbar or keyboard path — never an Outline add, which names in its
   // own form) switches to the notes and opens the part's entry, so the naming focus has somewhere to land.
   const [seenNaming, setSeenNaming] = useState(namingNonce ?? 0);
   const [prevSelection, setPrevSelection] = useState(selection);
   if (selection !== prevSelection) {
      setPrevSelection(selection);
      if (selection && editor) setOpenEntry(`${selection.kind}:${selection.id}`);
   }

   // Adding a part asks for its name in the margin, so the note must exist: the Outline view yields to the notes when one is
   // added. (A folded margin unfolds the same way — that half lives in MarginBoard, which owns the fold.) The detection is a
   // render-time adjustment of the margin's own state; the editor's naming focus retries across frames until the note exists.
   // The skip link's nonce (the same one that unfolds the board) answers with a writing surface: the notes view, and the
   // stage's first written field open when nothing writable is open — otherwise the link's focus lands nowhere.
   const [seenWriting, setSeenWriting] = useState(unfoldNonce ?? 0);
   if ((unfoldNonce ?? 0) !== seenWriting) {
      setSeenWriting(unfoldNonce ?? 0);
      if (view !== "notes") setView("notes");
      const writingOpen = openEntry !== null && (openEntry.startsWith("field:") || openEntry.startsWith("node:"));
      if (!writingOpen && fields[0]) setOpenEntry(`field:${fields[0].key}`);
   }

   // Answering the changed task is the one path that displaces an open part note: the learner asked for the answer
   // box itself, so the stage's first written field opens unconditionally — where the skip link settles for any writing.
   const [seenAnswer, setSeenAnswer] = useState(answerNonce ?? 0);
   if ((answerNonce ?? 0) !== seenAnswer) {
      setSeenAnswer(answerNonce ?? 0);
      if (view !== "notes") setView("notes");
      if (fields[0]) setOpenEntry(`field:${fields[0].key}`);
   }

   if ((namingNonce ?? 0) !== seenNaming) {
      setSeenNaming(namingNonce ?? 0);
      if (view !== "notes") setView("notes");
      if (namingId) setOpenEntry(`node:${namingId}`);
   }

   const escapeToCanvas = (kind: "node" | "edge" | "boundary", id: string) => () => {
      const target =
         kind === "node"
            ? document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)
            : document.querySelector<HTMLElement>(".pg-canvas");
      target?.focus();
   };

   const toggle = (key: string, select?: { kind: "node" | "edge" | "boundary"; id: string }) => {
      const opening = openEntry !== key;
      setOpenEntry(opening ? key : null);
      if (opening && select) editor?.select(select);
   };

   const openOutline = () => {
      // Unfold first: folded renders only the strip, so without this the view switch and the search focus land nowhere.
      if (folded) onFold(false);
      setView("outline");
      requestAnimationFrame(() => searchRef.current?.focus());
   };

   useEffect(() => {
      if (!openOutlineRef) return;
      openOutlineRef.current = openOutline;
      return () => {
         openOutlineRef.current = null;
      };
   });

   if (folded) {
      // Two presentations of one state: the strip (768 to 1279 px, the contract's folding range, §5.1) is a vertical column beside
      // the drawing; on a phone it is a full-width "Your notes" block under it. Either way a save problem stays visible and one
      // press opens the margin to resolve it.
      // Exactly the states SaveTrouble renders for — never the ordinary idle, saving or saved of a healthy save loop.
      const trouble =
         stage.phase === "offline" ||
         stage.phase === "invalid" ||
         stage.phase === "signin" ||
         stage.phase === "gone" ||
         stage.phase === "conflict" ||
         (stage.phase === "terminal" && (Object.keys(diffStage(stage.draft, stage.saved)?.set_fields ?? {}).length > 0 || !!stage.note));
      return (
         <aside aria-label="Notes in the margin" className={fullscreen ? "flex min-h-0 w-12 shrink-0 flex-col flex-nowrap items-center gap-1 overflow-y-auto border-l border-border px-0 py-2" : "flex w-full flex-row flex-wrap items-center gap-1 border-t border-border px-2 py-2 md:min-h-0 md:w-12 md:shrink-0 md:flex-col md:flex-nowrap md:overflow-y-auto md:border-t-0 md:border-l md:px-0"}>
            {fullscreen ? null : <h2 className="m-0 w-full px-1 text-supporting font-semibold tracking-wide text-muted-foreground uppercase md:sr-only">Your notes</h2>}
            {/* On a phone the looking glass is for reading: unfolding into writing is never offered inside it —
                writing returns the page upright instead (contract 5.1). On a computer the margin may unfold beside the drawing. */}
            <button type="button" aria-label="Open the margin" aria-expanded="false" onClick={() => onFold(false)} className={cn("flex min-h-11 items-center justify-center gap-1 rounded-lg px-2 text-muted-foreground transition-micro hover:bg-surface hover:text-foreground md:min-w-11 md:px-0", fullscreen && "max-md:hidden")}>
               <ChevronsLeft aria-hidden="true" className="size-4 max-md:rotate-90" />
               <span className={fullscreen ? "sr-only" : "md:sr-only"}>Show all</span>
            </button>
            {trouble ? (
               <button type="button" aria-label="There is a save problem. Open the margin to resolve it." onClick={() => onFold(false)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-destructive transition-micro hover:bg-surface">
                  <span aria-hidden="true" className="text-lg leading-none">!</span>
               </button>
            ) : null}
            {nodes.map((node) => (
               <button
                  key={node.id}
                  type="button"
                  aria-label={`${nodeName(node.label, node.type)}: open its note`}
                  title={nodeName(node.label, node.type)}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-lg transition-micro hover:bg-surface"
                  onClick={() => {
                     if (fullscreen) {
                        onOpenSlip?.(node.id);
                        return;
                     }
                     onFold(false);
                     setView("notes");
                     editor?.select({ kind: "node", id: node.id });
                  }}
               >
                  <svg className="size-5 text-muted-foreground" viewBox={`-2 -2 ${NODE_TYPE[node.type].w + 4} ${NODE_TYPE[node.type].h + 4}`} aria-hidden="true" focusable="false">
                     <Silhouette type={node.type} w={NODE_TYPE[node.type].w} h={NODE_TYPE[node.type].h} />
                  </svg>
               </button>
            ))}
         </aside>
      );
   }

   const selectionExtra = selection && selection.kind !== "node" ? selection : null;

   return (
      <aside aria-label="Notes in the margin" id="practice-notes-panel" className={fullscreen ? "flex min-h-0 w-72 shrink-0 flex-col border-l border-border sm:w-80" : "flex min-h-0 w-full flex-col border-l border-border lg:w-[22rem] lg:shrink-0"} data-margin-panel="">
         <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
            <h2 className="m-0 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">In the margin</h2>
            <div className="flex items-center gap-1">
               <div className="mr-1 flex rounded-lg border border-border text-supporting" role="group" aria-label="Margin view" hidden={!editor}>
                  <button type="button" aria-pressed={effectiveView === "notes"} onClick={() => setView("notes")} className={cn("min-h-11 rounded-l-lg px-3 transition-micro", effectiveView === "notes" ? "bg-surface font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
                     Notes
                  </button>
                  <button type="button" aria-pressed={effectiveView === "outline"} onClick={openOutline} className={cn("min-h-11 rounded-r-lg px-3 transition-micro", effectiveView === "outline" ? "bg-surface font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
                     Outline
                  </button>
               </div>
               <button type="button" aria-label="Fold the margin" aria-expanded={!folded} onClick={() => onFold(true)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground transition-micro hover:bg-surface hover:text-foreground">
                  <ChevronsRight aria-hidden="true" className="size-4" />
               </button>
            </div>
         </div>

         {effectiveView === "notes" && editor && !selection && nodes.length + edges.length > 0 ? (
            <p className="m-0 border-b border-border px-3 py-1.5 text-supporting text-muted-foreground">
               {nodes.length} component{nodes.length === 1 ? "" : "s"}, {edges.length} connection{edges.length === 1 ? "" : "s"}, {unexplained} not yet explained.
            </p>
         ) : null}
         {effectiveView === "outline" && editor ? (
            <div className="min-h-0 flex-1 overflow-y-auto" data-margin-outline="">
               <Outline editor={editor} searchRef={searchRef} confirmLargeDelete={confirmLargeDelete} />
            </div>
         ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
               <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-0.5 p-1.5">
                  {selectionExtra ? (
                     <li className="rounded-lg bg-surface">
                        {selectionExtra.kind === "edge" ? (
                           <div className="px-2 py-2">
                              <p className="m-0 mb-2 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">Connection</p>
                              {editor ? <EdgeFields key={selectionExtra.id} editor={editor} id={selectionExtra.id} onEscape={escapeToCanvas("edge", selectionExtra.id)} confirmLargeDelete={confirmLargeDelete} /> : null}
                           </div>
                        ) : (
                           <div className="px-2 py-2">
                              <p className="m-0 mb-2 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">Boundary</p>
                              {editor ? <BoundaryFields key={selectionExtra.id} editor={editor} id={selectionExtra.id} onEscape={escapeToCanvas("boundary", selectionExtra.id)} confirmLargeDelete={confirmLargeDelete} /> : null}
                           </div>
                        )}
                     </li>
                  ) : null}

                  {nodes.map((node) => {
                     const key = `node:${node.id}`;
                     const open = openEntry === key;
                     const note = (node.explanation ?? "").trim().split("\n")[0] ?? "";
                     return (
                        <li key={node.id} className={cn("rounded-lg", selection?.kind === "node" && selection.id === node.id && "bg-surface")}>
                           <button type="button" aria-expanded={open} onClick={() => toggle(key, { kind: "node", id: node.id })} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-micro hover:bg-surface">
                              <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} />
                              <svg className="size-5 shrink-0 text-muted-foreground" viewBox={`-2 -2 ${NODE_TYPE[node.type].w + 4} ${NODE_TYPE[node.type].h + 4}`} aria-hidden="true" focusable="false">
                                 <Silhouette type={node.type} w={NODE_TYPE[node.type].w} h={NODE_TYPE[node.type].h} />
                              </svg>
                              <span className="min-w-0">
                                 <b className="block truncate text-body font-medium text-foreground">{nodeName(node.label, node.type)}</b>
                                 <em className="block truncate text-supporting not-italic text-muted-foreground">{note || "No note yet"}</em>
                              </span>
                           </button>
                           {open && editor ? (
                              <div className="px-2 pb-3" data-margin-note={node.id}>
                                 <NoteArrows editor={editor} node={node} locked={locked} />
                                 <NodeFields key={node.id} editor={editor} id={node.id} onEscape={escapeToCanvas("node", node.id)} confirmLargeDelete={confirmLargeDelete} />
                              </div>
                           ) : null}
                        </li>
                     );
                  })}

                  {fields.map((field) => {
                     const key = `field:${field.key}`;
                     return (
                        <StageFieldEntry
                           key={field.key}
                           entryKey={field.key}
                           label={field.label}
                           hint={field.hint}
                           value={stage.draft.fields[field.key] ?? ""}
                           locked={locked}
                           open={openEntry === key}
                           onToggle={() => toggle(key)}
                           onChange={(value) => stageEngine.edit((current) => ({ status: nextStatus(current, value), fields: { ...current.fields, [field.key]: value } }))}
                        />
                     );
                  })}

                  <li>
                     <button type="button" aria-expanded={openEntry === "guide"} onClick={() => toggle("guide")} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-micro hover:bg-surface">
                        <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", openEntry !== "guide" && "-rotate-90")} />
                        <span className="min-w-0">
                           <b className="block truncate text-body font-medium text-foreground">Hints and guidance</b>
                           <em className="block truncate text-supporting not-italic text-muted-foreground">{STAGE_COPY[position].label}</em>
                        </span>
                     </button>
                     {openEntry === "guide" ? (
                        <div className="px-2 pb-3">
                           <StageGuide position={position} challenge={challenge} guide={guide} readOnly={readOnly} ownQuestionsSaved={ownQuestionsSaved} />
                        </div>
                     ) : null}
                  </li>
               </ul>

            </div>
         )}

         {/* Below the entries and outside either view: a save conflict must be resolvable from every margin state, and the stage's
             status and navigation never depend on which view is showing. */}
         <div className="grid shrink-0 gap-3 border-t border-border px-3 py-3">
            <p className="m-0 px-1 text-supporting">
               <span className="text-muted-foreground">Status: </span>
               <span data-testid="stage-status" className="font-semibold">
                  {STATUS_LABEL[stage.draft.status]}
               </span>
            </p>
            <SaveTrouble engine={stageEngine} snapshot={stage} fields={fields} attemptId={attemptId} />
            <div role="group" aria-label="Stage status" className="flex flex-wrap items-center gap-2">
               {stage.draft.status === "done" || stage.draft.status === "skipped" ? (
                  <Button type="button" variant="outline" className="min-h-11" disabled={locked} onClick={() => stageEngine.edit((current) => ({ ...current, status: "in_progress" }))}>
                     Reopen this stage
                  </Button>
               ) : (
                  <>
                     <Button type="button" variant="outline" className="min-h-11" disabled={locked} onClick={() => stageEngine.edit((current) => ({ ...current, status: "done" }))}>
                        Mark this stage done
                     </Button>
                     <Button type="button" variant="outline" className="min-h-11" disabled={locked} onClick={() => stageEngine.edit((current) => ({ ...current, status: "skipped" }))}>
                        Skip this stage
                     </Button>
                  </>
               )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
               {previous ? (
                  <Button type="button" variant="outline" className="min-h-11 gap-1" onClick={() => onGo(previous)}>
                     <ChevronLeft aria-hidden="true" className="size-4" />
                     {STAGE_COPY[previous].label}
                  </Button>
               ) : (
                  <span />
               )}
               {next ? (
                  <Button type="button" variant="outline" className="min-h-11 gap-1" onClick={() => onGo(next)}>
                     Continue to {STAGE_COPY[next].label}
                     <ChevronRight aria-hidden="true" className="size-4" />
                  </Button>
               ) : null}
            </div>
         </div>
      </aside>
   );
}
