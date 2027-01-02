"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useInteraction } from "@/components/learning/interactionContext";
import { usePhoneFullscreen } from "@/lib/phoneFullscreen";
import { suppressTabBar } from "@/lib/tabBarSuppression";
import type { FlowDiagramModel, FlowEdgeModel } from "@/lib/flow/model";
import type { BuildupModel } from "@/lib/learning/buildup";
import { chevronPath, cylinderPath, endDirection, orthogonalPath, pillPath, rectPath, splinePath, returnDirection } from "@/lib/flow/shapes";
import { BuildupStepsDisclosure } from "./BuildupStepsDisclosure";

/**
 * The flow diagram (RD-1 §6b). One client island, server-rendered for the first paint: every byte of
 * geometry arrives pre-computed in `model`, so without JavaScript the reader still gets the step-1
 * diagram (or the core view on a revision-sheet arrival) exactly, and hydration only adds interaction.
 * elkjs never enters this bundle — the layout was computed on the server.
 *
 * Scaling needs no measurement: the frame width is a pure container expression (`min(1440px, 100cqi −
 * 64px − reserve)`, where the reserve is whatever sits beside the reading flow), so the scale clamp from
 * item 7 is written as one CSS `clamp()` in the SVG's inline style and the first paint is already correct.
 * Below 640 px of frame width a container query swaps the SVG for the ordered lit-parts list — again with
 * no JavaScript.
 */

type View =
   | { kind: "step"; index: number }
   | { kind: "all" }
   | { kind: "part"; nodeId: string }
   | { kind: "decision"; decisionId: string }
   | { kind: "core" };

const BOX_TEXT_SIZE = 13.5;
const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

// VT-1 P9 (specs#479 comment 8106979735): the decision-cards depth switch. Essentials shows the first
// card, Standard the first three, All every card, in authored order. The switch sits above the first
// card and again after the last one, the two always in step, default Essentials.
type DecisionTier = "essentials" | "standard" | "all";
const DECISION_TIERS: readonly { key: DecisionTier; label: string }[] = [
   { key: "essentials", label: "Essentials" },
   { key: "standard", label: "Standard" },
   { key: "all", label: "All" },
];
function decisionTierCount(tier: DecisionTier): number {
   return tier === "essentials" ? 1 : tier === "standard" ? 3 : Number.POSITIVE_INFINITY;
}

function DecisionTierSwitch({
   tier,
   onPick,
   position,
   switchRef,
   markKeyboardIntent,
}: {
   tier: DecisionTier;
   onPick: (next: DecisionTier, position: "top" | "bottom") => void;
   position: "top" | "bottom";
   switchRef?: RefObject<HTMLDivElement | null>;
   markKeyboardIntent?: () => void;
}) {
   return (
      <div role="group" aria-label="How many decisions" className="flex flex-wrap gap-2" data-decision-tier-switch={position} ref={switchRef}>
         {DECISION_TIERS.map((choice) => (
            <button
               key={choice.key}
               type="button"
               aria-pressed={tier === choice.key}
               onKeyDown={(event) => {
                  if ((event.key === "Enter" || event.key === " ") && markKeyboardIntent) markKeyboardIntent();
               }}
               onClick={() => onPick(choice.key, position)}
               className={`min-h-11 rounded-md border px-3 py-2 text-body-sm font-medium ${
                  tier === choice.key ? "border-foreground font-semibold" : "border-border hover:bg-muted"
               }`}
            >
               {choice.label}
            </button>
         ))}
      </div>
   );
}

// The practice-card step-aside (design answer 8088605922): which broad frames are on screen right now,
// keyed by element, so several diagrams on one page share one grid state correctly. Module-level because
// the state belongs to the viewport, not to any one instance.
const broadOnScreen = new WeakMap<Element, boolean>();

function edgePathD(edge: FlowEdgeModel): string {
   return edge.cornerRadius > 0 ? orthogonalPath(edge.points, edge.cornerRadius) : splinePath(edge.points);
}

interface LitState {
   lit: Set<string>;
   near: Set<string>;
   activeEdges: Set<string>;
}

function litStateFor(view: View, model: FlowDiagramModel, steps: FlowDiagramModel["steps"] = model.steps): LitState {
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
   const step = steps[view.index];
   return { lit: new Set(step?.litNodes ?? []), near: new Set(), activeEdges: new Set(step?.activeEdges ?? []) };
}

function headerFor(view: View, model: FlowDiagramModel, steps: FlowDiagramModel["steps"] = model.steps, stepCount: number = model.stepCount): { kicker: string; title: string; body: string } {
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
   const step = steps[view.index];
   return { kicker: `Step ${view.index + 1} of ${stepCount}`, title: step?.title ?? "", body: step?.explanation ?? "" };
}

/** The drill tag colour for one state (§6c item 2): down is destructive, the middles are the spec's
    amber and emerald, taking-traffic rides the track mark. */
function tagColorFor(state: string): string {
   if (state === "unavailable") return "var(--destructive)";
   if (state === "overloaded") return "var(--flow-tag-overloaded)";
   if (state === "recovering") return "var(--flow-tag-recovering)";
   return "var(--track-mark, var(--muted-foreground))";
}

