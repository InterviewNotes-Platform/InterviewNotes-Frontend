"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The practice rail's sticky scroll shell, as a client island: when the card — the acknowledgement
 * notice included — is taller than the viewport, the rail scrolls inside itself so the buttons stay
 * reachable on a short screen, and a soft fade at the bottom edge shows while there is more below.
 * The fade is state, not animation, so reduced motion needs no exception. Below the two-column layout
 * the rail scrolls with the page and nothing here applies.
 */
export function PracticeRailScroll({ children }: { children: React.ReactNode }) {
   const scrollBox = useRef<HTMLDivElement>(null);
   const [moreBelow, setMoreBelow] = useState(false);

   useEffect(() => {
      const element = scrollBox.current;
      if (!element) return;
      const update = () => {
         setMoreBelow(element.scrollHeight - element.clientHeight - element.scrollTop > 4);
      };
      update();
      element.addEventListener("scroll", update, { passive: true });
      // The card grows as its checks answer: both the box and what fills it decide whether more sits below.
      const observer = new ResizeObserver(update);
      observer.observe(element);
      for (const child of Array.from(element.children)) observer.observe(child);
      return () => {
         element.removeEventListener("scroll", update);
         observer.disconnect();
      };
   }, []);

   return (
      <div className="lg:sticky lg:top-24">
         <div ref={scrollBox} className="lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto">
            {children}
         </div>
         {moreBelow ? (
            <div
               aria-hidden="true"
               className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-10 bg-gradient-to-t from-background to-transparent lg:block"
            />
         ) : null}
      </div>
   );
}
