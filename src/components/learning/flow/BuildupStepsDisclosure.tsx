"use client";

import { useId, useState, type ReactNode } from "react";

/**
 * The steps-as-text disclosure (RD-1 §5, design review of b59c826): closed by default, opened and closed by
 * the one 44 px button — but ALWAYS open without JavaScript and in print, because the hiding is pure CSS keyed
 * on scripting and the server HTML carries the whole text either way. The client chrome is the button alone;
 * the text itself is server-rendered as children, so the reading pipeline never enters the client bundle.
 * Nothing here moves other content before the first paint: the closed state is the stylesheet's, not an
 * effect's.
 */
export function BuildupStepsDisclosure({ children }: { children: ReactNode }) {
   const [open, setOpen] = useState(false);
   const bodyId = useId();
   return (
      <div data-buildup-text="" {...(open ? { "data-buildup-open": "" } : {})} className="mt-6">
         <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            onClick={() => setOpen((value) => !value)}
            className="m-0 mb-2 flex min-h-11 cursor-pointer items-center gap-2 text-supporting font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground print:hidden"
         >
            <span aria-hidden="true" className={`inline-block transition-transform motion-reduce:transition-none ${open ? "rotate-90" : ""}`}>
               ›
            </span>
            Steps as text
         </button>
         <div data-buildup-text-body="" id={bodyId}>
            {children}
         </div>
      </div>
   );
}
