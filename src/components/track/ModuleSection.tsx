"use client";

import { createContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { PendingLink } from "@/components/navigation/PendingLink";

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
export function ModuleSection({ id, number, title, counts, href, first, children }: ModuleSectionProps) {
   const [arrivals, setArrivals] = useState(0);
   const [targeted, setTargeted] = useState(false);
   const ref = useRef<HTMLElement>(null);
   const expanded = targeted || first;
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
         className="group/module relative flex min-w-0 scroll-mt-32 flex-col rounded-xl border border-border bg-[var(--reader-paper)] max-md:rounded-none max-md:border-0 max-md:bg-transparent"
      >
         <div className="flex gap-3 py-2 md:p-4">
            <span
               aria-hidden="true"
               data-slot="module-ring"
               className="flex size-10 shrink-0 items-center justify-center rounded-full border-2 border-border font-semibold text-[var(--track-ink)] md:hidden"
            >
               {number}
            </span>
            <div className="min-w-0 flex-1">
               <p className="m-0 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">Module {number}</p>
               <h2 id={headingId} className="m-0 mt-1 text-body font-medium wrap-anywhere font-[family-name:var(--font-reader-serif)] md:text-subsection">
                  {title}
               </h2>
               {counts ? <p className="m-0 mt-1 text-supporting text-muted-foreground">{counts}</p> : null}
            </div>
         </div>
         <div className="hidden group-data-[expanded]/module:block max-md:ml-5 max-md:border-l-2 max-md:border-[var(--track-mark)] max-md:pl-4 md:block md:border-t md:border-border md:px-4 md:py-2">
            <ModuleOpenContext value>{children}</ModuleOpenContext>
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
