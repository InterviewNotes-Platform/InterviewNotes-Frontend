"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useInteraction } from "@/components/learning/interactionContext";
import type { FlowDiagramModel, FlowEdgeModel } from "@/lib/flow/model";
import { chevronPath, cylinderPath, endDirection, orthogonalPath, pillPath, rectPath, splinePath, startDirection } from "@/lib/flow/shapes";

/**
 * The flow diagram (RD-1 §6b). One client island, server-rendered for the first paint: every byte of
 * geometry arrives pre-computed in `model`, so without JavaScript the reader still gets the step-1
 * diagram (or the core view on a revision-sheet arrival) exactly, and hydration only adds interaction.
 * elkjs never enters this bundle — the layout was computed on the server.
 *
 * Scaling needs no measurement: the frame width is a pure viewport expression (`min(1440px, 100vw − 64px)`),
 * so the scale clamp from item 7 is written as one CSS `clamp()` in the SVG's inline style and the first
 * paint is already correct. Below 640 px of frame width a container query swaps the SVG for the ordered
 * lit-parts list — again with no JavaScript.
 */

type View =
   | { kind: "step"; index: number }
   | { kind: "all" }
   | { kind: "part"; nodeId: string }
   | { kind: "decision"; decisionId: string }
   | { kind: "core" };

const BOX_TEXT_SIZE = 13.5;
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

function edgePathD(edge: FlowEdgeModel): string {
   return edge.cornerRadius > 0 ? orthogonalPath(edge.points, edge.cornerRadius) : splinePath(edge.points);
}

interface LitState {
   lit: Set<string>;
   near: Set<string>;
   activeEdges: Set<string>;
}

function litStateFor(view: View, model: FlowDiagramModel): LitState {
   if (view.kind === "all") return { lit: new Set(), near: new Set(), activeEdges: new Set() };
   if (view.kind === "part") {
      const part = model.parts[view.nodeId];
      if (!part) return { lit: new Set(), near: new Set(), activeEdges: new Set() };
      return { lit: new Set([view.nodeId]), near: new Set(part.neighbours), activeEdges: new Set(part.touchingEdges) };
   }
   if (view.kind === "decision") {
      const decision = model.decisions.find((candidate) => candidate.decisionId === view.decisionId);
      return { lit: new Set(decision?.litNodes ?? []), near: new Set(), activeEdges: new Set() };
   }
   if (view.kind === "core") {
      return { lit: new Set(model.core?.litNodes ?? []), near: new Set(), activeEdges: new Set(model.core?.activeEdges ?? []) };
   }
   const step = model.steps[view.index];
   return { lit: new Set(step?.litNodes ?? []), near: new Set(), activeEdges: new Set(step?.activeEdges ?? []) };
}

function headerFor(view: View, model: FlowDiagramModel): { kicker: string; title: string; body: string } {
   if (view.kind === "all") {
      return {
         kicker: "The whole design",
         title: `All ${model.nodeCount} parts`,
         body: "Every part and line of the design at once. Select any part to see what it does, or walk through the design one step at a time.",
      };
   }
   if (view.kind === "part") {
      const part = model.parts[view.nodeId];
      const connections = part?.neighbours.length ?? 0;
      return {
         kicker: "Part",
         title: part?.name ?? "",
         body: `${part?.responsibility ?? ""} It connects to ${connections === 0 ? "no" : connections} other ${connections === 1 ? "part" : "parts"}, outlined in the diagram.`.trim(),
      };
   }
   if (view.kind === "decision") {
      const decision = model.decisions.find((candidate) => candidate.decisionId === view.decisionId);
      return { kicker: "Key decision", title: decision?.title ?? "", body: decision?.summary ?? "" };
   }
   if (view.kind === "core") {
      const k = model.core?.litNodes.length ?? 0;
      return {
         kicker: "From your revision sheet",
         title: `The ${k} core parts`,
         body: `The parts on your revision sheet are lit, with the lines between them. The other ${model.nodeCount - k} parts are faded. Show all parts turns the highlight off, and Next walks through the design one step at a time.`,
      };
   }
   const step = model.steps[view.index];
   return { kicker: `Step ${view.index + 1} of ${model.stepCount}`, title: step?.title ?? "", body: step?.explanation ?? "" };
}

