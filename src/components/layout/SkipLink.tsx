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

const TEXT_CONTROL = "textarea, input:not([type='hidden']):not([type='checkbox']):not([type='radio']):not([type='submit']):not([type='button']), select, [contenteditable='true']";

/** A control focus cannot move to: disabled, or not rendered because an ancestor is hidden or a closed disclosure. */
function unreachable(control: HTMLElement): boolean {
   if ((control as HTMLInputElement).disabled) return true;
   if (control.closest("[hidden]")) return true;
   const closed = control.closest("details:not([open])");
   if (closed && !control.closest("summary")) return true;
   return false;
}

/**
 * For screens whose chrome puts many tab stops before the first writing control: the link lands focus
 * directly in the first reachable text-writing control inside the target, so the next keystroke is input.
 * The fragment is only intercepted when focus will actually move; `prepare` runs first, so a target behind
 * a collapsed region can be opened before the control is looked up.
 */
export function SkipToInput({ target, label, prepare }: { target: string; label: string; prepare?: () => void }) {
   const skip = (event: MouseEvent<HTMLAnchorElement>) => {
      prepare?.();
      const container = document.getElementById(target);
      const control = container
         ? Array.from(container.querySelectorAll<HTMLElement>(TEXT_CONTROL)).find((candidate) => !unreachable(candidate))
         : undefined;
      if (!control) return;
      event.preventDefault();
      control.focus();
      control.scrollIntoView({ block: "center" });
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
