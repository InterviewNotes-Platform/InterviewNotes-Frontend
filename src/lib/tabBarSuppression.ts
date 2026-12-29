"use client";

import { useSyncExternalStore } from "react";

/*
 * The phone tab bar's exception registry (owner decision 2026-12-27): the bar is placed once for the whole
 * site, and the few surfaces that must not carry it — Read mode, a full-screen diagram, the practice workspace
 * during an attempt — register here while they are open rather than opting out page by page. Other bottom-fixed
 * surfaces read the same state to sit above the bar when it is present and return to the edge when it is not.
 */

const keys = new Set<string>();
const listeners = new Set<() => void>();

function emit() {
   // The attribute mirror lets bottom-fixed surfaces compose declaratively: they sit above the bar while it is
   // present and return to the edge when a registered exception removes it, without importing the registry.
   if (typeof document !== "undefined") {
      if (keys.size > 0) document.documentElement.setAttribute("data-tab-bar-suppressed", "");
      else document.documentElement.removeAttribute("data-tab-bar-suppressed");
   }
   for (const listener of listeners) listener();
}

/** Suppress the tab bar while the returned release is not called. Releasing twice is harmless. */
export function suppressTabBar(key: string): () => void {
   keys.add(key);
   emit();
   let released = false;
   return () => {
      if (released) return;
      released = true;
      keys.delete(key);
      emit();
   };
}

function subscribe(listener: () => void): () => void {
   listeners.add(listener);
   return () => listeners.delete(listener);
}

const snapshot = () => keys.size > 0;
const serverSnapshot = () => false;

/** Whether a registered surface currently suppresses the phone tab bar. The server never suppresses it. */
export function useTabBarSuppressed(): boolean {
   return useSyncExternalStore(subscribe, snapshot, serverSnapshot);
}
