"use client";

import { createContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check } from "lucide-react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { useStepProgress } from "./CompletionMarks";
import { cn } from "@/lib/utils";
import { ProgressBar } from "./ProgressBar";
import { CurrentStepContext } from "./StepMarks";

/** Whether the enclosing Module is open, so a row can wait to ask for anything until it can be seen. */
export const ModuleOpenContext = createContext(true);

interface ModuleSectionProps {
   /** The Module's fragment id; null when it has none (S-MOD-4). */
   id: string | null;
   number: number;
   title: string;
   /** "3 Lessons · 1 Problem". */
   counts: string;
   /** The Module's own page. */
   href: string | null;
   /** The first Module with a step, open below 768 px. */
   first: boolean;
   /** This Module's step ids, and the whole Track's in order. */
   steps: string[];
   trackSteps: string[];
   children: ReactNode;
}

const targetOf = () => {
   try {
      return decodeURIComponent(window.location.hash.slice(1));
   } catch {
      return "";
   }
};

/**
 * One Module of the Track board (FE-3 §6.2): a column from 768 px, and below it a numbered ring whose steps show only
 * for the first Module or one a URL fragment names (§6.3). A named Module is brought into view at once (S-MOD-5).
 */
export function ModuleSection({ id, number, title, counts, href, first, steps, trackSteps, children }: ModuleSectionProps) {
   const [arrivals, setArrivals] = useState(0);
   const [targeted, setTargeted] = useState(false);
   const ref = useRef<HTMLElement>(null);
   // Nothing below is shown until it is known: signed out, the column is only "Module n".
   const own = useStepProgress(steps);
   const next = useStepProgress(trackSteps)?.next;
   const current = next != null && steps.includes(next);
   const state = own && (own.done === own.total ? "Complete" : own.done > 0 ? "In progress" : "Not started");
   const expanded = targeted || (next != null ? current : first);
   const headingId = `module_${number}_heading`;

   useEffect(() => {
      if (!id) return;
      const arrive = () => {
         if (targetOf() !== id) return;
         setTargeted(true);
         setArrivals((count) => count + 1);
      };
      arrive();
      window.addEventListener("hashchange", arrive);
      return () => window.removeEventListener("hashchange", arrive);
   }, [id]);

   useEffect(() => {
      if (arrivals > 0) ref.current?.scrollIntoView({ block: "start", behavior: "instant" });
   }, [arrivals]);

   return (
      <section
         id={id ?? undefined}
         ref={ref}
         // A group, not a region landmark: a Module may carry the same title as another heading on the page.
         role="group"
         aria-labelledby={headingId}
         data-expanded={expanded || undefined}
         data-current={current || undefined}
         className="group/module relative flex min-w-0 scroll-mt-32 flex-col rounded-xl border border-border bg-[var(--reader-paper)] data-[current]:border-foreground max-md:rounded-none max-md:border-0 max-md:bg-transparent"
      >
         <div className="relative flex gap-3 py-2 md:p-4">
            <span
               aria-hidden="true"
               data-slot="module-ring"
               className={cn(
                  "flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-border font-semibold text-[var(--track-ink)] md:hidden",
                  current && "border-4 border-[var(--track-mark)]",
                  state === "Complete" && "border-[var(--track-ink)] bg-[var(--track-ink)] text-background"
               )}
            >
               {state === "Complete" ? <Check className="size-5" /> : number}
            </span>
            <div className="min-w-0 flex-1">
               <p className="m-0 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                  Module {number}
                  {state ? ` · ${state}` : null}
                  {current ? <span className="sr-only"> · Current</span> : null}
               </p>
               <h2 id={headingId} className="m-0 mt-1 text-body font-medium wrap-anywhere font-[family-name:var(--font-reader-serif)] md:text-subsection">
                  {title}
               </h2>
               {counts ? <p className="m-0 mt-1 text-supporting text-muted-foreground">{counts}</p> : null}
            </div>
            {/* In the header's own padding, so nothing moves when it arrives. */}
            {own ? (
               <ProgressBar done={own.done} total={own.total} label={`Module ${number} progress`} className="absolute bottom-0 left-13 right-0 md:right-4 md:bottom-1.5 md:left-4" />
            ) : null}
         </div>
         <div className="hidden group-data-[expanded]/module:block max-md:ml-5 max-md:border-l-2 max-md:border-[var(--track-mark)] max-md:pl-4 md:block md:border-t md:border-border md:px-4 md:py-2">
            <CurrentStepContext value={current ? next : null}>{children}</CurrentStepContext>
         </div>
         {href ? (
            <p className="m-0 max-md:pl-13 md:mt-auto md:border-t md:border-border md:px-4">
               {/* Below 768 px a closed Module's whole row is this link. */}
               <PendingLink
                  href={href}
                  className="inline-flex min-h-11 items-center gap-2 text-supporting font-semibold text-[var(--track-ink)] underline-offset-4 hover:underline max-md:group-not-data-[expanded]/module:static max-md:group-not-data-[expanded]/module:after:absolute max-md:group-not-data-[expanded]/module:after:inset-0"
               >
                  Open Module{" "}
                  <span className="sr-only">
                     {number}: {title}
                  </span>
                  <ArrowRight aria-hidden="true" className="size-4" />
               </PendingLink>
            </p>
         ) : null}
      </section>
   );
}
