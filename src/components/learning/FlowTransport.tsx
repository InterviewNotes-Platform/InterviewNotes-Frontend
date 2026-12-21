"use client";

import { useCallback, useEffect, useState } from "react";
import type { Scenario, TextEquivalentRow } from "./sceneTypes";

/**
 * The walkthrough transport (approved FE-3R §5): Restart, Previous, Play/Pause, Next and "Step n of m", a polite
 * live caption naming the current step, and "Show steps as text" revealing the complete ordered list. Play is only
 * ever user-started, advances on a fixed cadence, and stops at the end. With reduced motion the state changes are
 * instant either way — there is no animation beyond the state change itself, so nothing needs suppressing.
 * Playback position is tab-local UI state, never sent to the server.
 */

const PLAY_INTERVAL_MS = 3200;

export type Walkthrough = ReturnType<typeof useWalkthrough>;

interface Props {
   scenario: Scenario;
   textRows: readonly TextEquivalentRow[];
   /** The owning card's walkthrough state; the canvas reflects the same step position. */
   walkthrough: Walkthrough;
   /** Cumulative state labels at the current position, e.g. "Beta admission: Taking traffic" — the canvas is a single
    * image to assistive technology, so its visible state text reaches screen readers only through the live caption. */
   stateLabels?: readonly string[];
}

export function useWalkthrough(scenario: Scenario | undefined): {
   stepIndex: number;
   playing: boolean;
   go: (index: number) => void;
   restart: () => void;
   pause: () => void;
   previous: () => void;
   next: () => void;
   togglePlay: () => void;
   reducedMotion: boolean;
} {
   const total = scenario?.steps.length ?? 0;
   const [stepIndex, setStepIndex] = useState(-1);
   const [playing, setPlaying] = useState(false);
   const reducedMotion = useReducedMotion();
   const clamp = useCallback((index: number) => Math.max(-1, Math.min(total - 1, index)), [total]);
   const go = useCallback((index: number) => { setStepIndex(clamp(index)); setPlaying(false); }, [clamp]);
   const restart = useCallback(() => { setStepIndex(-1); setPlaying(false); }, []);
   const pause = useCallback(() => setPlaying(false), []);
   const previous = useCallback(() => { setStepIndex((current) => clamp(current - 1)); setPlaying(false); }, [clamp]);
   const next = useCallback(() => {
      setStepIndex((current) => {
         if (current >= total - 1) { setPlaying(false); return current; }
         return clamp(current + 1);
      });
   }, [clamp, total]);
   const togglePlay = useCallback(() => {
      setPlaying((current) => {
         // Reaching for Play at the final step replays from the opening; Pause never moves the position.
         if (!current) setStepIndex((step) => (step >= total - 1 ? -1 : step));
         return !current;
      });
   }, [total]);
   useEffect(() => {
      if (!playing) return;
      const timer = window.setInterval(() => {
         setStepIndex((current) => {
            if (current >= total - 1) {
               setPlaying(false);
               return current;
            }
            // Showing the final step ends playback at once, so Pause never lingers over a finished walkthrough.
            if (current + 1 >= total - 1) setPlaying(false);
            return current + 1;
         });
      }, PLAY_INTERVAL_MS);
      return () => window.clearInterval(timer);
   }, [playing, total]);
   return { stepIndex, playing, go, restart, pause, previous, next, togglePlay, reducedMotion };
}

function useReducedMotion(): boolean {
   const [reduced, setReduced] = useState(false);
   useEffect(() => {
      if (typeof window.matchMedia !== "function") return;
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      const update = () => setReduced(query.matches);
      update();
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
   }, []);
   return reduced;
}

export function FlowTransport({ scenario, textRows, walkthrough, stateLabels = [] }: Props) {
   const total = scenario.steps.length;
   const [showText, setShowText] = useState(false);
   const { stepIndex } = walkthrough;
   const current = stepIndex >= 0 ? scenario.steps[stepIndex] : null;
   return (
      <div className="mt-3" data-flow-transport="">
         <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Walkthrough transport">
            <TransportButton label="Restart" onClick={walkthrough.restart} disabled={stepIndex === -1} />
            <TransportButton label="Previous" onClick={walkthrough.previous} disabled={stepIndex === -1} />
            <TransportButton label={walkthrough.playing ? "Pause" : "Play"} onClick={walkthrough.togglePlay} pressed={walkthrough.playing} />
            <TransportButton label="Next" onClick={walkthrough.next} disabled={stepIndex >= total - 1} />
            <span className="text-supporting text-muted-foreground" aria-live="off">
               {current ? `Step ${stepIndex + 1} of ${total}` : `${total} steps`}
            </span>
         </div>
         {/* The polite live caption names the step change without interrupting; the explanation is ordinary visible text. */}
         <div aria-live="polite" className="sr-only">
            {current ? `Step ${stepIndex + 1} of ${total}: ${current.title}${stateLabels.length > 0 ? ` — ${stateLabels.join("; ")}` : ""}` : ""}
         </div>
         {current ? (
            <div className="mt-2 rounded-lg border border-border bg-card/70 p-3">
               <p className="m-0 text-body font-medium">{current.title}</p>
               <p className="m-0 mt-1 text-supporting text-muted-foreground">{current.explanation}</p>
            </div>
         ) : null}
         <div className="mt-2">
            <button
               type="button"
               aria-expanded={showText}
               onClick={() => setShowText((open) => !open)}
               className="min-h-11 rounded-md px-1 text-supporting font-medium text-foreground underline underline-offset-4 transition-micro hover:text-foreground/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
               {showText ? "Hide steps as text" : "Show steps as text"}
            </button>
            {showText ? (
               <ol className="m-0 mt-2 space-y-2 pl-5 text-supporting">
                  {textRows.map((row) => (
                     <li key={row.step_id}>
                        <span className="font-medium text-foreground">{row.title}.</span> <span className="text-muted-foreground">{row.body}</span>
                     </li>
                  ))}
               </ol>
            ) : null}
         </div>
      </div>
   );
}

function TransportButton({ label, onClick, disabled, pressed }: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean }) {
   return (
      <button
         type="button"
         // aria-disabled rather than disabled: a control that disables while focused drops keyboard focus to the body.
         onClick={() => { if (!disabled) onClick(); }}
         aria-disabled={disabled}
         aria-pressed={pressed}
         className="inline-flex min-h-11 items-center rounded-md border border-border px-3 text-supporting font-medium text-foreground transition-micro hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
      >
         {label}
      </button>
   );
}