export function FlowDiagram({ model, anchorId, initialView = "step", focusOnArrival = false }: { model: FlowDiagramModel; anchorId?: string; initialView?: "step" | "core"; focusOnArrival?: boolean }) {
   const [view, setView] = useState<View>(() =>
      initialView === "core" && model.core ? { kind: "core" } : model.stepCount > 0 ? { kind: "step", index: 0 } : { kind: "all" },
   );
   const [playing, setPlaying] = useState(false);
   const [fullscreen, setFullscreen] = useState(false);
   const [zoom, setZoom] = useState<number | "fit">(1);
   const svgId = useId();
   const rootRef = useRef<HTMLDivElement>(null);
   const frameScrollRef = useRef<HTMLDivElement>(null);
   const [moreRight, setMoreRight] = useState(false);
   const fullscreenButtonRef = useRef<HTMLButtonElement>(null);
   const closeButtonRef = useRef<HTMLButtonElement>(null);
   const stepCount = model.stepCount;

   const goStep = useCallback(
      (index: number) => {
         setPlaying(false);
         setView({ kind: "step", index: Math.max(0, Math.min(stepCount - 1, index)) });
      },
      [stepCount],
   );

   // Play advances one step every 4.5 s, stops on the last step; any other control stops it.
   useEffect(() => {
      if (!playing) return;
      const timer = setInterval(() => {
         setView((current) => {
            // −1 when the walker is not on a step: the first tick lands on step 1, never skips it.
            const index = current.kind === "step" ? current.index : -1;
            if (index >= stepCount - 1) {
               setPlaying(false);
               return current;
            }
            return { kind: "step", index: index + 1 };
         });
      }, 4500);
      return () => clearInterval(timer);
   }, [playing, stepCount]);

   // Full screen lives in a portal directly under <body>: `position: fixed` inside the diagram block
   // is worthless because the block carries a transform (centring), which makes it the containing
   // block for fixed descendants — the dialog would sit relative to the diagram, not the window.
   // The host element is created once per island instance (client-only; null during server rendering)
   // and attached by an effect — never setState inside an effect.
   const [portalHost] = useState<HTMLElement | null>(() => {
      if (typeof document === "undefined") return null;
      const host = document.createElement("div");
      host.setAttribute("data-flow-fullscreen-portal", "");
      return host;
   });
   useEffect(() => {
      if (!portalHost) return;
      document.body.appendChild(portalHost);
      return () => {
         portalHost.remove();
      };
   }, [portalHost]);

   // While the dialog is open the page behind it is inert: every other top-level element is marked,
   // so keyboard and pointer interaction reach only the dialog.
   useEffect(() => {
      if (!fullscreen || !portalHost) return;
      const others = Array.from(document.body.children).filter((el) => el !== portalHost && el instanceof HTMLElement);
      for (const el of others) el.setAttribute("inert", "");
      return () => {
         for (const el of others) el.removeAttribute("inert");
      };
   }, [fullscreen, portalHost]);

   // The fade follows the frame's own scroll: present while anything sits to the right, gone at the end.
   useEffect(() => {
      const element = frameScrollRef.current;
      if (!element) return;
      const update = () => setMoreRight(element.scrollWidth - element.clientWidth - element.scrollLeft > 4);
      update();
      element.addEventListener("scroll", update, { passive: true });
      const observer = new ResizeObserver(update);
      observer.observe(element);
      return () => {
         element.removeEventListener("scroll", update);
         observer.disconnect();
      };
   }, []);

   // Focus starts on Close when the dialog opens; Escape closes it and returns focus to Full screen.
   // The effect must not fire on mount: an unconditional run would steal the reader's focus to the
   // Full screen button the moment the island hydrates.
   const wasFullscreen = useRef(false);
   useEffect(() => {
      if (wasFullscreen.current === fullscreen) return;
      wasFullscreen.current = fullscreen;
      if (fullscreen) closeButtonRef.current?.focus();
      else fullscreenButtonRef.current?.focus();
   }, [fullscreen]);

   // Focus moves to the diagram block on a revision-sheet arrival, without a visible ring.
   useEffect(() => {
      if (focusOnArrival) rootRef.current?.focus({ preventScroll: true });
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   // When the step or view changes the frame itself scrolls — never the page — so the lit parts are
   // visible (integrator review of 265df460, item 4): a wide scene can light boxes beyond the frame's
   // right edge. Smooth motion, instant under reduced motion.
   useEffect(() => {
      const frame = frameScrollRef.current;
      if (!frame) return;
      const litBoxes = frame.querySelectorAll("[data-flow-box][data-lit]");
      if (litBoxes.length === 0) return;
      const frameRect = frame.getBoundingClientRect();
      let minX = Infinity;
      let maxX = -Infinity;
      litBoxes.forEach((el) => {
         const rect = el.getBoundingClientRect();
         minX = Math.min(minX, rect.left);
         maxX = Math.max(maxX, rect.right);
      });
      const margin = 24;
      let delta = 0;
      if (maxX - minX > frameRect.width - margin * 2) {
         if (minX < frameRect.left + margin) delta = minX - frameRect.left - margin;
      } else if (minX < frameRect.left + margin) {
         delta = minX - frameRect.left - margin;
      } else if (maxX > frameRect.right - margin) {
         delta = maxX - frameRect.right + margin;
      }
      if (delta !== 0) {
         const reduced = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false;
         if (typeof frame.scrollTo === "function") frame.scrollTo({ left: frame.scrollLeft + delta, behavior: reduced ? "instant" : "smooth" });
         else frame.scrollLeft += delta;
      }
   }, [view]);

   // The step the learner was last on: leaving the walkthrough for a part, a decision or the whole
   // design and closing that view returns here, never to step 1 (§6b item 4).
   const lastStepIndex = useRef(0);
   useEffect(() => {
      if (view.kind === "step") lastStepIndex.current = view.index;
   }, [view]);
   const backToStep = () => ({ kind: "step", index: lastStepIndex.current }) as View;

   const selectPart = useCallback(
      (nodeId: string) => {
         setPlaying(false);
         setView((current) => (current.kind === "part" && current.nodeId === nodeId ? backToStep() : { kind: "part", nodeId }));
      },
      [],
   );

   const selectDecision = useCallback((decisionId: string) => {
      setPlaying(false);
      setView((current) => (current.kind === "decision" && current.decisionId === decisionId ? backToStep() : { kind: "decision", decisionId }));
   }, []);

   const toggleAll = useCallback(() => {
      setPlaying(false);
      setView((current) => (current.kind === "all" ? backToStep() : { kind: "all" }));
   }, []);

   // Arrow keys change step while focus is anywhere inside the diagram block.
   const onKeyDown = useCallback(
      (event: React.KeyboardEvent) => {
         if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
         const index = view.kind === "step" ? view.index : 0;
         event.preventDefault();
         // From a part, a decision, the core or the whole design, either arrow starts the walkthrough
         // at step 1 — there is nothing to step backwards or forwards from (§6a).
         if (view.kind !== "step") {
            goStep(0);
            return;
         }
         goStep(index + (event.key === "ArrowRight" ? 1 : -1));
      },
      [view, goStep],
   );

   const header = headerFor(view, model);
   const baseLitState = litStateFor(view, model);
   // Requirement highlighting (the requirement rows in the prose survive the card replacement): while a
   // requirement is highlighted its components take over the lit set and everything else fades, exactly the
   // overlay the lane canvas carried. Tab-local state only; null interaction context means no overlay.
   const interaction = useInteraction();
   const activeRequirement = interaction?.activeRequirement ?? null;
   const requirementRow = activeRequirement ? interaction?.view.requirement_map?.find((row) => row.requirement_id === activeRequirement) : undefined;
   const litState: LitState = requirementRow
      ? { lit: new Set(requirementRow.component_ids), near: new Set(), activeEdges: baseLitState.activeEdges }
      : baseLitState;
   const isCore = view.kind === "core";
   const showChips = view.kind === "step" || view.kind === "part";
   const chips = view.kind === "step" ? (model.steps[view.index]?.chips ?? []) : view.kind === "part" ? (model.parts[view.nodeId]?.chips ?? []) : [];
   const step = view.kind === "step" ? model.steps[view.index] : null;
   const currentIndex = view.kind === "step" ? view.index : 0;

   // Item 7: scale = clamp(0.8, (frame width − 22) / (layout width + 24), 1), written as pure CSS —
   // the frame width is `min(1440px, 100vw − 64px)`, a viewport expression, so the first paint needs no measurement.
   const inner = model.width + 24;
   // scale = clamp(0.8, (frame − 22) / (layout width + 24), 1) — but CSS clamp() cannot mix unitless
   // numbers with lengths, and multiplying a length by a clamp of them is invalid and dropped wholesale
   // (the SVG then falls back to 100 % width and upscales past the frame). The same formula, distributed
   // over the positive layout width so every term is a length: width = clamp(0.8·W, f·(frame − 22), W)
   // with f = W / (W + 24) a plain constant. Height follows proportionally through the viewBox.
   const factor = model.width / inner;
   const svgWidth = `clamp(${0.8 * model.width}px, ${factor.toFixed(6)} * (var(--flow-frame) - 22px), ${model.width}px)`;
   const svgHeight = "auto";

   const svgLabel = `${model.nodeCount} parts, drawn as a flow from left to right.${litState.lit.size ? ` Lit: ${[...litState.lit].map((id) => model.parts[id]?.name ?? id).join(", ")}.` : ""}`;

   const diagramSvg = (zoomScale: number | "fit", inDialog: boolean) => {
      const width = inDialog ? (zoomScale === "fit" ? "100%" : `${model.width * zoomScale}px`) : svgWidth;
      const height = inDialog ? (zoomScale === "fit" ? "auto" : `${model.height * zoomScale}px`) : svgHeight;
      return (
         <svg
            key={svgId}
            role="group"
            aria-label={svgLabel}
            viewBox={`0 0 ${model.width} ${model.height}`}
            style={{ width, height, display: "block", margin: "0 auto" }}
            data-flow-diagram=""
         >
            {/* Lines first, so boxes draw over their endpoints. */}
            {model.edges.map((edge) => {
               const active = litState.activeEdges.has(edge.edgeId);
               // Edges outside the main path are drawn only while active.
               if (!edge.onMainPath && !active) return null;
               const d = edgePathD(edge);
               const arrowed = active || view.kind === "all";
               const stroke = active ? "var(--track-mark, var(--muted-foreground))" : view.kind === "all" ? "var(--flow-line)" : "var(--flow-line-inactive)";
               return (
                  <g key={edge.edgeId} aria-hidden="true">
                     <path
                        d={d}
                        style={{ fill: "none", stroke, strokeWidth: active ? 2.25 : 1.25, strokeDasharray: edge.control ? "5 4" : undefined, strokeLinecap: "round" }}
                     />
                     {arrowed ? <path d={chevronPath(edge.points[edge.points.length - 1], endDirection(edge.points))} style={{ fill: "none", stroke, strokeWidth: active ? 2.25 : 1.25, strokeLinecap: "round" }} /> : null}
                     {arrowed && edge.twoWay ? <path d={chevronPath(edge.points[0], startDirection(edge.points))} style={{ fill: "none", stroke, strokeWidth: active ? 2.25 : 1.25, strokeLinecap: "round" }} /> : null}
                     {active && !isCore ? (
                        <path
                           d={d}
                           style={{ fill: "none", stroke: "var(--track-mark, var(--muted-foreground))", strokeWidth: active ? 2.25 : 1.25, strokeDasharray: "1 22", strokeLinecap: "round" }}
                           data-flow-pulse=""
                        />
                     ) : null}
                  </g>
               );
            })}
            {model.boxes.map((box) => {
               const on = litState.lit.has(box.nodeId);
               const near = !on && litState.near.has(box.nodeId);
               const shapePath =
                  box.kind === "data_store"
                     ? cylinderPath(box.x, box.y, box.width, box.height)
                     : box.kind === "actor" || box.kind === "outside"
                       ? pillPath(box.x, box.y, box.width, box.height)
                       : rectPath(box.x, box.y, box.width, box.height);
               const pressed = view.kind === "part" && view.nodeId === box.nodeId;
               return (
                  <g
                     key={box.nodeId}
                     role="button"
                     tabIndex={0}
                     aria-pressed={pressed}
                     aria-label={box.label}
                     data-flow-box=""
                     {...(on ? { "data-lit": "" } : {})}
                     onClick={() => selectPart(box.nodeId)}
                     onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                           event.preventDefault();
                           event.stopPropagation();
                           selectPart(box.nodeId);
                        }
                     }}
                     style={{ cursor: "pointer", outline: "none" }}
                  >
                     <path
                        d={shapePath}
                        style={{
                           fill: on ? "var(--track-tint, var(--surface))" : "var(--surface)",
                           stroke: on || near ? "var(--track-mark, var(--muted-foreground))" : view.kind === "all" ? "var(--flow-box-outline)" : "var(--flow-box-outline-off)",
                           strokeWidth: on ? 2 : near ? 1.5 : 1.25,
                           strokeDasharray: box.kind === "actor" || box.kind === "outside" ? "5 4" : undefined,
                        }}
                     />
                     <text
                        x={box.x + box.width / 2}
                        y={
                           // data-store text sits in the body: below the cap's front edge plus 4 px,
                           // above the base curve minus 4 px — never on the cap line.
                           (box.kind === "data_store" ? box.y + 24 + (box.height - 38) / 2 : box.y + box.height / 2) - ((box.labelLines.length - 1) * 17) / 2 + BOX_TEXT_SIZE / 2 - 2
                        }
                        textAnchor="middle"
                        style={{
                           fontSize: BOX_TEXT_SIZE,
                           fontWeight: on ? 600 : 500,
                           fill: on || view.kind === "all" ? "var(--track-ink, var(--foreground))" : "var(--flow-box-text-off)",
                           fontFamily: "inherit",
                        }}
                     >
                        {box.labelLines.map((line, index) => (
                           <tspan key={index} x={box.x + box.width / 2} dy={index === 0 ? 0 : 17}>
                              {line}
                           </tspan>
                        ))}
                     </text>
                  </g>
               );
            })}
            {showChips
               ? chips.map((chip, chipIndex) => (
                    <g key={`${chip.edgeId}-${chipIndex}`} aria-hidden="true">
                       <rect
                          x={chip.x}
                          y={chip.y}
                          width={chip.width}
                          height={chip.height}
                          rx={8}
                          style={{ fill: "var(--surface)", stroke: "var(--track-mark, var(--muted-foreground))", strokeWidth: 1.25 }}
                       />
                       <text
                          x={chip.x + chip.width / 2}
                          y={chip.y + (chip.lines.length === 2 ? 14 : 15)}
                          textAnchor="middle"
                          style={{ fontSize: 12.5, fontWeight: 600, fill: "var(--track-ink, var(--foreground))", fontFamily: "inherit" }}
                       >
                          {chip.lines.map((line, index) => (
                             <tspan key={index} x={chip.x + chip.width / 2} dy={index === 0 ? 0 : 14}>
                                {chip.arrow && index === 0 ? `${chip.arrow} ${line}` : line}
                             </tspan>
                          ))}
                       </text>
                    </g>
                 ))
               : null}
         </svg>
      );
   };

   // The ordered lit-parts list below 640 px of frame width (item 7): the container query in globals.css
   // swaps the SVG for this list with no JavaScript involved.
   // The narrow list mirrors what the wide diagram shows in every view: the step's lit parts, every
   // part for the whole design, the selected part with the parts it connects to, the decision's parts,
   // or the revision sheet's — each with its own sentence, never a bare count of the wrong view.
   const narrowEntries = (() => {
      if (view.kind === "all") return { sentence: `All ${model.nodeCount} parts`, ids: Object.keys(model.parts) };
      if (view.kind === "part") {
         const part = model.parts[view.nodeId];
         const connections = part?.neighbours.length ?? 0;
         return {
            sentence: `The selected part and the ${connections === 0 ? "no" : connections} ${connections === 1 ? "part" : "parts"} it connects to`,
            ids: [view.nodeId, ...(part?.neighbours ?? [])],
         };
      }
      if (view.kind === "decision") {
         const count = litState.lit.size;
         return { sentence: `The ${count} ${count === 1 ? "part" : "parts"} this decision touches`, ids: [...litState.lit] };
      }
      if (isCore) return { sentence: `${litState.lit.size} of ${model.nodeCount} parts on your revision sheet`, ids: [...litState.lit] };
      return { sentence: `${litState.lit.size} of ${model.nodeCount} parts in this step`, ids: [...litState.lit] };
   })();
   const litPartsList = (
      <div data-flow-narrow="">
         <p className="text-body-sm text-muted-foreground">{narrowEntries.sentence}</p>
         <ol className="mt-2 list-decimal space-y-1 pl-5">
            {narrowEntries.ids.map((nodeId) => (
               <li key={nodeId} className="text-body-sm font-medium" style={{ color: "var(--track-ink, var(--foreground))" }}>
                  {model.parts[nodeId]?.name ?? nodeId}
               </li>
            ))}
         </ol>
      </div>
   );

   return (
      <div
         ref={rootRef}
         id={anchorId}
         tabIndex={-1}
         data-flow-root=""
         onKeyDown={onKeyDown}
         style={{ outline: "none" }}
      >
         {/* Header: kicker, title and body in a polite live region (item 4). */}
         <div aria-live="polite" className="mx-auto max-w-reading">
            <p className="text-label text-muted-foreground">{header.kicker}</p>
            <h4 className="mt-1 text-heading font-semibold text-pretty">{header.title}</h4>
            <p className="mt-2 text-body text-muted-foreground">{header.body}</p>
         </div>

         {/* When the minimum scale still does not fit, the frame scrolls sideways inside itself — the
             page never does — and the right-edge fade shows while more of the drawing sits to the right
             (design answer (a); the same cue as the practice rail, state not animation). */}
         <div className="relative mt-4">
            <div ref={frameScrollRef} data-flow-frame="" className="overflow-x-auto" style={{ containerType: "inline-size" }}>
               <div data-flow-wide="">{diagramSvg(1, false)}</div>
               {litPartsList}
            </div>
            {moreRight ? (
               <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-background to-transparent" />
            ) : null}
         </div>

         {/* Controls (item 5): every control at least 44 px. */}
         <div className="mt-4 flex flex-wrap items-center justify-center gap-2" role="group" aria-label="Walkthrough controls">
            {stepCount > 0 ? (
            <>
            <div className="flex items-center gap-1" role="group" aria-label="Steps">
               {model.steps.map((stepEntry, index) => (
                  <button
                     key={stepEntry.stepId}
                     type="button"
                     aria-label={`Step ${index + 1}: ${stepEntry.title}`}
                     aria-current={view.kind === "step" && view.index === index ? "step" : undefined}
                     onClick={() => goStep(index)}
                     className="flex h-11 w-11 items-center justify-center"
                  >
                     <span
                        aria-hidden="true"
                        style={{
                           display: "block",
                           width: view.kind === "step" && view.index === index ? 14 : 12,
                           height: view.kind === "step" && view.index === index ? 14 : 12,
                           borderRadius: "50%",
                           backgroundColor: view.kind === "step" && view.index === index ? "var(--track-mark, var(--muted-foreground))" : "transparent",
                           border: `1.5px solid ${view.kind === "step" && view.index === index ? "var(--track-mark, var(--muted-foreground))" : "var(--muted-foreground)"}`,
                        }}
                     />
                  </button>
               ))}
            </div>
            <button
               type="button"
               className="h-11 rounded-md px-3 text-body-sm font-medium hover:bg-muted aria-disabled:opacity-50"
               aria-disabled={currentIndex <= 0 || undefined}
               onClick={() => {
                  if (currentIndex > 0) goStep(currentIndex - 1);
               }}
            >
               Previous
            </button>
            <button
               type="button"
               className="h-11 rounded-md px-3 text-body-sm font-medium hover:bg-muted aria-disabled:opacity-50"
               aria-disabled={view.kind === "step" && currentIndex >= stepCount - 1 || undefined}
               onClick={() => {
                  if (view.kind !== "step") {
                     // Next starts the walkthrough at step 1 from any other view (§6a).
                     goStep(0);
                  } else if (currentIndex < stepCount - 1) goStep(currentIndex + 1);
               }}
            >
               Next
            </button>
            <button
               type="button"
               className="h-11 rounded-md px-3 text-body-sm font-medium hover:bg-muted"
               onClick={() => {
                  if (playing) {
                     setPlaying(false);
                     return;
                  }
                  // From any non-step view the walkthrough starts at step 1; pressed on the last step it
                  // starts over — never a 4.5 s wait that does nothing.
                  if (view.kind !== "step" || view.index >= stepCount - 1) setView({ kind: "step", index: 0 });
                  setPlaying(true);
               }}
            >
               {playing ? "Pause" : "Play"}
            </button>
            </>
            ) : null}
            <button type="button" aria-pressed={view.kind === "all"} className="h-11 rounded-md px-3 text-body-sm font-medium hover:bg-muted" onClick={toggleAll}>
               Show all parts
            </button>
            <button ref={fullscreenButtonRef} type="button" className="h-11 rounded-md px-3 text-body-sm font-medium hover:bg-muted" onClick={() => setFullscreen(true)}>
               Full screen
            </button>
         </div>

         {/* Legend (item 5) under the diagram; the hint sits on the right. */}
         <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 text-body-sm text-muted-foreground">
            <div className="flex flex-wrap items-center gap-4">
               <span className="inline-flex items-center gap-1.5">
                  <svg width="28" height="8" aria-hidden="true">
                     <line x1="0" y1="4" x2="28" y2="4" style={{ stroke: "var(--flow-line)", strokeWidth: 1.5 }} />
                  </svg>
                  request or data
               </span>
               <span className="inline-flex items-center gap-1.5">
                  <svg width="28" height="8" aria-hidden="true">
                     <line x1="0" y1="4" x2="28" y2="4" style={{ stroke: "var(--flow-line)", strokeWidth: 1.5, strokeDasharray: "5 4" }} />
                  </svg>
                  control or signal
               </span>
               <span className="inline-flex items-center gap-1.5">
                  <svg width="18" height="12" aria-hidden="true">
                     <rect x="1" y="1" width="16" height="10" rx="2" fill="none" style={{ stroke: "var(--flow-box-outline)", strokeWidth: 1.25 }} />
                  </svg>
                  service
               </span>
               <span className="inline-flex items-center gap-1.5">
                  <svg width="18" height="12" aria-hidden="true">
                     <path d={cylinderPath(1, 1, 16, 10)} fill="none" style={{ stroke: "var(--flow-box-outline)", strokeWidth: 1 }} />
                  </svg>
                  data store
               </span>
               <span className="inline-flex items-center gap-1.5">
                  <svg width="18" height="12" aria-hidden="true">
                     <path d={pillPath(1, 1, 16, 10)} fill="none" style={{ stroke: "var(--flow-box-outline)", strokeWidth: 1, strokeDasharray: "3 2" }} />
                  </svg>
                  person or outside system
               </span>
            </div>
            <span>Select any part to see what it does.</span>
         </div>

         {/* What moves in this step (item 8): closed by default, one row per distinct source → target pair. */}
         {step && step.whatMoves.length > 0 ? (
            <details className="mt-4" data-flow-what-moves="">
               <summary className="cursor-pointer text-body-sm font-medium">What moves in this step ({step.whatMoves.length})</summary>
               <ul className="mt-2 space-y-2">
                  {step.whatMoves.map((move, index) => (
                     <li key={index} className="pl-3" style={{ borderLeft: "3px solid var(--track-mark, var(--muted-foreground))" }}>
                        <span className="text-body-sm font-semibold">
                           {model.parts[move.source]?.name ?? move.source} → {model.parts[move.target]?.name ?? move.target}
                        </span>
                        {move.label ? <span className="block text-body-sm text-muted-foreground">{move.label}</span> : null}
                     </li>
                  ))}
               </ul>
            </details>
         ) : null}

         {/* Key decisions (item 8): a list of buttons in two columns at 900 px and wider. */}
         {model.decisions.length > 0 ? (
            <div className="mt-6" data-flow-decisions="">
               <h4 className="text-body-sm font-semibold">Key decisions</h4>
               <div className="mt-2 grid gap-2 min-[900px]:grid-cols-2">
                  {model.decisions.map((decision) => (
                     <button
                        key={decision.decisionId}
                        type="button"
                        aria-pressed={view.kind === "decision" && view.decisionId === decision.decisionId}
                        onClick={() => selectDecision(decision.decisionId)}
                        className="min-h-11 rounded-md border border-border px-3 py-2 text-left text-body-sm font-medium hover:bg-muted"
                     >
                        {decision.title}
                     </button>
                  ))}
               </div>
            </div>
         ) : null}

         {/* Full screen (item 5): zoom from 50 % to 200 % in 25 % steps plus Fit; focus starts on Close. */}
         {fullscreen && portalHost ? createPortal(
            <div
               role="dialog"
               aria-modal="true"
               aria-label={header.title}
               className="fixed inset-0 z-50 flex flex-col bg-background"
               onKeyDown={(event) => {
                  if (event.key === "Escape") {
                     event.stopPropagation();
                     setFullscreen(false);
                  }
               }}
            >
               <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2">
                  <p className="text-body-sm font-semibold">{header.title}</p>
                  <div className="flex items-center gap-2">
                     <button
                        type="button"
                        aria-label="Zoom out"
                        className="h-11 w-11 rounded-md hover:bg-muted aria-disabled:opacity-50"
                        aria-disabled={zoom !== "fit" && zoom <= ZOOM_STEPS[0] ? true : undefined}
                        onClick={() => setZoom((current) => {
                           const value = current === "fit" ? 1 : current;
                           // aria-disabled, never disabled: inside a modal a control that disables while
                           // focused strands the keyboard user.
                           return Math.max(ZOOM_STEPS[0], value - 0.25);
                        })}
                     >
                        −
                     </button>
                     <span className="min-w-12 text-center text-body-sm">{zoom === "fit" ? "Fit" : `${Math.round(zoom * 100)}%`}</span>
                     <button
                        type="button"
                        aria-label="Zoom in"
                        className="h-11 w-11 rounded-md hover:bg-muted aria-disabled:opacity-50"
                        aria-disabled={zoom !== "fit" && zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1] ? true : undefined}
                        onClick={() => setZoom((current) => {
                           const value = current === "fit" ? 1 : current;
                           return Math.min(ZOOM_STEPS[ZOOM_STEPS.length - 1], value + 0.25);
                        })}
                     >
                        +
                     </button>
                     <button type="button" aria-pressed={zoom === "fit"} className="h-11 rounded-md px-3 text-body-sm hover:bg-muted" onClick={() => setZoom("fit")}>
                        Fit
                     </button>
                     <button ref={closeButtonRef} type="button" className="h-11 rounded-md px-3 text-body-sm font-medium hover:bg-muted" onClick={() => setFullscreen(false)}>
                        Close
                     </button>
                  </div>
               </div>
               <div className="flex-1 overflow-auto p-4">{diagramSvg(zoom, true)}</div>
            </div>,
            portalHost,
         ) : null}
      </div>
   );
}
