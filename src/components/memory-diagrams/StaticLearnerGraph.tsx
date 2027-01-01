"use client";

import { useId, type CSSProperties } from "react";
import { boundaryFrames, framesOf } from "@/lib/practice-graph/layout";
import type { DiagramDraft } from "@/lib/practice-graph/model";
import { NODE_TYPE, nodeName } from "@/lib/practice-graph/vocabulary";
import { Silhouette } from "@/components/practice-graph/silhouette";
import { cn } from "@/lib/utils";
import { learnerGraphText } from "@/lib/memory-diagrams/compare";

interface Props {
   draft: DiagramDraft;
   ariaLabel: string;
   selectedId?: string | null;
   highlightedIds?: ReadonlySet<string>;
   onSelect?: (id: string) => void;
   className?: string;
}

/** A read-only projection of the learner's terminal graph. Missing positions use the same deterministic automatic
    slots as the practice editor; that display fallback is never written back. */
export function StaticLearnerGraph({ draft, ariaLabel, selectedId = null, highlightedIds, onSelect, className }: Props) {
   const markerId = useId().replace(/:/g, "");
   const frames = framesOf(draft);
   const boundaries = boundaryFrames(draft, frames);
   if (draft.graph.nodes.length === 0) {
      return (
         <div className={cn("grid min-h-48 place-items-center rounded-lg border border-border bg-background p-6 text-center text-body text-muted-foreground", className)} role="img" aria-label={ariaLabel}>
            The drawing has no parts.
         </div>
      );
   }
   const all = [...frames.values(), ...boundaries.values()];
   const bends = draft.graph.edges.flatMap((edge) => draft.layout.edges[edge.id] ?? []);
   const minX = Math.min(...all.map((frame) => frame.x), ...bends.map((point) => point.x)) - 16;
   const minY = Math.min(...all.map((frame) => frame.y), ...bends.map((point) => point.y)) - 16;
   const maxX = Math.max(...all.map((frame) => frame.x + frame.w), ...bends.map((point) => point.x)) + 16;
   const maxY = Math.max(...all.map((frame) => frame.y + frame.h), ...bends.map((point) => point.y)) + 16;
   const width = Math.max(1, maxX - minX);
   const height = Math.max(1, maxY - minY);
   const px = (x: number) => `${(((x - minX) / width) * 100).toFixed(4)}%`;
   const py = (y: number) => `${(((y - minY) / height) * 100).toFixed(4)}%`;
   const pw = (x: number) => `${((x / width) * 100).toFixed(4)}%`;
   const ph = (y: number) => `${((y / height) * 100).toFixed(4)}%`;
   return (
      <div
         className={cn("relative w-full overflow-hidden rounded-lg border border-border bg-background text-foreground", className)}
         style={{ aspectRatio: `${width} / ${height}`, "--pg-shape-fill": "transparent", "--pg-shape-stroke": "currentColor", "--pg-glyph": "currentColor" } as CSSProperties}
         role="group"
         aria-label={ariaLabel}
      >
         <span className="sr-only">{learnerGraphText(draft).join(" ")}</span>
         <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`${minX} ${minY} ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
            {draft.graph.edges.map((edge) => {
               const from = frames.get(edge.from);
               const to = frames.get(edge.to);
               if (!from || !to) return null;
               const x1 = from.x + from.w / 2;
               const y1 = from.y + from.h / 2;
               const x2 = to.x + to.w / 2;
               const y2 = to.y + to.h / 2;
               const bend = draft.layout.edges[edge.id]?.[0];
               const points = [`${x1},${y1}`, ...(bend ? [`${bend.x},${bend.y}`] : []), `${x2},${y2}`].join(" ");
               return (
                  <polyline key={edge.id} points={points} fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth={2.5} vectorEffect="non-scaling-stroke" markerEnd={`url(#${markerId}-arrow)`} />
               );
            })}
            <defs>
               <marker id={`${markerId}-arrow`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M0 0 L10 5 L0 10 z" fill="currentColor" />
               </marker>
            </defs>
         </svg>
         {draft.graph.boundaries.map((boundary) => {
            const frame = boundaries.get(boundary.id);
            if (!frame) return null;
            return (
               <div key={boundary.id} className="pointer-events-none absolute rounded-md border border-dashed border-muted-foreground/60" style={{ left: px(frame.x), top: py(frame.y), width: pw(frame.w), height: ph(frame.h) }}>
                  <span className="absolute left-1 top-1 max-w-[90%] truncate text-xs text-muted-foreground">{boundary.label.trim() || "A boundary"}</span>
               </div>
            );
         })}
         {draft.graph.nodes.map((node) => {
            const frame = frames.get(node.id)!;
            const size = NODE_TYPE[node.type];
            const body = (
               <>
                  <svg className="absolute inset-0 h-full w-full" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-hidden="true">
                     <Silhouette type={node.type} w={size.w} h={size.h} />
                  </svg>
                  <span className="relative z-10 block max-w-full truncate px-2 text-center text-xs font-medium leading-tight md:text-sm">{nodeName(node.label, node.type)}</span>
               </>
            );
            const style = { left: px(frame.x), top: py(frame.y), width: pw(frame.w), height: ph(frame.h) };
            const classes = cn(
               "absolute flex items-center justify-center rounded-sm text-foreground",
               selectedId === node.id && "ring-2 ring-foreground/70",
               highlightedIds?.has(node.id) && "ring-2 ring-foreground/40",
            );
            return onSelect ? (
               <button key={node.id} type="button" aria-pressed={selectedId === node.id} onClick={() => onSelect(node.id)} className={cn(classes, "transition-micro hover:bg-foreground/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")} style={style}>
                  {body}
               </button>
            ) : (
               <div key={node.id} className={classes} style={style}>
                  {body}
               </div>
            );
         })}
      </div>
   );
}
