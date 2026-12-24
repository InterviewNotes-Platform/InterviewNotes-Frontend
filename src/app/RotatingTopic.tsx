"use client";

import { useEffect, useState } from "react";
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
   const running = useHeroRunning();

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
                        i === position.active ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0 blur-[6px]",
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