export function FlowDiagram({
   model,
   anchorId,
   initialView = "step",
   focusOnArrival = false,
   storageId,
   buildup = null,
}: {
   model: FlowDiagramModel;
   anchorId?: string;
   initialView?: "step" | "core";
   focusOnArrival?: boolean;
   /** The interaction or owning-content identity the kept switch selection is per-Problem scoped to (§6c item 1). */
   storageId?: string;
   /** The build-up derivation (RD-1 §4), present only when the scene carries a requirement_map: the second
       option of the view switch. Without one the diagram is exactly today's. */
   buildup?: BuildupModel | null;
}) {
   const [view, setView] = useState<View>(() =>
      initialView === "core" && model.core ? { kind: "core" } : model.stepCount > 0 ? { kind: "step", index: 0 } : { kind: "all" },
   );
   const [playing, setPlaying] = useState(false);
   const [fullscreen, setFullscreen] = useState(false);
   // A full-screen drawing is the tab bar's second exception: nothing sits under the drawing.
   useEffect(() => (fullscreen ? suppressTabBar("diagram-fullscreen") : undefined), [fullscreen]);
   // Full screen on a touch phone held upright (design text 8088591667): "real" once the browser is
   // full screen and the orientation lock holds, "sideways" when either is refused — the content box
   // rotates inside the upright window instead. On anything larger the mode stays "none" throughout.

   // Bumped when the phone physically rotates with the dialog open — the scroll correction keys on it.
   const [orientationTurn, setOrientationTurn] = useState(0);
   const [zoom, setZoom] = useState<number | "fit">(1);
   // §6c: the extras switch. "how" is the default with the first normal-flow scenario; the selection is
   // kept per Problem in session storage — tab-local UI state, never sent to a server (contract §1.9).
   const [mode, setMode] = useState<"how" | "breaks" | "whatif">("how");
   // RD-1 §4 (owner revision 2026-12-27): the build-up is one more view of this same diagram, never a separate
   // widget. The choice is not stored; a revision-sheet arrival still opens the core view, so it starts in the
   // request lane where the core view lives. Without a requirement_map there is no switch at all.
   const [lane, setLane] = useState<"buildup" | "request">(buildup && initialView !== "core" ? "buildup" : "request");
   const inBuildup = buildup !== null && lane === "buildup";
   // The extras belong to the request lane alone (RD-1 §4): inside the build-up lane the mode reads as the
   // default whatever it was — or a what-if chosen before the switch would still hide the transport, answer
   // the header and replace the phone list behind the learner's back (Devin Review).
   const effectiveMode = inBuildup ? "how" : mode;
   // The prediction box (RD-1 §4 [PREDICTION]): the learner's words live only in component state — no storage,
   // no request, nothing scored. Only the switch is kept, in localStorage in-predict, default on.
   const [predictOn, setPredictOn] = useState(true);
   const [predictions, setPredictions] = useState<Record<number, string>>({});
   const [predictSkips, setPredictSkips] = useState<Record<number, true>>({});
   const [predictDraft, setPredictDraft] = useState("");
   const predictAdopted = useRef(false);
   useEffect(() => {
      if (predictAdopted.current) return;
      predictAdopted.current = true;
      try {
         const kept = window.localStorage.getItem("in-predict");
         if (kept === "off") setPredictOn(false); // eslint-disable-line react-hooks/set-state-in-effect -- one-shot adoption of the stored switch after hydration
      } catch {
         // Storage can be refused; the default stays on.
      }
   }, []);
   const togglePredict = () => {
      const next = !predictOn;
      setPredictOn(next);
      try {
         window.localStorage.setItem("in-predict", next ? "on" : "off");
      } catch {
         // Storage can be refused; the switch then lives for the page only.
      }
   };
   const [scenarioId, setScenarioId] = useState<string | null>(null);
   const [questionIndex, setQuestionIndex] = useState(0);
   const svgId = useId();
   const rootRef = useRef<HTMLDivElement>(null);
   const frameScrollRef = useRef<HTMLDivElement>(null);
   const dialogScrollRef = useRef<HTMLDivElement>(null);
   const [moreRight, setMoreRight] = useState(false);
   const [narrowFallback, setNarrowFallback] = useState(false);
   const fullscreenButtonRef = useRef<HTMLButtonElement>(null);
   const closeButtonRef = useRef<HTMLButtonElement>(null);

   const storageKey = `flow-extras:${storageId ?? anchorId ?? "figure"}`;
   // Restore the kept selection once, after hydration — the server-rendered first paint is always the
   // spec'd default (How it works, first normal-flow scenario, step 1).
   const restored = useRef(false);
   useEffect(() => {
      if (restored.current) return;
      restored.current = true;
      try {
         const kept = window.sessionStorage.getItem(storageKey);
         if (!kept) return;
         const parsed = JSON.parse(kept) as { mode?: "how" | "breaks" | "whatif"; scenarioId?: string | null; questionIndex?: number };
         // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot synchronization from session storage after hydration; the server first paint must stay the default
         if (parsed.mode === "breaks" && model.breaks.length > 0) setMode("breaks");
         else if (parsed.mode === "whatif" && model.whatIf) setMode("whatif");
         if (parsed.scenarioId) setScenarioId(parsed.scenarioId);
         if (typeof parsed.questionIndex === "number") setQuestionIndex(Math.max(0, Math.min((model.whatIf?.questions.length ?? 1) - 1, parsed.questionIndex)));
      } catch {
         // A corrupt or unreadable store means the default, exactly as if nothing was kept.
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);
   useEffect(() => {
      try {
         window.sessionStorage.setItem(storageKey, JSON.stringify({ mode, scenarioId, questionIndex }));
      } catch {
         // Storage can be unavailable; the selection then simply does not survive a reload.
      }
   }, [mode, scenarioId, questionIndex, storageKey]);

   const scenarioPool = mode === "breaks" ? model.breaks : model.howItWorks;
   const activeScenario = (scenarioId ? scenarioPool.find((candidate) => candidate.scenarioId === scenarioId) : undefined) ?? scenarioPool[0];
   const activeSteps = activeScenario?.steps ?? model.steps;
   const stepCount = inBuildup ? buildup!.steps.length : activeSteps.length;
   const question = effectiveMode === "whatif" ? (model.whatIf?.questions[Math.min(questionIndex, (model.whatIf?.questions.length ?? 1) - 1)] ?? null) : null;

   const goStep = useCallback(
      (index: number) => {
         setPlaying(false);
         if (stepCount < 1) return;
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
      const update = () => {
         setMoreRight(element.scrollWidth - element.clientWidth - element.scrollLeft > 4);
         setNarrowFallback(element.clientWidth < 640);
      };
      update();
      element.addEventListener("scroll", update, { passive: true });
      const observer = new ResizeObserver(update);
      observer.observe(element);
      return () => {
         element.removeEventListener("scroll", update);
         observer.disconnect();
      };
   }, []);

   // Full screen and the sideways rotation share the Mermaid drawings' code exactly (owner decision
   // 2026-12-27): the hook owns the permission dance, the lock, the undo of stale resolutions, the
   // fullscreenchange fallback and the history entry; this component owns only what it shows.
   function closeFullscreen() {
      setFullscreen(false);
   }
   const phone = usePhoneFullscreen(fullscreen, closeFullscreen);
   const rotateMode = phone.rotateMode;

   const openFullscreen = () => {
      setFullscreen(true);
      phone.openFullscreen();
   };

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
         // Wider than the frame: the bounding box can never be fully in view, so the left edge aligns
         // — unconditionally, not only when it already sits left of the margin (8088591667 section 2).
         delta = minX - frameRect.left - margin;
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
   const interaction = useInteraction();
   // State, never a ref: the build-up lane's kept-step reads it during render, and refs are forbidden there
   // (the lint pass of the first design-review head). Event callbacks close over the same value.
   // The render-pass adjustment, the one pattern both lint rules allow: no ref read in render, no setState
   // in an effect. When the view is a step the index is remembered here, so a later part/decision/core view
   // still knows which step it belongs to.
   const [lastStepIndex, setLastStepIndex] = useState(0);
   if (view.kind === "step" && view.index !== lastStepIndex) setLastStepIndex(view.index);
   const backToStep = useCallback(() => (stepCount < 1 ? ({ kind: "all" } as View) : ({ kind: "step", index: lastStepIndex }) as View), [lastStepIndex, stepCount]);

   const selectPart = useCallback(
      (nodeId: string) => {
         setPlaying(false);
         // Computed outside the updater and applied with setView and pointAt side by side: an updater must
         // be pure — React may run it during render or twice, and a side effect inside it updates another
         // component mid-render (integrator review of 0d06b24). The dock lights whatever the reader last
         // pointed at (FE-3R §7.4): selecting a part is pointing at it.
         const next: View = view.kind === "part" && view.nodeId === nodeId ? backToStep() : { kind: "part", nodeId };
         setView(next);
         if (next.kind === "part") interaction?.pointAt({ ids: [nodeId], label: model.parts[nodeId]?.name ?? nodeId });
      },
      [interaction, model, view, backToStep],
   );

   const selectDecision = useCallback((decisionId: string) => {
      setPlaying(false);
      const next: View = view.kind === "decision" && view.decisionId === decisionId ? backToStep() : { kind: "decision", decisionId };
      setView(next);
      if (next.kind === "decision") {
         const decision = model.decisions.find((candidate) => candidate.decisionId === decisionId);
         if (decision) interaction?.pointAt({ ids: decision.litNodes, label: decision.title });
      }
   }, [interaction, model, view, backToStep]);

   // VT-1 P9: the decision-cards depth. One state feeds both switches, so the two are in step by
   // construction. The default is Essentials — the first card only.
   const [decisionTier, setDecisionTier] = useState<DecisionTier>("essentials");
   const bottomTierSwitchRef = useRef<HTMLDivElement>(null);
   const decisionsBlockRef = useRef<HTMLDivElement>(null);
   const centerBottomTierSwitch = useRef(false);
   const focusNewCardAt = useRef<number | null>(null);
   const keyboardTierPick = useRef(false);
   // A decision without a comparison earns no card (the approved demo joins on decision_id); the cards
   // list is computed once here because the tier picker must know which decisions a reduction hides.
   const decisionCards = model.decisions.filter((decision) => decision.comparison !== null);
   const pickDecisionTier = useCallback(
      (next: DecisionTier, position: "top" | "bottom") => {
         const keyboard = keyboardTierPick.current;
         keyboardTierPick.current = false;
         if (next === decisionTier) return;
         // Picking fewer from the bottom switch brings that switch to the middle of the screen (the
         // removal otherwise yanks it out of view). Picking more needs no correction at all: the new
         // cards insert exactly where the switch was, so nothing already read moves.
         if (position === "bottom" && decisionTierCount(next) < decisionTierCount(decisionTier)) centerBottomTierSwitch.current = true;
         // A reduction can hide the card of the selected decision while its pin view is open; the toggle
         // control disappears with the card, so the view closes with it exactly as a toggle-off would.
         if (view.kind === "decision" && decisionTierCount(next) < decisionTierCount(decisionTier)) {
            const hidden = decisionCards.slice(Math.min(decisionCards.length, decisionTierCount(next) === Number.POSITIVE_INFINITY ? decisionCards.length : decisionTierCount(next)));
            if (hidden.some((decision) => decision.decisionId === view.decisionId)) setView(backToStep());
         }
         // Keyboard expansion from the bottom switch inserts the new cards before the focus position, so
         // the next Tab would skip them all: move focus to the first newly revealed card instead. Mouse
         // picks keep the scroll-only behavior.
         if (keyboard && position === "bottom" && decisionTierCount(next) > decisionTierCount(decisionTier)) {
            focusNewCardAt.current = Math.min(decisionCards.length, decisionTierCount(decisionTier));
         }
         setDecisionTier(next);
      },
      [decisionTier, decisionCards, view, backToStep],
   );
   useLayoutEffect(() => {
      if (focusNewCardAt.current !== null) {
         const index = focusNewCardAt.current;
         focusNewCardAt.current = null;
         const card = decisionsBlockRef.current?.querySelectorAll("[data-decision-card]")[index];
         card?.querySelector("button")?.focus();
      }
      if (!centerBottomTierSwitch.current) return;
      centerBottomTierSwitch.current = false;
      const el = bottomTierSwitchRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const top = window.scrollY + rect.top + rect.height / 2 - window.innerHeight / 2;
      window.scrollTo({ top: Math.max(0, top), behavior: reduced ? "instant" : "smooth" });
   }, [decisionTier]);

   // lastStepIndex is state now, so this callback can never close over the first render's copy the way the
   // ref allowed: the dependency is honest or the closing "Show all parts" always returns to step 1.
   const toggleAll = useCallback(() => {
      setPlaying(false);
      setView((current) => (current.kind === "all" ? backToStep() : { kind: "all" }));
   }, [backToStep]);

   // Arrow keys change step while focus is anywhere inside the diagram block — but never inside the
   // prediction textarea, whose own editing keys win (RD-1 §4 [KEYS]). Home is step 1, End shows all parts.
   const onKeyDown = useCallback(
      (event: React.KeyboardEvent) => {
         if ((event.target as HTMLElement | null)?.closest?.("textarea, input, select")) return;
         if (event.key === "Home") {
            event.preventDefault();
            goStep(0);
            return;
         }
         if (event.key === "End") {
            event.preventDefault();
            setPlaying(false);
            setView({ kind: "all" });
            return;
         }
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

   // The build-up lane (RD-1 §4): the derivation drives the same transport, but the boxes carry the assembly
   // states — parts still to come keep their space dashed and unreadable — and the header is the requirement's.
   // The one exception is the reader's own choice (the design ruling on the requirement highlight): a
   // requirement chosen in the prose shows its still-to-come parts as real boxes — labelled, lit, without the
   // 'new' pill, reachable by keyboard — with the lines between whatever is then on screen, while every other
   // later part stays dashed. The step, its header and the counts never change, and clearing the highlight
   // puts the revealed parts back to dashed.
   // Selecting a part, a decision or the core in this lane is never a leave-the-step view: the assembly keeps
   // exactly the step the reader was on — its visible parts, lines and placeholders — and the selection is a
   // highlight inside it (integrator review of b59c826). Only "all parts" steps out of the walk.
   const buildupIndex = view.kind === "step" ? view.index : lastStepIndex;
   const buildupStep = inBuildup && view.kind !== "all" ? (buildup!.steps[buildupIndex] ?? null) : null;
   const buildupNew = new Set(buildupStep?.newNodeIds ?? []);
   const buildupVisible = new Set(buildupStep?.visibleNodeIds ?? (view.kind === "all" ? buildup?.steps[buildup.steps.length - 1]?.visibleNodeIds ?? [] : []));
   const buildupHeader = buildupStep && view.kind === "step"
      ? {
           kicker: `Build the design, Step ${buildupIndex + 1} of ${buildup!.steps.length}, ${buildupStep.visibleNodeIds.length} of ${buildup!.nodeCount} parts`,
           title: buildupStep.title,
           body: `${buildupStep.sentence}${buildupStep.alsoCovers.length > 0 ? ` Also covers ${buildupStep.alsoCovers.join(", ")}.` : ""}`,
        }
      : null;

   const baseHeader = headerFor(view, model, activeSteps, stepCount);
   const baseLitState = litStateFor(view, model, activeSteps);
   // The what-if view (§6c item 3): the parameter label is the small label (a trailing "posture" already
   // removed server-side), the question is the title, the sub-line names the lighting only when the
   // badges are non-empty, and the diagram lights exactly the badge nodes with no active edges.
   const header =
      buildupHeader ?? (effectiveMode === "whatif" && question && view.kind === "step"
         ? {
              kicker: question.parameterLabel,
              title: question.question,
              body: question.badgeNodeIds.length > 0 ? "The parts it touches are lit in the diagram." : "",
           }
           : baseHeader);
   // Requirement highlighting (the requirement rows in the prose survive the card replacement): while a
   // requirement is highlighted its components take over the lit set and everything else fades, exactly the
   // overlay the lane canvas carried. Tab-local state only; null interaction context means no overlay.
   const activeRequirement = interaction?.activeRequirement ?? null;
   const requirementRow = activeRequirement ? interaction?.view.requirement_map?.find((row) => row.requirement_id === activeRequirement) : undefined;
   // A requirement the reader selects in the prose wins in every mode, What if included — it is the
   // learner's own explicit act, never overridden by a view (integrator, 8084557640).
   const whatifQuestion = effectiveMode === "whatif" && question && view.kind === "step";
   // What is on screen in the build-up lane: the step's assembly, plus — while a requirement highlight is
   // active — every part that requirement names, built or not (the ruling). Everything visibility-related
   // reads this set, never the bare step's, so the reveal and its lines and placeholders stay consistent.
   // A selection reveals exactly like the requirement highlight (the design re-check of f1379ce): the
   // selected part and the neighbours its view outlines, or the decision's parts, draw as real boxes with
   // their lines even when the walk has not built them yet. Every other later part stays dashed.
   const selectionReveal =
      inBuildup && view.kind === "part"
         ? new Set([view.nodeId, ...(model.parts[view.nodeId]?.neighbours ?? [])])
         : inBuildup && view.kind === "decision"
           ? new Set(model.decisions.find((candidate) => candidate.decisionId === view.decisionId)?.litNodes ?? [])
           : null;
   const revealedParts = requirementRow && inBuildup ? new Set(requirementRow.component_ids) : null;
   const onScreen =
      revealedParts || selectionReveal
         ? new Set([...buildupVisible, ...(revealedParts ?? []), ...(selectionReveal ?? [])])
         : buildupVisible;

   const litState: LitState = requirementRow
      ? // While the What-if question is shown the walkthrough's step is invisible, so its lines are never drawn active
        // even for a requirement the reader selected (integrator, 8085333603); elsewhere the requirement inherits them.
        { lit: new Set(requirementRow.component_ids), near: new Set(), activeEdges: whatifQuestion ? new Set<string>() : baseLitState.activeEdges }
      : inBuildup
        ? view.kind === "step"
          ? { lit: buildupNew, near: new Set(), activeEdges: new Set<string>() }
          : baseLitState
        : whatifQuestion
          ? { lit: new Set(question.badgeNodeIds), near: new Set(), activeEdges: new Set<string>() }
          : baseLitState;
   const isCore = view.kind === "core";
   const showChips = view.kind === "step" || view.kind === "part";
   const chips = inBuildup ? [] : view.kind === "part" ? (model.parts[view.nodeId]?.chips ?? []) : view.kind === "step" && effectiveMode !== "whatif" ? (activeSteps[view.index]?.chips ?? []) : [];
   const step = view.kind === "step" ? activeSteps[view.index] : null;
   const currentIndex = view.kind === "step" ? view.index : 0;
   // Drill tags (§6c item 2): the current step's non-normal node states, shown only in the step view of
   // a drill or recovery walkthrough.
   const stateTags = !inBuildup && view.kind === "step" && effectiveMode !== "whatif" ? (step?.stateTags ?? []) : [];
   const tagByNode = new Map(stateTags.map((tag) => [tag.nodeId, tag]));

   // Item 7: scale = clamp(0.8, (frame width − 22) / (layout width + 24), 1), written as pure CSS —
   // the frame width is `min(1440px, 100cqi − 64px − reserve)` in the reading cell, a container expression,
   // so the first paint needs no measurement.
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
      // Fit means the whole drawing visible, in both directions: height 100% with the viewBox's default
      // xMidYMid-meet scaling letterboxes instead of distorting, so tall multi-row drawings fit a short
      // landscape screen instead of overflowing it (Devin Review on e7572ed).
      const height = inDialog ? (zoomScale === "fit" ? "100%" : `${model.height * zoomScale}px`) : svgHeight;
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
               // The build-up lane draws a line once both its ends stand in the design (RD-1 §4): a dashed
               // placeholder never carries a line. The new connections of the step are the text list's own.
               if (inBuildup && view.kind !== "all" && (!onScreen.has(edge.source) || !onScreen.has(edge.target))) return null;
               const d = edgePathD(edge);
               // A line the build-up lane draws is a built line and carries the all-parts look — arrowheads
               // and the full stroke — because direction must read while the design is being assembled
               // (design review of b59c826). The faint, headless look stays the walkthrough's own.
               const builtLine = inBuildup && view.kind !== "all";
               const arrowed = active || view.kind === "all" || builtLine;
               const stroke = active ? "var(--track-mark, var(--muted-foreground))" : view.kind === "all" || builtLine ? "var(--flow-line)" : "var(--flow-line-inactive)";
               return (
                  <g key={edge.edgeId} aria-hidden="true">
                     <path
                        d={d}
                        style={{ fill: "none", stroke, strokeWidth: active ? 2.25 : 1.25, strokeDasharray: edge.control ? "5 4" : undefined, strokeLinecap: "round" }}
                     />
                     {arrowed ? <path d={chevronPath(edge.points[edge.points.length - 1], endDirection(edge.points))} style={{ fill: "none", stroke, strokeWidth: active ? 2.25 : 1.25, strokeLinecap: "round" }} /> : null}
                     {arrowed && edge.twoWay ? (
                        // The return arrow's tip sits at the line's start and must point BACK into the source —
                        // the reverse of the direction of travel (Devin Review on e7572ed: both arrowheads faced
                        // the same way, and the source box can cover a same-facing chevron, hiding the return).
                        <path
                           d={chevronPath(edge.points[0], returnDirection(edge.points))}
                           style={{ fill: "none", stroke, strokeWidth: active ? 2.25 : 1.25, strokeLinecap: "round" }}
                        />
                     ) : null}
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
               // RD-1 §4 box states in the build-up lane: parts still to come keep their space with a dashed
               // outline and no text, aria-hidden and unreachable; parts added in this step carry the small
               // 'new' pill and read it aloud; earlier parts are the normal look. The all view shows every part.
               const later = inBuildup && view.kind !== "all" && !onScreen.has(box.nodeId);
               const isNew = inBuildup && buildupNew.has(box.nodeId);
               if (later) {
                  return (
                     <g key={box.nodeId} aria-hidden="true" data-flow-box-placeholder="">
                        <path d={shapePath} style={{ fill: "none", stroke: "var(--flow-line-inactive)", strokeDasharray: "5 4" }} strokeWidth={1.25} />
                     </g>
                  );
               }
               return (
                  <g
                     key={isNew && view.kind === "step" ? `stepnew-${view.index}-${box.nodeId}` : box.nodeId}
                     role="button"
                     tabIndex={0}
                     aria-pressed={pressed}
                     aria-label={`${box.label}${tagByNode.has(box.nodeId) ? `, ${tagByNode.get(box.nodeId)!.text}` : ""}${isNew ? ", new" : ""}`}
                     data-flow-box=""
                     data-flow-node={box.nodeId}
                     {...(isNew ? { "data-flow-step-new": "" } : {})}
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
                           fill: tagByNode.get(box.nodeId)?.state === "unavailable" && on ? "color-mix(in srgb, var(--destructive) 12%, var(--surface))" : on ? "var(--track-tint, var(--surface))" : "var(--surface)",
                           stroke:
                              tagByNode.get(box.nodeId)?.state === "unavailable"
                                 ? "var(--flow-focus-stroke, var(--destructive))"
                                 : on || near
                                   ? "var(--flow-focus-stroke, var(--track-mark, var(--muted-foreground)))"
                                   : view.kind === "all"
                                     ? "var(--flow-focus-stroke, var(--flow-box-outline))"
                                     : "var(--flow-focus-stroke, var(--flow-box-outline-off))",
                           strokeDasharray: tagByNode.get(box.nodeId)?.state === "unavailable" ? "5 4" : box.kind === "actor" || box.kind === "outside" ? "5 4" : undefined,
                        }}
                        // stroke-width as a presentation attribute, never inline: inline beats the
                        // [data-flow-box]:focus-visible stroke-width 3 rule and keyboard focus stayed invisible
                        // (Devin Review on e7572ed). A presentation attribute loses to that rule exactly when
                        // focus lands. The colour reads through --flow-focus-stroke for the same reason —
                        // attributes cannot resolve var(), but a var() consumed in inline style resolves
                        // from the element's computed custom properties, which the focus rule overrides
                        // with the ring colour so focus differs from "lit" (integrator review of 0d06b24).
                        strokeWidth={tagByNode.get(box.nodeId)?.state === "unavailable" ? 2 : on ? 2 : near ? 1.5 : 1.25}
                     />
                     {isNew ? (
                        <g aria-hidden="true" data-flow-new-pill="">
                           {(() => {
                              const pillWidth = 44;
                              const cx = box.x + box.width / 2;
                              return (
                                 <>
                                    <rect x={cx - pillWidth / 2} y={box.y - 10} width={pillWidth} height={20} rx={10} style={{ fill: "var(--track-mark, var(--muted-foreground))", stroke: "var(--track-mark, var(--muted-foreground))", strokeWidth: 1 }} />
                                    <text x={cx} y={box.y + 4} textAnchor="middle" style={{ fontSize: 11.5, fontWeight: 700, fill: "var(--surface)", fontFamily: "inherit" }}>
                                       new
                                    </text>
                                 </>
                              );
                           })()}
                        </g>
                     ) : null}
                     {tagByNode.has(box.nodeId) ? (
                        <g aria-hidden="true">
                           {(() => {
                              const tag = tagByNode.get(box.nodeId)!;
                              const tagWidth = Math.max(44, tag.text.length * 7 + 16);
                              const cx = box.x + box.width / 2;
                              const color = tagColorFor(tag.state);
                              return (
                                 <>
                                    <rect
                                       x={cx - tagWidth / 2}
                                       y={box.y - 10}
                                       width={tagWidth}
                                       height={20}
                                       rx={10}
                                       style={{ fill: "var(--surface)", stroke: color, strokeWidth: 1.5 }}
                                    />
                                    <text
                                       x={cx}
                                       y={box.y + 4}
                                       textAnchor="middle"
                                       style={{ fontSize: 11.5, fontWeight: 700, fill: color, fontFamily: "inherit" }}
                                    >
                                       {tag.text}
                                    </text>
                                 </>
                              );
                           })()}
                        </g>
                     ) : null}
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
                           // A capped line is held to its room exactly: the label never re-wraps when the
                           // node lights, and weight-600 glyphs advance wider than the weight-500 geometry,
                           // so an uncapped bold line would cross the outline. The cap compresses the line
                           // by a few percent at most; uncapped lines carry no attribute and render untouched.
                           <tspan key={index} x={box.x + box.width / 2} dy={index === 0 ? 0 : 17} {...(box.labelLineCaps[index] != null ? { textLength: box.labelLineCaps[index], lengthAdjust: "spacingAndGlyphs" as const } : {})}>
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
      if (effectiveMode === "whatif" && question && view.kind === "step") {
         const count = litState.lit.size;
         return { sentence: count > 0 ? `The ${count} ${count === 1 ? "part" : "parts"} this question touches` : "No part in particular — the question moves the whole design", ids: [...litState.lit] };
      }
      if (inBuildup && revealedParts) {
         const count = revealedParts.size;
         return { sentence: count === 1 ? "The 1 part this requirement names" : `The ${count} parts this requirement names`, ids: [...revealedParts] };
      }
      // The all case returned above, so every build-up view reaching here is a kept-step view.
      if (inBuildup && buildupStep) {
         // RD-1 §4 phone below 640 px: '{v} of {N} parts so far, {a} new' and the ordered list of the parts
         // shown so far, the ones added in this step marked 'new' in the list itself.
         return { sentence: `${buildupVisible.size} of ${model.nodeCount} parts so far, ${buildupNew.size} new`, ids: [...buildupVisible] };
      }
      return { sentence: `${litState.lit.size} of ${model.nodeCount} parts in this step`, ids: [...litState.lit] };
   })();
   useLayoutEffect(() => {
      if (!fullscreen) return;
      const container = dialogScrollRef.current;
      if (!container) return;
      const lit = Array.from(container.querySelectorAll("[data-flow-box][data-lit]")) as HTMLElement[];
      if (lit.length === 0) return;
      const area = container.getBoundingClientRect();
      const boxes = lit.map((el) => ({ rect: el.getBoundingClientRect(), nodeId: el.getAttribute("data-flow-node") ?? "" }));
      const left = Math.min(...boxes.map((box) => box.rect.left));
      const right = Math.max(...boxes.map((box) => box.rect.right));
      const top = Math.min(...boxes.map((box) => box.rect.top));
      const bottom = Math.max(...boxes.map((box) => box.rect.bottom));
      const fits = right - left <= area.width && bottom - top <= area.height;
      // The axes swap only where the rotation genuinely paints: the sideways attribute alone is not the
      // rotation — in real landscape the media query drops it out even while the attribute is set, so
      // swapping there unscrolls correct positions (Devin Review on a7514bb).
      const sideways = rotateMode === "sideways" && window.matchMedia("(orientation: portrait)").matches;
      let dvx: number;
      let dvy: number;
      if (fits) {
         dvx = (left + right) / 2 - (area.left + area.right) / 2;
         dvy = (top + bottom) / 2 - (area.top + area.bottom) / 2;
      } else {
         // The first lit part on the main path, in flow order — never merely the leftmost lit box (the
         // design pin of 8095571141). Main-path order comes from the model's chain walk; a lit part off
         // the chain never leads the scroll while a main-path part is lit.
         const orderIndex = new Map(model.mainPathNodes.map((nodeId, index) => [nodeId, index]));
         const mainLit = boxes.filter((box) => orderIndex.has(box.nodeId));
         const first = (mainLit.length > 0 ? mainLit : boxes).sort((a, b) => {
            const ao = orderIndex.get(a.nodeId);
            const bo = orderIndex.get(b.nodeId);
            if (ao !== undefined && bo !== undefined) return ao - bo;
            return a.rect.left - b.rect.left || a.rect.top - b.rect.top;
         })[0].rect;
         if (sideways) {
            // In the quarter-turned view the reader's top left is the visual top RIGHT — the box's right
            // edge goes to the area's right edge, its top to the area's top (integrator review of 0d06b24).
            dvx = first.right - (area.right - 8);
            dvy = first.top - area.top - 8;
         } else {
            dvx = first.left - area.left - 8;
            dvy = first.top - area.top - 8;
         }
      }
      // rotate(90deg) clockwise maps a content shift (x, y) to the visual shift (-y, x): scrolling left
      // by +s moves content up visually, scrolling top by +s moves it right. The correction inverts the
      // measured visual delta through that map (integrator review of 0d06b24 — measured both directions
      // in a turned 380 x 800 box).
      if (sideways) {
         container.scrollLeft += dvy;
         container.scrollTop += -dvx;
      } else {
         container.scrollLeft += dvx;
         container.scrollTop += dvy;
      }
   }, [fullscreen, view, zoom, mode, model.mainPathNodes, rotateMode, orientationTurn]);

   // The correction re-runs when the box changes size — a rotation, the sideways layout landing after
   // the asynchronous lock answer, a window resize — through a ResizeObserver on the scroll container
   // (integrator order of 8097930198). Scrolling never resizes the container, so a reader scrolling by
   // hand is never corrected back.
   useEffect(() => {
      if (!fullscreen) return;
      const container = dialogScrollRef.current;
      if (!container || typeof ResizeObserver !== "function") return;
      const reshaper = new ResizeObserver(() => setOrientationTurn((turn) => turn + 1));
      reshaper.observe(container);
      return () => reshaper.disconnect();
   }, [fullscreen]);

   // The practice card steps aside while a broad frame is on screen. Broad is the container query's own
   // result now — the server writes the breakpoint of "the full width + 46 does not fit the space really
   // beside the card" into the drawing's style block and the query sets --flow-broad on the root (owner rule
   // of 26 December, the integrator ruling on frontend#253) — so this effect, the frame width, the centre
   // correction and the first-paint hiding all follow the one answer, and a resize can change it. The effect
   // only ever reveals the card: when every broad frame has left the viewport, while full screen is open,
   // or while focus is inside the card.
   const broadNow = (el: Element | null | undefined) => (el ? getComputedStyle(el).getPropertyValue("--flow-broad").trim() === "1" : false);
   useLayoutEffect(() => {
      const root = rootRef.current;
      const grid = root?.closest("[data-practice-grid]");
      if (!root || !grid || !broadNow(root)) return;
      // The overlap geometry belongs to the drawing frame alone: everything else in the block (headers,
      // step text, decisions) renders centered at the reading measure, clear of the rail (Devin Review on
      // e7572ed — tracking the whole root kept the card hidden past the drawing).
      const rect = (frameScrollRef.current ?? root).getBoundingClientRect();
      const onScreen = rect.bottom > 0 && rect.top < window.innerHeight && rect.right > 0 && rect.left < window.innerWidth;
      if (onScreen) {
         grid.removeAttribute("data-flow-card-visible");
         grid.setAttribute("data-flow-card-hidden", "");
      } else {
         grid.setAttribute("data-flow-card-visible", "");
         grid.removeAttribute("data-flow-card-hidden");
      }
   }, []);
   useEffect(() => {
      const root = rootRef.current;
      const grid = root?.closest("[data-practice-grid]");
      const rail = grid?.querySelector("[data-practice-rail]") as HTMLElement | null | undefined;
      if (!root || !grid || !rail) return;
      let fsActive = false;
      let focusInside = false;
      const broadRoots = () => Array.from(grid.querySelectorAll("[data-flow-root]")).filter((candidate) => broadNow(candidate));
      const anyBroadOnScreen = () =>
         broadRoots().some((candidate) => {
            const frame = candidate.querySelector("[data-flow-frame]");
            return frame ? broadOnScreen.get(frame) === true : false;
         });
      const update = () => {
         if (broadRoots().length === 0) {
            // A resize can take every drawing back under the line: nothing may stay hidden then.
            if (grid.hasAttribute("data-flow-card-hidden")) {
               grid.setAttribute("data-flow-card-visible", "");
               grid.removeAttribute("data-flow-card-hidden");
               rail.inert = false;
            }
            return;
         }
         const show = !anyBroadOnScreen() || fsActive || focusInside;
         if (show) {
            grid.setAttribute("data-flow-card-visible", "");
            grid.removeAttribute("data-flow-card-hidden");
            rail.inert = false;
         } else {
            grid.removeAttribute("data-flow-card-visible");
            grid.setAttribute("data-flow-card-hidden", "");
         }
         // Inert is decided deterministically on the stylesheet's own conditions — never on the hidden
         // state alone, which is width-agnostic: the hide rule lives inside (min-width: 1024px), and the
         // collapse band (1024–1279 with the sidebar open) keeps the card visible by exception, so inert
         // must not land in either place (integrator P2 of the practice-card review). Reading the same
         // inputs the media rules read also repairs a resize or a sidebar fold while the frame is up, and
         // never races the visibility transition the way a computed-style read did.
         const sheetHides = () => {
            if (!window.matchMedia("(min-width: 1024px)").matches) return false;
            if (window.matchMedia("(max-width: 1279.98px)").matches) {
               const reader = grid.closest("[data-reader]");
               const state = reader?.getAttribute("data-reader-sidebar-state");
               if (state === "open") return false;
               if (state === "auto" && document.documentElement.getAttribute("data-reader-sidebar-override") === "open") return false;
            }
            return true;
         };
         rail.inert = !show && sheetHides();
      };
      const onResize = () => update();
      window.addEventListener("resize", onResize);
      const gridReshape = new ResizeObserver(() => update());
      gridReshape.observe(grid);
      const readerEl = grid.closest("[data-reader]");
      const sidebarWatch = readerEl
         ? new MutationObserver((records) => {
              if (records.some((record) => record.attributeName === "data-reader-sidebar-state")) update();
           })
         : null;
      if (readerEl) sidebarWatch?.observe(readerEl, { attributes: true, attributeFilter: ["data-reader-sidebar-state"] });
      const observer = new IntersectionObserver((entries) => {
         for (const entry of entries) broadOnScreen.set(entry.target, entry.isIntersecting);
         // The observer has taken over: the pre-paint guess is stale from here on.
         delete document.documentElement.dataset.flowPrehide;
         update();
      });
      // The frame, not the root: the text sections never overlap the rail, so they must not keep the card
      // hidden once the drawing itself has left the viewport.
      const frame = frameScrollRef.current ?? root;
      observer.observe(frame);
      const onFs = () => {
         fsActive = Boolean(document.fullscreenElement);
         update();
      };
      const onFocusIn = () => {
         focusInside = true;
         update();
      };
      const onFocusOut = (event: FocusEvent) => {
         focusInside = rail.contains(event.relatedTarget as Node | null);
         update();
      };
      document.addEventListener("fullscreenchange", onFs);
      rail.addEventListener("focusin", onFocusIn);
      rail.addEventListener("focusout", onFocusOut);
      return () => {
         observer.disconnect();
         gridReshape.disconnect();
         sidebarWatch?.disconnect();
         document.removeEventListener("fullscreenchange", onFs);
         rail.removeEventListener("focusin", onFocusIn);
         rail.removeEventListener("focusout", onFocusOut);
         window.removeEventListener("resize", onResize);
         broadOnScreen.delete(frame);
         delete document.documentElement.dataset.flowPrehide;
         // Recompute rather than force-show: another broad frame may still be on screen. And when the
         // reader changes the page the whole grid unmounts with this effect, so nothing survives (point 4).
         if (grid.isConnected) update();
      };
   }, []);

   const litPartsList = (
      <div data-flow-narrow="">
         <p className="text-body-sm text-muted-foreground">{narrowEntries.sentence}</p>
         <ol className="mt-2 list-decimal space-y-1 pl-7">
            {narrowEntries.ids.map((nodeId) => (
               <li key={nodeId} className="text-body-sm font-medium" style={{ color: "var(--track-ink, var(--foreground))" }}>
                  {model.parts[nodeId]?.name ?? nodeId}
                  {inBuildup && buildupNew.has(nodeId) ? <span className="text-muted-foreground"> — new</span> : null}
                  {tagByNode.has(nodeId) ? <span style={{ color: tagColorFor(tagByNode.get(nodeId)!.state) }}> — {tagByNode.get(nodeId)!.text}</span> : null}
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
         data-flow-lane={lane}
         onKeyDown={onKeyDown}
         style={{ outline: "none" }}
      >
         {/* The view switch (RD-1 §4): 'Build it up' and 'Follow a request', only when the scene carries a
             requirement_map — without one today's diagram is unchanged. Not stored; the layout never moves. */}
         {buildup ? (
            <div className="mx-auto mb-3 max-w-reading" data-flow-lanes="">
               <div role="group" aria-label="Follow the design" className="inline-flex max-w-full overflow-x-auto overflow-y-hidden rounded-md border border-border">
                  <button
                     type="button"
                     aria-pressed={lane === "buildup"}
                     onClick={() => {
                        setPlaying(false);
                        setLane("buildup");
                        setView({ kind: "step", index: 0 });
                     }}
                     className={`h-11 px-4 text-body-sm font-medium ${lane === "buildup" ? "bg-accent shadow-sm" : "hover:bg-muted"}`}
                  >
                     Build it up
                  </button>
                  <button
                     type="button"
                     aria-pressed={lane === "request"}
                     onClick={() => {
                        setPlaying(false);
                        setLane("request");
                        setView(activeSteps.length > 0 ? { kind: "step", index: 0 } : { kind: "all" });
                     }}
                     className={`h-11 px-4 text-body-sm font-medium ${lane === "request" ? "bg-accent shadow-sm" : "hover:bg-muted"}`}
                  >
                     Follow a request
                  </button>
               </div>
            </div>
         ) : null}

         {/* The extras switch (§6c item 1): one connected segmented control above the step header, in the
             fixed order, each choice present only when something is behind it. With one or zero choices
             there is nothing to switch and the control does not render. The extras belong to the request
             lane's walkthroughs — the build-up lane hides them. */}
         {(() => {
            if (inBuildup) return null;
            const choices: { key: "how" | "breaks" | "whatif"; label: string }[] = [];
            if (model.howItWorks.length > 0) choices.push({ key: "how", label: "How it works" });
            if (model.breaks.length > 0) choices.push({ key: "breaks", label: "When something breaks" });
            if (model.whatIf) choices.push({ key: "whatif", label: "What if…" });
            if (choices.length < 2) return null;
            const items: { key: string; label: string; active: boolean; select: () => void }[] =
               mode === "whatif"
                  ? (model.whatIf?.questions ?? []).map((candidate, index) => ({
                       key: `${candidate.parameterId}:${candidate.stopId}`,
                       label: candidate.question,
                       active: index === questionIndex,
                       select: () => {
                          setPlaying(false);
                          setQuestionIndex(index);
                          setView({ kind: "step", index: 0 });
                       },
                    }))
                  : scenarioPool.map((candidate) => ({
                       key: candidate.scenarioId,
                       label: candidate.title,
                       active: activeScenario?.scenarioId === candidate.scenarioId,
                       select: () => {
                          setPlaying(false);
                          setScenarioId(candidate.scenarioId);
                          setView({ kind: "step", index: 0 });
                       },
                    }));
            return (
               <div className="mx-auto mb-3 max-w-reading" data-flow-extras="">
                  <div role="group" aria-label="Diagram views" className="inline-flex max-w-full overflow-x-auto overflow-y-hidden rounded-md border border-border">
                     {choices.map((choice) => (
                        <button
                           key={choice.key}
                           type="button"
                           aria-pressed={mode === choice.key}
                           onClick={() => {
                              setPlaying(false);
                              setMode(choice.key);
                              setView({ kind: "step", index: 0 });
                           }}
                           className={`h-11 px-4 text-body-sm font-medium ${mode === choice.key ? "bg-accent shadow-sm" : "hover:bg-muted"}`}
                        >
                           {choice.label}
                        </button>
                     ))}
                  </div>
                  {items.length > 0 ? (
                     <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label={mode === "whatif" ? "Questions" : "Scenarios"}>
                        {items.map((item) => (
                           <button
                              key={item.key}
                              type="button"
                              aria-pressed={item.active}
                              onClick={item.select}
                              className={`min-h-11 rounded-md border border-border px-3 py-2 text-left text-body-sm font-medium ${item.active ? "bg-accent" : "hover:bg-muted"}`}
                           >
                              {item.label}
                           </button>
                        ))}
                     </div>
                  ) : null}
               </div>
            );
         })()}

         {/* Header: kicker, title and body in a polite live region (item 4). The build-up lane adds the
             announcement's exact phrasing — 'Step 3 of 9, FR-3 Tenant fairness, 2 parts added' (RD-1 §4). */}
         <div aria-live="polite" className="mx-auto max-w-reading">
            {buildupStep && view.kind === "step" ? (
               <p className="sr-only">{`Step ${view.index + 1} of ${buildup!.steps.length}, ${buildupStep.requirementId ? `${buildupStep.requirementId} ` : ""}${buildupStep.title}, ${buildupStep.newNodeIds.length} ${buildupStep.newNodeIds.length === 1 ? "part" : "parts"} added`}</p>
            ) : null}
            <p className="text-label text-muted-foreground">{header.kicker}</p>
            <h4 className="mt-1 text-heading font-semibold text-pretty">{header.title}</h4>
            {mode === "whatif" && question && view.kind === "step" && question.description ? (
               <p className="mt-1 text-supporting text-muted-foreground" data-flow-whatif-description="">{question.description}</p>
            ) : null}
            <p className="mt-2 text-body text-muted-foreground">{header.body}</p>
            {view.kind === "step" && buildupStep?.traceNote ? (
               <p className="mt-2 text-body-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">From the author&rsquo;s trace note:</span> {buildupStep.traceNote}
               </p>
            ) : null}
         </div>

         {/* The what-if answer (§6c item 3), directly under the header with no reserved gap: the increases
             deltas in the worse group and the decreases in the better one — direction decides, never the
             words — then the two closed details. The arrows are decorative. */}
         {mode === "whatif" && question && view.kind === "step" ? (
            <div className="mx-auto mt-3 max-w-reading" data-flow-whatif-answer="">
               {question.worse.length > 0 ? (
                  <div className="mt-1">
                     <p className="text-label text-muted-foreground">Gets worse</p>
                     <ul className="mt-1 space-y-1">
                        {question.worse.map((delta, index) => (
                           <li key={index} className="text-body-sm">
                              <span aria-hidden="true" style={{ color: "var(--destructive)" }}>↑ </span>
                              {delta.label}
                              {delta.magnitude ? ` (${delta.magnitude})` : ""}
                           </li>
                        ))}
                     </ul>
                  </div>
               ) : null}
               {question.better.length > 0 ? (
                  <div className="mt-2">
                     <p className="text-label text-muted-foreground">Gets better</p>
                     <ul className="mt-1 space-y-1">
                        {question.better.map((delta, index) => (
                           <li key={index} className="text-body-sm">
                              <span aria-hidden="true" style={{ color: "var(--flow-tag-recovering)" }}>↓ </span>
                              {delta.label}
                              {delta.magnitude ? ` (${delta.magnitude})` : ""}
                           </li>
                        ))}
                     </ul>
                  </div>
               ) : null}
               {question.flatLabels.length > 0 ? (
                  <details className="mt-2">
                     <summary className="min-h-11 cursor-pointer text-body-sm font-medium">No change for the other {question.flatLabels.length}</summary>
                     <ul className="mt-1 space-y-1">
                        {question.flatLabels.map((label, index) => (
                           <li key={index} className="text-body-sm text-muted-foreground">{label}</li>
                        ))}
                     </ul>
                  </details>
               ) : null}
               <details key={`${question.parameterId}:${question.stopId}`} className="mt-2" open={question.worse.length === 0 && question.better.length === 0 && question.flatLabels.length === 0 ? true : undefined}>
                  <summary className="min-h-11 cursor-pointer text-body-sm font-medium">Read the full answer</summary>
                  <p className="mt-1 text-body-sm text-muted-foreground">{question.outcome}</p>
               </details>
            </div>
         ) : null}

         {/* The prediction box (RD-1 §4 [PREDICTION]): between header and diagram at reading width. Asking
             about the step after the one on screen; 'Show step k' reveals it with the words kept above that
             step's new connections, 'Skip' moves on without them. Nothing is scored, nothing leaves the page. */}
         {(() => {
            if (!inBuildup || view.kind !== "step") return null;
            const nextIndex = view.index + 1;
            const next = buildup!.steps[nextIndex];
            return (
               <>
                  {next && predictOn && !predictions[nextIndex] && !predictSkips[nextIndex] ? (
                     <div className="mx-auto mt-4 max-w-reading rounded-md border border-border p-4" data-flow-predict="">
                        <p className="m-0 text-body-sm">
                           <span className="font-semibold">
                              Next: {next.requirementId ? `${next.requirementId}, ` : ""}
                              {next.title}.
                           </span>{" "}
                           {next.sentence.split(/(?<=[.!?])\s/)[0] ?? ""} What would you add to the picture?
                        </p>
                        <textarea
                           rows={3}
                           value={predictDraft}
                           onChange={(event) => setPredictDraft(event.target.value)}
                           aria-label="What would you add to the picture"
                           className="mt-2 w-full rounded-md border border-border bg-transparent px-3 py-2 text-body-sm"
                        />
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                           <button
                              type="button"
                              onClick={() => {
                                 if (predictDraft.trim()) setPredictions((current) => ({ ...current, [nextIndex]: predictDraft.trim() }));
                                 else setPredictSkips((current) => ({ ...current, [nextIndex]: true }));
                                 setPredictDraft("");
                                 goStep(nextIndex);
                              }}
                              className="min-h-11 rounded-md border border-border bg-accent px-4 text-body-sm font-medium"
                           >
                              Show step {nextIndex + 1}
                           </button>
                           <button
                              type="button"
                              onClick={() => {
                                 setPredictSkips((current) => ({ ...current, [nextIndex]: true }));
                                 setPredictDraft("");
                                 goStep(nextIndex);
                              }}
                              className="min-h-11 rounded-md px-4 text-body-sm font-medium hover:bg-muted"
                           >
                              Skip
                           </button>
                        </div>
                     </div>
                  ) : null}
                  <div className="mx-auto mt-4 flex max-w-reading items-center gap-2">
                     <button type="button" role="switch" aria-checked={predictOn} onClick={togglePredict} className="flex min-h-11 items-center gap-2 text-body-sm text-muted-foreground">
                        {/* The state is visible, never colour alone: the thumb's place carries it, exactly as
                            a native switch does, and the track only follows (design review of b59c826). The
                            thumb moves with a transform only, and only where motion is allowed. */}
                        <span aria-hidden="true" className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full border px-0.5 transition-colors ${predictOn ? "border-primary bg-primary" : "border-border bg-muted"}`}>
                           <span className={`h-3.5 w-3.5 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${predictOn ? "translate-x-4" : "translate-x-0"}`} />
                        </span>
                        Ask me to predict before each step
                     </button>
                  </div>
               </>
            );
         })()}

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
            {stepCount > 0 && effectiveMode !== "whatif" ? (
            <>
            <div className="flex items-center gap-1" role="group" aria-label="Steps">
               {(inBuildup ? buildup!.steps : activeSteps).map((stepEntry, index) => (
                  <button
                     key={inBuildup ? `buildup-${index}` : (stepEntry as { stepId: string }).stepId}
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
            <button ref={fullscreenButtonRef} type="button" className="h-11 rounded-md px-3 text-body-sm font-medium hover:bg-muted" onClick={openFullscreen}>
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
            {narrowFallback ? null : <span data-flow-select-hint="">Select any part to see what it does.</span>}
         </div>

         {/* What moves in this step (item 8): closed by default, one row per distinct pair. In the build-up
             lane the rows are the derivation's new connections, written 'A to B' with the node labels (RD-1 §4). */}
         {inBuildup && view.kind === "step" && predictions[view.index] ? (
            <figure className="mx-auto mt-4 max-w-reading border-l-2 pl-3" style={{ borderColor: "var(--track-mark, var(--border))" }} data-flow-prediction-yours="">
               <figcaption className="text-label text-muted-foreground">Your prediction</figcaption>
               <p className="mt-1 whitespace-pre-wrap text-body-sm">{predictions[view.index]}</p>
            </figure>
         ) : null}
         {inBuildup && buildupStep && buildupStep.connections.length > 0 ? (
            <details data-rise-fade="" className="mt-4" data-flow-what-moves="">
               <summary className="min-h-11 cursor-pointer text-body-sm font-medium">What moves in this step ({buildupStep.connections.length})</summary>
               <ul className="mt-2 space-y-2">
                  {buildupStep.connections.map((connection, index) => (
                     <li key={index} className="pl-3" style={{ borderLeft: "3px solid var(--track-mark, var(--muted-foreground))" }}>
                        <span className="text-body-sm font-semibold">
                           {connection.from} to {connection.to}
                        </span>
                        {connection.label ? <span className="block text-body-sm text-muted-foreground">{connection.label}</span> : null}
                     </li>
                  ))}
               </ul>
            </details>
         ) : null}
         {!inBuildup && mode !== "whatif" && step && step.whatMoves.length > 0 ? (
            <details data-rise-fade="" className="mt-4" data-flow-what-moves="">
               <summary className="min-h-11 cursor-pointer text-body-sm font-medium">What moves in this step ({step.whatMoves.length})</summary>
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

         {/* Decisions in this design (VT-1 P9, specs#479 comment 8106979735): one card per decision
             that carries a comparison, the depth switch above the first card and after the last one.
             The question keeps the decision-pin behaviour, so the decisions appear once on the page. */}
         {(() => {
            const cards = decisionCards as (typeof model.decisions[number] & { comparison: NonNullable<typeof model.decisions[number]["comparison"]> })[];
            // A decision without a comparison earns no card (the approved demo joins on decision_id);
            // it keeps the former plain pin button so the decision view stays reachable.
            const pinsOnly = model.decisions.filter((decision) => decision.comparison === null);
            if (cards.length === 0 && pinsOnly.length === 0) return null;
            const visibleCount = Math.min(cards.length, decisionTierCount(decisionTier));
            const visibleCards = cards.slice(0, visibleCount);
            const hiddenCount = cards.length - visibleCount;
            const switchNeeded = cards.length > 1;
            return (
               <div className="mt-6" data-flow-decisions="" ref={decisionsBlockRef}>
                  <h4 className="text-body-sm font-semibold">Decisions in this design</h4>
                  {switchNeeded ? (
                     <div className="mt-2">
                        <DecisionTierSwitch tier={decisionTier} onPick={pickDecisionTier} position="top" />
                     </div>
                  ) : null}
                  <div className="mt-3 grid gap-3">
                     {visibleCards.map((decision) => (
                        <div key={decision.decisionId} className="rounded-md border border-border p-3" data-decision-card="">
                           <button
                              type="button"
                              aria-pressed={view.kind === "decision" && view.decisionId === decision.decisionId}
                              onClick={() => selectDecision(decision.decisionId)}
                              className="min-h-11 w-full rounded-md px-1 py-2 text-left text-body-sm font-medium hover:bg-muted"
                           >
                              {decision.title}
                           </button>
                           <div className="mt-1 grid gap-3 min-[640px]:grid-cols-2">
                              <div>
                                 <p className="text-body-sm font-semibold" data-decision-used-here="">Used here</p>
                                 <p className="mt-1 text-body-sm">{decision.comparison.chosen}</p>
                                 <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-2 text-body-sm">
                                    <dt className="font-semibold">Serves</dt>
                                    <dd className="text-muted-foreground">{decision.comparison.serves}</dd>
                                    <dt className="font-semibold">Costs</dt>
                                    <dd className="text-muted-foreground">{decision.comparison.costs}</dd>
                                 </dl>
                              </div>
                              <div>
                                 <p className="text-body-sm font-semibold">The other option</p>
                                 <p className="mt-1 text-body-sm">{decision.comparison.alternative}</p>
                                 <dl className="mt-2 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-2 text-body-sm">
                                    <dt className="font-semibold">Pick it when</dt>
                                    <dd className="text-muted-foreground">{decision.comparison.betterWhen}</dd>
                                 </dl>
                              </div>
                           </div>
                        </div>
                     ))}
                  </div>
                  {switchNeeded ? (
                     <div className="mt-3">
                        <DecisionTierSwitch tier={decisionTier} onPick={pickDecisionTier} position="bottom" switchRef={bottomTierSwitchRef} markKeyboardIntent={() => { keyboardTierPick.current = true; }} />
                     </div>
                  ) : null}
                  {/* The count line sits under the bottom switch, never between the cards and it: picking
                      more then inserts the new cards exactly where the switch was — the place-keeping of
                      the approval is exact, not approximate. */}
                  {hiddenCount > 0 ? (
                     <p className="mt-3 text-body-sm text-muted-foreground" data-decision-hidden-count="">
                        {hiddenCount} more decision{hiddenCount === 1 ? "" : "s"}. Choose {decisionTier === "essentials" ? "Standard or All" : "All"}, here or at the top.
                     </p>
                  ) : null}
                  {pinsOnly.length > 0 ? (
                     <div className="mt-3 grid gap-2 min-[900px]:grid-cols-2">
                        {pinsOnly.map((decision) => (
                           <button
                              key={decision.decisionId}
                              type="button"
                              aria-pressed={view.kind === "decision" && view.decisionId === decision.decisionId}
                              onClick={() => selectDecision(decision.decisionId)}
                              className="min-h-11 w-full rounded-md border border-border px-3 py-2 text-left text-body-sm font-medium hover:bg-muted"
                           >
                              {decision.title}
                           </button>
                        ))}
                     </div>
                  ) : null}
               </div>
            );
         })()}

         {/* The request lane's own ordered text (FE-3R §5), reusing the same disclosure as the build-up
             lane. It carries the served text-equivalent row for the selected normal-flow or drill step;
             What if already carries its own answer on screen, so the ordered walkthrough is print-only there. */}
         {!inBuildup && activeSteps.length > 0 ? (
            (() => {
               const requestText = (
                  <BuildupStepsDisclosure>
                     <ol role="list" className="m-0 list-none space-y-3 p-0">
                        {activeSteps.map((stepEntry) => {
                           const textBody = activeScenario?.textByStepId?.[stepEntry.stepId] ?? stepEntry.explanation;
                           return (
                              <li key={stepEntry.stepId} role="listitem" className="text-body-sm">
                                 <span className="font-semibold">{stepEntry.title}.</span> <span className="text-muted-foreground">{textBody}</span>
                              </li>
                           );
                        })}
                     </ol>
                  </BuildupStepsDisclosure>
               );
               // What if's own answer is the screen text for that mode; print still carries the complete
               // ordered walkthrough with the rest of the static page.
               return effectiveMode === "whatif" ? <div data-flow-print-request-text="">{requestText}</div> : requestText;
            })()
         ) : null}

         {/* Full screen (item 5): zoom from 50 % to 200 % in 25 % steps plus Fit; focus starts on Close. */}
         {fullscreen && portalHost ? createPortal(
            <div
               role="dialog"
               aria-modal="true"
               aria-label={header.title}
               data-flow-dialog=""
               data-flow-sideways={rotateMode === "sideways" ? "" : undefined}
               className="fixed inset-0 z-50 flex flex-col bg-background"
               onKeyDown={(event) => {
                  if (event.key === "Escape") {
                     event.stopPropagation();
                     closeFullscreen();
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
                     <button ref={closeButtonRef} type="button" className="h-11 rounded-md px-3 text-body-sm font-medium hover:bg-muted" onClick={closeFullscreen}>
                        Close
                     </button>
                  </div>
               </div>
               <div ref={dialogScrollRef} className="flex-1 overflow-auto p-4">{diagramSvg(zoom, true)}</div>
            </div>,
            portalHost,
         ) : null}
      </div>
   );
}
