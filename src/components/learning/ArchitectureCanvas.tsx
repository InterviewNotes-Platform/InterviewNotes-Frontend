"use client";

import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Scene, SceneEdge, SceneNode, SceneNodeState } from "./sceneTypes";
import { NODE_STATE_LABEL } from "./sceneTypes";

/**
 * The deterministic lane-layout architecture canvas (approved FE-3R §5; contract v0 §4). Lanes lay out in ascending
 * `order` as columns; nodes stack within their lane in array order, which is the canonical vertical/reading order.
 * At narrow widths lanes collapse to stacked bands in the same reading order — never horizontal scrolling. The
 * renderer owns only this geometry: every node, edge, state and highlight comes from the served data.
 */

export interface CanvasHighlight {
   /** Node ids that stay lit; everything else dims. Null means no highlighting in effect. */
   nodeIds: readonly string[] | null;
}

interface Props {
   scene: Scene;
   highlight?: CanvasHighlight;
   /** Node-state overrides for the current step (R2 playback). Defaults to initial states. */
   nodeStates?: Readonly<Record<string, SceneNodeState>> | null;
   /** Edges participating in the current step; others dim. Null means no emphasis in effect. */
   activeEdgeIds?: readonly string[] | null;
   /** Nodes participating in the current step; null means no emphasis in effect. */
   activeNodeIds?: readonly string[] | null;
   /** Interactive nodes are buttons (R3 inspector). Snapshots and the static card render pass none. */
   onSelectNode?: (nodeId: string) => void;
   /** Decision pins drawn on the canvas (approved FE-3R §5): node id → the 1-based decision numbers governing
       it, derived from `decisions[].component_ids` in array order — never separate pin data (contract v0 §11). */
   decisionPins?: Readonly<Record<string, readonly number[]>> | null;
   /** Parameter badges drawn on the canvas: node id → short authored "Parameter: current stop" lines. */
   parameterBadges?: Readonly<Record<string, readonly string[]>> | null;
   /** Authored per-node state text (concept_flow state_labels, contract v0 §6.1): when present it is the
       visible state word on the node instead of the fixed vocabulary. architecture_flow passes nothing. */
   authoredStateLabels?: Readonly<Record<string, string>> | null;
   selectedNodeId?: string | null;
   className?: string;
   /** Text description contract: a canvas always names what it shows for assistive technology. */
   ariaLabel: string;
   /** Document-id prefix, unique per card so multiple figures on one page never duplicate node/marker ids. */
   idPrefix?: string;
}

interface Point {
   x: number;
   y: number;
}

const stateClass: Record<SceneNodeState, string> = {
   normal: "",
   // border-foreground/40 rather than a hue: the design owner ruled no new colour here, and the earlier
   // track-blue/track-amber class names never existed in the token set, so they generated no CSS at all.
   taking_traffic: "border-foreground/40",
   overloaded: "border-destructive/70",
   unavailable: "border-destructive/70",
   recovering: "border-foreground/40",
};

function nodeTone(kind: SceneNode["kind"]): string {
   switch (kind) {
      case "actor":
         return "border-dashed";
      case "data_store":
         return "bg-secondary/60";
      case "external_service":
         return "border-dotted bg-secondary/40";
      case "boundary":
         return "border-2";
      default:
         return "";
   }
}

/* Trim a centre-to-centre segment to the boundary of a rect centred at `end`, so arrowheads stay visible
   outside the opaque node boxes instead of disappearing underneath them. */
function trimToBoundary(start: Point, end: Point, box: Point, pad = 1): Point {
   const dx = end.x - start.x;
   const dy = end.y - start.y;
   if (dx === 0 && dy === 0) return end;
   const hw = box.x / 2 + pad;
   const hh = box.y / 2 + pad;
   const scaleX = dx !== 0 ? hw / Math.abs(dx) : Infinity;
   const scaleY = dy !== 0 ? hh / Math.abs(dy) : Infinity;
   const scale = Math.min(scaleX, scaleY, 1);
   return { x: end.x - dx * scale, y: end.y - dy * scale };
}

