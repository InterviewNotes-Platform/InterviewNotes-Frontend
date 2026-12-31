"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronsLeft, ChevronsRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { EDGE_KIND_LABEL, nodeName, NODE_TYPE } from "@/lib/practice-graph/vocabulary";
import { addEdge, deleteEdge, type DNode } from "@/lib/practice-graph/model";
import { NodeFields, EdgeFields, BoundaryFields } from "@/components/practice-graph/ElementFields";
import { Outline } from "@/components/practice-graph/Outline";
import { Silhouette } from "@/components/practice-graph/silhouette";
import type { GraphEditor } from "@/components/practice-graph/useGraphEditor";

interface Props {
   editor: GraphEditor;
   readOnly: boolean;
   confirmLargeDelete: (count: number) => boolean;
   folded: boolean;
   onFold: (folded: boolean) => void;
   namingNonce?: number;
   namingId?: string | null;
   openOutlineRef?: { current: (() => void) | null };
}

/** The part note's arrows: the phone and keyboard way to connect. Removal always acts on an outgoing edge of the part
    whose note is open, never on a part picked or dragged afterwards. */
function NoteArrows({ editor, node, locked }: { editor: GraphEditor; node: DNode; locked: boolean }) {
   const [picking, setPicking] = useState(false);
   const outgoing = editor.draft.graph.edges.filter((edge) => edge.from === node.id);
   // This picker creates request arrows. Other kinds between the same parts are distinct canonical edges and must not hide the target.
   const targets = new Set(outgoing.filter((edge) => edge.kind === "request").map((edge) => edge.to));
   const candidates = editor.draft.graph.nodes.filter((other) => other.id !== node.id && !targets.has(other.id));
   const remove = (id: string, name: string, detail: string) => editor.apply((d) => deleteEdge(d, id), { announce: `Removed the ${detail} to ${name}. Undo brings it back.` });
   const add = (target: DNode) => {
      setPicking(false);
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

/** Memory drawing's margin: one note entry per part, plus the contract's Outline. Unlike Practice there are no stage
    fields, hints or stage navigation here. */
export function MemoryMargin({ editor, readOnly, confirmLargeDelete, folded, onFold, namingNonce, namingId, openOutlineRef }: Props) {
   const [view, setView] = useState<"notes" | "outline">("notes");
   const [openEntry, setOpenEntry] = useState<string | null>(null);
   const searchRef = useRef<HTMLInputElement>(null);
   const locked = readOnly || editor.locked;
   const selection = editor.selection;
   const nodes = editor.draft.graph.nodes;
   const edges = editor.draft.graph.edges;
   const unexplained = nodes.filter((n) => !n.explanation.trim()).length + edges.filter((e) => !e.explanation.trim()).length;

   const [prevSelection, setPrevSelection] = useState(selection);
   if (selection !== prevSelection) {
      setPrevSelection(selection);
      if (selection) setOpenEntry(`${selection.kind}:${selection.id}`);
   }
   const [seenNaming, setSeenNaming] = useState(namingNonce ?? 0);
   if ((namingNonce ?? 0) !== seenNaming) {
      setSeenNaming(namingNonce ?? 0);
      if (view !== "notes") setView("notes");
      if (namingId) setOpenEntry(`node:${namingId}`);
   }

   const escapeToCanvas = (kind: "node" | "edge" | "boundary", id: string) => () => {
      const target = kind === "node" ? document.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`) : document.querySelector<HTMLElement>(".pg-canvas");
      target?.focus();
   };
   const toggle = (key: string, select?: { kind: "node" | "edge" | "boundary"; id: string }) => {
      const opening = openEntry !== key;
      setOpenEntry(opening ? key : null);
      if (opening && select) editor.select(select);
   };
   const openOutline = () => {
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
      return (
         <aside aria-label="Notes in the margin" className="flex w-full flex-row flex-wrap items-center gap-1 border-t border-border px-2 py-2 md:w-12 md:shrink-0 md:flex-col md:flex-nowrap md:border-t-0 md:border-l md:px-0">
            <h2 className="m-0 w-full px-1 text-supporting font-semibold tracking-wide text-muted-foreground uppercase md:sr-only">Your notes</h2>
            <button type="button" aria-label="Open the margin" aria-expanded="false" onClick={() => onFold(false)} className="flex min-h-11 items-center justify-center gap-1 rounded-lg px-2 text-muted-foreground transition-micro hover:bg-surface hover:text-foreground md:min-w-11 md:px-0">
               <ChevronsLeft aria-hidden="true" className="size-4 max-md:rotate-90" />
               <span className="md:sr-only">Show all</span>
            </button>
            {nodes.map((node) => (
               <button
                  key={node.id}
                  type="button"
                  aria-label={`${nodeName(node.label, node.type)}: open its note`}
                  title={nodeName(node.label, node.type)}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-lg transition-micro hover:bg-surface"
                  onClick={() => {
                     onFold(false);
                     setView("notes");
                     editor.select({ kind: "node", id: node.id });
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
      <aside aria-label="Notes in the margin" className="flex min-h-0 w-full flex-col border-l border-border lg:w-[22rem] lg:shrink-0" data-margin-panel="">
         <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-1.5">
            <h2 className="m-0 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">In the margin</h2>
            <div className="flex items-center gap-1">
               <div className="mr-1 flex rounded-lg border border-border text-supporting" role="group" aria-label="Margin view">
                  <button type="button" aria-pressed={view === "notes"} onClick={() => setView("notes")} className={cn("min-h-11 rounded-l-lg px-3 transition-micro", view === "notes" ? "bg-surface font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
                     Notes
                  </button>
                  <button type="button" aria-pressed={view === "outline"} onClick={openOutline} className={cn("min-h-11 rounded-r-lg px-3 transition-micro", view === "outline" ? "bg-surface font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
                     Outline
                  </button>
               </div>
               <button type="button" aria-label="Fold the margin" aria-expanded={!folded} onClick={() => onFold(true)} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground transition-micro hover:bg-surface hover:text-foreground">
                  <ChevronsRight aria-hidden="true" className="size-4" />
               </button>
            </div>
         </div>
         {view === "notes" && !selection && nodes.length + edges.length > 0 ? (
            <p className="m-0 border-b border-border px-3 py-1.5 text-supporting text-muted-foreground">
               {nodes.length} component{nodes.length === 1 ? "" : "s"}, {edges.length} connection{edges.length === 1 ? "" : "s"}, {unexplained} not yet explained.
            </p>
         ) : null}
         {view === "outline" ? (
            <div className="min-h-0 flex-1 overflow-y-auto" data-margin-outline="">
               <Outline editor={editor} searchRef={searchRef} confirmLargeDelete={confirmLargeDelete} />
            </div>
         ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
               <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-0.5 p-1.5">
                  {selectionExtra ? (
                     <li className="rounded-lg bg-surface">
                        <div className="px-2 py-2">
                           <p className="m-0 mb-2 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">{selectionExtra.kind === "edge" ? "Connection" : "Boundary"}</p>
                           {selectionExtra.kind === "edge" ? <EdgeFields key={selectionExtra.id} editor={editor} id={selectionExtra.id} onEscape={escapeToCanvas("edge", selectionExtra.id)} confirmLargeDelete={confirmLargeDelete} /> : <BoundaryFields key={selectionExtra.id} editor={editor} id={selectionExtra.id} onEscape={escapeToCanvas("boundary", selectionExtra.id)} confirmLargeDelete={confirmLargeDelete} />}
                        </div>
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
                           {open ? (
                              <div className="px-2 pb-3" data-margin-note={node.id}>
                                 <NoteArrows editor={editor} node={node} locked={locked} />
                                 <NodeFields key={node.id} editor={editor} id={node.id} onEscape={escapeToCanvas("node", node.id)} confirmLargeDelete={confirmLargeDelete} />
                              </div>
                           ) : null}
                        </li>
                     );
                  })}
                  {nodes.length === 0 ? <li className="px-2 py-3 text-body text-muted-foreground">Nothing drawn yet. Add a part on the canvas or in the Outline.</li> : null}
               </ul>
            </div>
         )}
         <div className="shrink-0 border-t border-border px-3 py-2 text-supporting text-muted-foreground">Undo affects one action at a time. Text you typed after adding a part or arrow stays yours when that structure is undone.</div>
      </aside>
   );
}
