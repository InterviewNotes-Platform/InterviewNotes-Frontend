"use client";

import { useEffect, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useSyncExternalStore } from "react";
import { readTransition, subscribeTransition, transitionDone } from "@/lib/navigation/transitionStore";

/*
 * The pending line (MO-1 v1.1 §6, launch item L8): a 2 px line under the header in --primary, shown only when
 * a navigation is still pending after 400 ms. The one renderer, subscribing to the tiny store the router
 * transition hook writes to — "current" means the last committed path and query from the router hooks, never
 * window.location (on Back/Forward the address has already changed when the hook runs).
 *
 * The lifecycle table, exactly:
 * - a start whose target path+query equals the current one is ignored while idle (hash-only, same-page), and
 *   returns to idle while waiting or shown (the reader went back to this page);
 * - any committed path or query change — including not-found and a redirect to another path — is idle;
 * - a new start while waiting or shown supersedes quietly: the state keeps its timers, the line never blinks;
 * - a redirect back to the current path or an abandoned navigation is invisible to the hook, so a 45 s ceiling
 *   after the episode's start returns to idle;
 * - an error boundary mounting calls the store's done, which is idle here as well;
 * - a pageshow with persisted (a back-forward-cache restore) is idle.
 * Below 400 ms nothing is shown or announced; the line is aria-hidden and the one polite "Loading page" is
 * announced when it appears and emptied on idle. Reduced motion reads a static segment, never the slide.
 *
 * The state machine itself is the render-pass adjustment pattern — the inputs (a transition start, a committed
 * location change, the store clearing) all arrive through re-renders, so no effect ever writes state
 * synchronously. Only the timers and the pageshow listener live in effects, and their writes are asynchronous
 * by construction.
 */

type LineState = "idle" | "waiting" | "shown";

const SHOW_DELAY_MS = 400;
const CEILING_MS = 45_000;

function targetEqualsCurrent(target: string, currentPath: string, currentQuery: string): boolean {
   try {
      const resolved = new URL(target, window.location.href);
      return resolved.pathname === currentPath && resolved.search.slice(1) === currentQuery;
   } catch {
      return false;
   }
}

export function PendingLine() {
   const transition = useSyncExternalStore(subscribeTransition, readTransition, () => null);
   const pathname = usePathname();
   // Null outside the framework's own Suspense boundary — unit renders hit exactly that — and empty-string
   // is the same query either way.
   const searchParams = useSearchParams();
   const query = searchParams?.toString() ?? "";
   const locationKey = `${pathname}?${query}`;
   const [state, setState] = useState<LineState>("idle");
   const [seenSeq, setSeenSeq] = useState(0);
   const [seenLocation, setSeenLocation] = useState(locationKey);

   // Any committed change of path or query ends the episode — the target itself, a redirect elsewhere, a
   // not-found. This is the table's main idle rule.
   if (seenLocation !== locationKey) {
      setSeenLocation(locationKey);
      if (state !== "idle") setState("idle");
   } else if (transition === null) {
      // The store cleared — an error boundary mounted or there was never anything — idle either way.
      if (state !== "idle") setState("idle");
      if (seenSeq !== 0) setSeenSeq(0);
   } else if (transition.seq !== seenSeq) {
      setSeenSeq(transition.seq);
      if (targetEqualsCurrent(transition.url, pathname, query)) {
         // Same-page and hash-only starts are ignored; one that arrives while the line is up means the
         // reader turned back to this very page — either way, idle.
         if (state !== "idle") setState("idle");
      } else if (state === "idle") {
         setState("waiting");
      }
      // A start while waiting or shown supersedes quietly: the state keeps its timers, the line never blinks.
   }

   useEffect(() => {
      if (state === "idle") return;
      // Both timers span the episode: a superseding start never restarts them, so the line never blinks and
      // the ceiling is honest even across redirects the hook cannot see.
      const showTimer = window.setTimeout(() => setState((before) => (before === "waiting" ? "shown" : before)), SHOW_DELAY_MS);
      const ceilingTimer = window.setTimeout(() => setState("idle"), CEILING_MS);
      return () => {
         window.clearTimeout(showTimer);
         window.clearTimeout(ceilingTimer);
      };
      // The timers key on whether the episode is live at all, never on waiting-vs-shown, exactly so the
      // supersede rule holds.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [state === "idle"]);

   useEffect(() => {
      const onPageShow = (event: PageTransitionEvent) => {
         if (event.persisted) setState("idle");
      };
      window.addEventListener("pageshow", onPageShow);
      return () => window.removeEventListener("pageshow", onPageShow);
   }, []);

   return (
      <>
         {state === "shown" ? (
            <div aria-hidden="true" data-pending-line="" className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden">
               <div data-pending-line-segment="" className="h-full w-[40%] bg-primary motion-reduce:translate-x-[75%]" />
            </div>
         ) : null}
         <span aria-live="polite" className="sr-only">
            {state === "shown" ? "Loading page" : ""}
         </span>
      </>
   );
}

/** Error boundaries render this: a mounted boundary ends the navigation as far as the line is concerned. */
export function PendingLineDone() {
   useEffect(() => {
      transitionDone();
   }, []);
   return null;
}
