"use client";

import { useEffect, useRef, useState } from "react";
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
   const searchParams = useSearchParams();
   const query = searchParams.toString();
   const locationKey = `${pathname}?${query}`;
   const [state, setState] = useState<LineState>("idle");
   const previousLocation = useRef<string | null>(null);

   useEffect(() => {
      const locationChanged = previousLocation.current !== null && previousLocation.current !== locationKey;
      previousLocation.current = locationKey;
      if (locationChanged) {
         // Any committed change of path or query ends the episode — the target itself, a redirect elsewhere,
         // a not-found. This is the table's main idle rule.
         setState("idle");
         return;
      }
      if (transition === null) {
         setState("idle");
         return;
      }
      if (targetEqualsCurrent(transition.url, pathname, query)) {
         // Same-page and hash-only starts are ignored; one that arrives while the line is up means the reader
         // turned back to this very page — either way, idle.
         setState("idle");
         return;
      }
      setState((before) => (before === "idle" ? "waiting" : before));
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [transition, locationKey]);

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
