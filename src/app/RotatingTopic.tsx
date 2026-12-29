"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useHeroRunning } from "./HeroMotion";

export const TOPIC_STEP_MS = 2400;

interface RotatingTopicProps {
   topics: readonly string[];
   /** What assistive technology reads in place of the animation. */
   label: string;
}

/**
 * The headline's highlighted subject. It steps through every topic in order and wraps from the last back to the first,
 * for as long as the hero runs; the hero's Pause control (HeroMotion) stops it, and it stays on the first topic for readers
 * who prefer reduced motion. All topics share one grid cell, so the page never shifts. Assistive technology reads `label`.
 */
export function RotatingTopic({ topics, label }: RotatingTopicProps) {
   const [position, setPosition] = useState<{ active: number; leaving: number | null }>({ active: 0, leaving: null });
   const cellRef = useRef<HTMLSpanElement>(null);
   const running = useHeroRunning();

   // Only the active phrase (and the one fading out) is ever in the document, so a crawler never reads the whole
   // rotation as one concatenated headline. Width then no longer comes from the widest stacked phrase, so it is
   // locked instead: the widest phrase is measured once in an offscreen probe — never inserted into the page —
   // and held as the cell's minimum, keeping the headline exactly where it was while the phrases rotate.
   useEffect(() => {
      const cell = cellRef.current;
      if (!cell) return;
      const measure = () => {
         const styles = getComputedStyle(cell);
         const probe = document.createElement("span");
         probe.style.position = "absolute";
         probe.style.visibility = "hidden";
         probe.style.whiteSpace = "nowrap";
         probe.style.fontFamily = styles.fontFamily;
         probe.style.fontSize = styles.fontSize;
         probe.style.fontWeight = styles.fontWeight;
         probe.style.fontStyle = styles.fontStyle;
         probe.style.letterSpacing = styles.letterSpacing;
         document.body.appendChild(probe);
         let widest = 0;
         for (const topic of topics) {
            probe.textContent = topic;
            widest = Math.max(widest, probe.getBoundingClientRect().width);
         }
         probe.remove();
         const frame = parseFloat(styles.paddingLeft) + parseFloat(styles.paddingRight) + parseFloat(styles.borderLeftWidth) + parseFloat(styles.borderRightWidth);
         cell.style.minWidth = `${Math.ceil(widest + frame)}px`;
      };
      measure();
      let settled = false;
      // Font metrics change when the webfont arrives, and the breakpoint changes padding and size: measure again then.
      document.fonts?.ready.then(() => {
         if (!settled) measure();
      });
      window.addEventListener("resize", measure);
      return () => {
         settled = true;
         window.removeEventListener("resize", measure);
      };
   }, [topics]);

   useEffect(() => {
      if (!running || topics.length < 2) return;
      const id = window.setInterval(
         () => setPosition((current) => ({ active: (current.active + 1) % topics.length, leaving: current.active })),
         TOPIC_STEP_MS,
      );
      return () => window.clearInterval(id);
   }, [running, topics.length]);

   useEffect(() => {
      if (position.leaving === null) return;
      // The outgoing phrase leaves the document once its fade ends: at most two phrases are ever present,
      // so the h1 never carries the whole rotation for a crawler to read as one concatenated headline.
      const id = window.setTimeout(() => setPosition((current) => ({ ...current, leaving: null })), 350);
      return () => window.clearTimeout(id);
   }, [position.leaving]);

   return (
      <>
         <span className="sr-only">{label}</span>
         <span
            ref={cellRef}
            aria-hidden="true"
            className="inline-grid rounded-2xl border border-(--home-edge) bg-gold px-3 py-0.5 text-center text-[0.85em] whitespace-nowrap text-gold-foreground md:px-4 md:py-1 md:text-[1em]"
         >
            {topics.map((topic, i) => {
               if (i !== position.active && i !== position.leaving) return null;
               return (
                  <span
                     key={topic}
                     className={cn(
                        "col-start-1 row-start-1 transition-[opacity,translate,filter] duration-300 ease-standard",
                        // The entering phrase must not mount at its final classes: it would appear at full opacity
                        // on top of the phrase still fading out. The starting: variant gives it an enter state it
                        // transitions in from, so the crossfade never overlaps two readable phrases (design review).
                        i === position.active
                           ? "translate-y-0 opacity-100 starting:translate-y-2 starting:opacity-0 starting:blur-[6px]"
                           : "translate-y-2 opacity-0 blur-[6px]",
                     )}
                  >
                     {topic}
                  </span>
               );
            })}
         </span>
      </>
   );
}
