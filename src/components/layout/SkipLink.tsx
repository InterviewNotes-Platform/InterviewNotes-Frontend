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

/**
 * For screens whose chrome puts many tab stops before the first writing control: the link lands focus
 * directly in the first text control inside the target, not on the container, so the next keystroke is input.
 */
export function SkipToInput({ target, label }: { target: string; label: string }) {
   const skip = (event: MouseEvent<HTMLAnchorElement>) => {
      const container = document.getElementById(target);
      const control = container?.querySelector<HTMLElement>("textarea, input:not([type='hidden']), select, [contenteditable='true']");
      if (!control) return;
      event.preventDefault();
      control.focus();
   };
   return (
      <a
         href={`#${target}`}
         onClick={skip}
         className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-[60] focus:rounded-md focus:border focus:bg-background focus:px-4 focus:py-2 focus:text-supporting focus:font-medium"
      >
         {label}
      </a>
   );
}
