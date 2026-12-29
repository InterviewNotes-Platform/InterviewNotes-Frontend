/*
 * Client instrumentation. Today its one job is the pending navigation line (MO-1 v1.1 §6): the router
 * transition start is the single source for "a navigation is pending" — pushes, replaces and traversals all
 * report here, and a click a handler cancels never reaches the router, so it never shows the line.
 */

import { transitionStarted } from "@/lib/navigation/transitionStore";

export function onRouterTransitionStart(url: string, navigationType: "push" | "replace" | "traverse"): void {
   try {
      transitionStarted(url, navigationType);
   } catch {
      // Instrumentation never affects navigation.
   }
}
