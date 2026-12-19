"use client";

import type { MouseEvent } from "react";

/**
 * Where a page puts the Track bar above its `<main>`, the link goes to `<main>` so it still passes the bar (FE-3 §6.1).
 * Elsewhere, and with no script, it follows its own fragment.
 */
export function SkipLink({ target }: { target: string }) {
   const skip = (event: MouseEvent<HTMLAnchorElement>) => {
      const page = document.getElementById(target);
      const main = page?.querySelector("[data-track-tabs]") ? page.querySelector("main") : null;
      if (!main) return;
      event.preventDefault();
      main.tabIndex = -1;
      main.classList.add("scroll-mt-16", "outline-none");
      main.focus();
   };
   return (
      <a
         href={`#${target}`}
         onClick={skip}
         className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-[60] focus:rounded-md focus:border focus:bg-background focus:px-4 focus:py-2 focus:text-supporting focus:font-medium"
      >
         Skip to content
      </a>
   );
}
