"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { readTransition } from "@/lib/navigation/transitionStore";

/*
 * The page-change settle (MO-1 v1.1 §6, P8): after a client-side navigation renders the new page, its main
 * content plays the enter once — a 14 px rise and fade, 320 ms, opacity and transform only and only where
 * motion is allowed. The exact exclusions:
 * - never the first load (the server HTML must paint exactly as rendered — nothing starts hidden or off its
 *   place, so the attribute can only ever appear on a client navigation commit);
 * - never a back/forward traversal, which must look instant;
 * - never a change of only the hash or the query on the same page — this reads the pathname alone, so those
 *   simply never register.
 * The old page never plays an exit and navigation never waits for the animation; a fast page therefore shows
 * as fast as it does today and only settles.
 */
export function MainEnter({ children, id }: { children: React.ReactNode; id: string }) {
   const pathname = usePathname();
   const ref = useRef<HTMLDivElement>(null);
   const [entered, setEntered] = useState<string | null>(null);
   const [previous, setPrevious] = useState<string>(pathname);

   // The render-pass comparison, so the attribute lands in the very commit that brings the new page: the
   // first paint of the new content already carries it, and the rise never replays what was already shown.
   if (previous !== pathname) {
      setPrevious(pathname);
      const transition = readTransition();
      // A traversal must look instant. With no transition information at all the safe answer is the same —
      // the one way to arrive here without it is outside the router's own report.
      if (transition !== null && transition.type !== "traverse") {
         setEntered(pathname);
      }
   }

   useEffect(() => {
      if (entered === null) return;
      const node = ref.current;
      let done = false;
      const clear = () => {
         if (done) return;
         done = true;
         setEntered(null);
      };
      // animationend bubbles: a descendant's own animation — the build-up view's box arrival is the live
      // case — must never end the settle early, so only the node's own finish counts (integrator review).
      const onEnd = (event: AnimationEvent) => {
         if (event.target === node) clear();
      };
      node?.addEventListener("animationend", onEnd);
      // Reduced motion runs no animation, so no animationend ever comes; the timeout is the honest ceiling.
      const timeout = window.setTimeout(clear, 600);
      return () => {
         node?.removeEventListener("animationend", onEnd);
         window.clearTimeout(timeout);
      };
   }, [entered]);

   return (
      <div ref={ref} id={id} tabIndex={-1} className="scroll-mt-16 outline-none" data-main-enter={entered !== null ? "" : undefined}>
         {children}
      </div>
   );
}
