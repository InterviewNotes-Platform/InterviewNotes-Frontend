"use client";

import { useEffect, useRef, useState } from "react";

export type RotateMode = "none" | "real" | "sideways";

/**
 * The phone full-screen dance every enlarged drawing shares (owner decision 2026-12-27, first written for the
 * flow diagrams): on a coarse-pointer phone, opening attempts browser full screen and the landscape orientation
 * lock where the browser grants them; where either is refused — an iPhone among them — the drawing instead goes
 * sideways inside the page (`sideways`). Every ending releases exactly what this opening entered: the lock dies,
 * browser full screen is left only if this opening entered it, and a pending permission resolution whose dialog
 * is already gone undoes itself instead of stranding the browser state (integrator P2-1 of 8090386031). Back
 * closes the view, never the page: opening pushes one history entry, Close and Escape remove it themselves.
 *
 * `open` must run in the click handler, so the browser's user-activation requirement for requestFullscreen()
 * and the orientation lock is met; the lock is attempted on the document element rather than a dialog, because
 * requestFullscreen() on a <dialog> element is refused and the dialog must stay on top either way.
 */
export function usePhoneFullscreen(open: boolean, onBack?: () => void) {
   const [rotateMode, setRotateMode] = useState<RotateMode>("none");
   const openToken = useRef(0);
   const enteredFullscreen = useRef(false);
   const onBackRef = useRef<() => void>(() => {});
   useEffect(() => {
      if (onBack) onBackRef.current = onBack;
   });

   const openFullscreen = () => {
      const token = ++openToken.current;
      const live = () => openToken.current === token;
      const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
      const shortSide = Math.min(window.screen?.width ?? 1024, window.screen?.height ?? 1024);
      if (!coarse || shortSide >= 640) return;
      // Already landscape (the reader turned the phone themselves): there is nothing to rotate — the
      // unrotated full-screen layout fills the window as it is, whether or not the browser grants the lock.
      const alreadyLandscape = window.innerWidth > window.innerHeight;
      const fallback: RotateMode = alreadyLandscape ? "real" : "sideways";
      const doc = document.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
      if (typeof doc.requestFullscreen !== "function") {
         setRotateMode(fallback);
         return;
      }
      doc.requestFullscreen().then(
         () => {
            if (!live()) {
               // The view closed or unmounted while the permission was in flight: undo at once.
               if (document.fullscreenElement) document.exitFullscreen?.().catch?.(() => {});
               return;
            }
            enteredFullscreen.current = true;
            const orientation = window.screen?.orientation as { lock?: (value: string) => Promise<void> } | undefined;
            if (!orientation || typeof orientation.lock !== "function") {
               setRotateMode(fallback);
               return;
            }
            orientation.lock("landscape").then(
               () => {
                  if (!live()) {
                     try { (window.screen?.orientation as { unlock?: () => void } | undefined)?.unlock?.(); } catch { /* nothing to release */ }
                     return;
                  }
                  setRotateMode("real");
               },
               () => { if (live()) setRotateMode(fallback); },
            );
         },
         () => { if (live()) setRotateMode(fallback); },
      );
   };

   function closeFullscreen() {
      openToken.current += 1; // every pending open resolution is now stale and must undo itself
      setRotateMode("none");
      const orientation = window.screen?.orientation as { unlock?: () => void } | undefined;
      try {
         orientation?.unlock?.();
      } catch {
         /* unlock is best-effort: a refused or missing lock has nothing to release */
      }
      // Browser full screen is left only when this view entered it — a fullscreen the reader or the
      // page itself opened for another reason is not ours to close.
      if (enteredFullscreen.current && document.fullscreenElement) document.exitFullscreen?.().catch?.(() => {});
      enteredFullscreen.current = false;
   }

   // Closing the view ends the phone state with it: the hook watches the view's own flag, so no component
   // ever calls back into the hook from its close path.
   const wasOpen = useRef(false);
   useEffect(() => {
      if (wasOpen.current && !open) closeFullscreen();
      wasOpen.current = open;
   }, [open]);

   // The reader can leave browser full screen with the system gesture, outside any control of ours.
   // The lock dies with it; the view must end in a clean state — it stays open in the sideways
   // layout, which needs neither, so nothing is left locked or half-rotated behind it.
   useEffect(() => {
      if (!open) return;
      const onChange = () => {
         // Full screen left outside any control of ours: the lock dies with it. The sideways layout is the
         // portrait fallback; an already-landscape window needs no rotation at all, so it stays unrotated.
         if (!document.fullscreenElement) setRotateMode((mode) => (mode === "real" ? (window.innerWidth > window.innerHeight ? mode : "sideways") : mode));
      };
      document.addEventListener("fullscreenchange", onChange);
      return () => document.removeEventListener("fullscreenchange", onChange);
   }, [open]);

   // Unmounting with the view open — client navigation away — runs the same ending as Close:
   // the lock releases and browser full screen is left if this view entered it.
   useEffect(() => {
      return () => {
         openToken.current += 1;
         try { (window.screen?.orientation as { unlock?: () => void } | undefined)?.unlock?.(); } catch { /* nothing to release */ }
         if (enteredFullscreen.current && document.fullscreenElement) document.exitFullscreen?.().catch?.(() => {});
      };
   }, []);

   // Back closes the view, never the page ("Escape or back closes"). Opening pushes one history entry;
   // Back pops it and the popstate closes the view through `onBack`. Close and Escape remove the entry
   // themselves, so no dead entry is left behind either way.
   useEffect(() => {
      if (!open) return;
      const onPopstate = () => onBackRef.current();
      try {
         window.history.pushState({ phoneFullscreen: true }, "");
      } catch {
         return; // a browser that refuses pushState gets no Back handling, nothing else changes
      }
      window.addEventListener("popstate", onPopstate);
      return () => {
         window.removeEventListener("popstate", onPopstate);
         // Closing through Close or Escape while our entry is still on top removes it: the view and
         // the entry end together. The popstate this fires arrives after the listener is gone or finds
         // the view already closed — either way a no-op.
         if (window.history.state?.phoneFullscreen === true) window.history.back();
      };
   }, [open]);

   return { rotateMode, openFullscreen, closeFullscreen };
}