export function ArchitectureCanvas({ scene, highlight, nodeStates, activeEdgeIds, activeNodeIds, onSelectNode, selectedNodeId, decisionPins, parameterBadges, authoredStateLabels, className, ariaLabel, idPrefix = "arch" }: Props) {
   const rootRef = useRef<HTMLDivElement>(null);
   const nodeRefs = useRef(new Map<string, HTMLDivElement>());
   const [edges, setEdges] = useState<{ edge: SceneEdge; from: Point; to: Point; fromBox: Point; toBox: Point }[]>([]);
   const [size, setSize] = useState({ width: 0, height: 0 });

   const lanes = [...scene.lanes].sort((a, b) => a.order - b.order);
   const nodesByLane = new Map<string, SceneNode[]>();
   for (const lane of lanes) nodesByLane.set(lane.lane_id, []);
   for (const node of scene.nodes) nodesByLane.get(node.lane_id)?.push(node);

   useLayoutEffect(() => {
      const root = rootRef.current;
      if (!root) return;
      const measure = () => {
         const box = root.getBoundingClientRect();
         const next = scene.edges.flatMap((edge) => {
            const source = nodeRefs.current.get(edge.source);
            const target = nodeRefs.current.get(edge.target);
            if (!source || !target) return [];
            const sb = source.getBoundingClientRect();
            const tb = target.getBoundingClientRect();
            return [{
               edge,
               from: { x: sb.left + sb.width / 2 - box.left, y: sb.top + sb.height / 2 - box.top },
               to: { x: tb.left + tb.width / 2 - box.left, y: tb.top + tb.height / 2 - box.top },
               fromBox: { x: sb.width, y: sb.height },
               toBox: { x: tb.width, y: tb.height },
            }];
         });
         setEdges(next);
         setSize({ width: box.width, height: box.height });
      };
      measure();
      // The root is not enough: a badge or state-label change can resize a node without resizing the
      // canvas, and unmeasured nodes would leave arrows pointing at stale endpoints.
      const observer = new ResizeObserver(measure);
      observer.observe(root);
      for (const element of nodeRefs.current.values()) observer.observe(element);
      return () => observer.disconnect();
   }, [scene, parameterBadges]);

   const lit = highlight?.nodeIds ? new Set(highlight.nodeIds) : null;
   const dimNode = (id: string): boolean => {
      // A step participant is never dimmed: dimming the step's own active component while a non-participant
      // stays lit would invert the playback's meaning. A highlighted component likewise stays lit through
      // playback: dimming it would contradict the highlight control's own report.
      if (activeNodeIds?.includes(id)) return false;
      if (lit) return !lit.has(id);
      if (activeNodeIds) return true;
      return false;
   };
   const dimEdge = (edge: SceneEdge): boolean => {
      if (activeEdgeIds) return !activeEdgeIds.includes(edge.edge_id);
      if (lit) return !(lit.has(edge.source) && lit.has(edge.target));
      return false;
   };

   return (
      // nested-interactive: role="img" flattens the contained component buttons for screen readers.
      // A selectable canvas is a group with the same scene description; only the read-only canvas is an image.
      <div ref={rootRef} className={`relative ${className ?? ""}`} role={onSelectNode ? "group" : "img"} aria-label={ariaLabel}>
         <svg className="pointer-events-none absolute inset-0" width={size.width} height={size.height} aria-hidden="true">
            <defs>
               <marker id={`${idPrefix}-arrow`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                  <path d="M0 0l8 4-8 4z" className="fill-muted-foreground" />
               </marker>
            </defs>
            {edges.map(({ edge, from, to, fromBox, toBox }) => {
               const dimmed = dimEdge(edge);
               const start = trimToBoundary(to, from, fromBox);
               const end = trimToBoundary(from, to, toBox);
               const dx = end.x - start.x;
               const dy = end.y - start.y;
               // A shallow curve keeps overlapping same-direction flows distinguishable; geometry is incidental,
               // never meaning — edge meaning is in the label/text.
               const bend = Math.abs(dx) > Math.abs(dy) ? `M${start.x} ${start.y} C${start.x + dx / 2} ${start.y + dy * 0.15}, ${end.x - dx / 2} ${end.y - dy * 0.15}, ${end.x} ${end.y}` : `M${start.x} ${start.y} L${end.x} ${end.y}`;
               return (
                  <path
                     key={edge.edge_id}
                     d={bend}
                     fill="none"
                     className={`stroke-muted-foreground transition-opacity duration-200 ${dimmed ? "opacity-15" : activeEdgeIds ? "opacity-90 stroke-foreground" : "opacity-60"}`}
                     strokeWidth={activeEdgeIds?.includes(edge.edge_id) ? 2 : 1.25}
                     strokeDasharray={edge.semantics === "control" || edge.semantics === "dependency" ? "4 3" : undefined}
                     markerEnd={`url(#${idPrefix}-arrow)`}
                     markerStart={edge.direction === "bidirectional" ? `url(#${idPrefix}-arrow)` : undefined}
                  />
               );
            })}
         </svg>
         <div className="relative flex flex-col gap-3 sm:flex-row sm:items-stretch">
            {lanes.map((lane) => (
               <div key={lane.lane_id} className="flex min-w-0 flex-1 flex-col rounded-lg border border-border/70 bg-card/50 px-2 pb-2">
                  <div className="px-1 pt-1.5 text-supporting font-medium uppercase tracking-wide text-muted-foreground">{lane.label}</div>
                  <div className="flex flex-row flex-wrap gap-2 pt-1 sm:flex-col sm:flex-nowrap">
                     {(nodesByLane.get(lane.lane_id) ?? []).map((node) => {
                        const state = nodeStates?.[node.node_id] ?? node.initial_state;
                        const stateLabel = authoredStateLabels?.[node.node_id] ?? NODE_STATE_LABEL[state];
                        const dimmed = dimNode(node.node_id);
                        const interactive = Boolean(onSelectNode);
                        // Nodes outside the current step never dim with opacity: the design review requires a
                        // readable muted-text treatment on the plain border instead, so every label keeps its
                        // full contrast in both themes.
                        const pins = decisionPins?.[node.node_id] ?? [];
                        const badges = parameterBadges?.[node.node_id] ?? [];
                        const content = (
                           <>
                              {pins.length ? (
                                 <span className="absolute -right-1.5 -top-1.5 flex gap-0.5" aria-hidden="true">
                                    {pins.map((pin) => (
                                       <span key={pin} data-decision-pin="" className="flex h-6 w-6 items-center justify-center rounded-full border border-foreground/50 bg-card text-xs font-semibold leading-none text-foreground">
                                          {pin}
                                       </span>
                                    ))}
                                 </span>
                              ) : null}
                              <span className={`block text-supporting font-medium leading-snug ${dimmed ? "text-muted-foreground" : "text-foreground"}`}>{node.label}</span>
                              {pins.length ? <span className="sr-only">{`Decision${pins.length > 1 ? "s" : ""} ${pins.join(", ")} govern${pins.length > 1 ? "" : "s"} this component.`}</span> : null}
                              {stateLabel ? <span className="mt-0.5 block text-supporting text-muted-foreground">{stateLabel}</span> : null}
                              {badges.map((badge) => (
                                 <span key={badge} data-parameter-badge="" className="mt-0.5 inline-block rounded border border-border bg-secondary/50 px-1 py-px text-xs leading-snug text-muted-foreground">
                                    {badge}
                                 </span>
                              ))}
                           </>
                        );
                        const tone = `relative rounded-md border border-border bg-background px-2 py-1.5 text-left ${nodeTone(node.kind)} ${dimmed ? "" : stateClass[state]} ${selectedNodeId === node.node_id ? "ring-2 ring-foreground/60" : ""}`;
                        return (
                           <div key={node.node_id} ref={(el) => { if (el) nodeRefs.current.set(node.node_id, el); }} className="min-w-0 sm:w-full">
                              {interactive ? (
                                 <button type="button" id={`${idPrefix}-node-${node.node_id}`} onClick={() => onSelectNode?.(node.node_id)} aria-pressed={selectedNodeId === node.node_id} className={`${tone} w-full min-h-11 cursor-pointer transition-micro hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
                                    {content}
                                 </button>
                              ) : (
                                 <div id={`${idPrefix}-node-${node.node_id}`} className={tone}>{content}</div>
                              )}
                           </div>
                        );
                     })}
                  </div>
               </div>
            ))}
         </div>
      </div>
   );
}

/** The deterministic reading-order description of the scene, for assistive technology and no-JS fallbacks. */

/** Style hook for the highlighted-result text line (FE-3R §3 item 2/§5). */
export const highlightResultStyle: CSSProperties = {};
