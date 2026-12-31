"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

// A phone in either orientation (contract §5.1): portrait width, or the shallow height a phone shows turned sideways.
// Width alone flips false the moment the learner physically rotates into the very landscape the sheet imitates — and
// with it the read-only looking glass. The landscape clause asks for a coarse pointer as well: a short desktop window
// shares the height but not the touch screen, and it must keep the computer's full screen.
const PHONE = "(max-width: 767px), (orientation: landscape) and (max-height: 500px) and (pointer: coarse)";

// jsdom carries no matchMedia: an unimplemented platform means no phone width, not a crash.
const phoneQuery = () => (typeof window.matchMedia === "function" ? window.matchMedia(PHONE) : null);

/** The contract's phone width (§5.1): full screen there turns to landscape and is for looking and reading. */
export function usePhoneWidth(): boolean {
   return useSyncExternalStore(
      (notify) => {
         const query = phoneQuery();
         if (!query) return () => {};
         query.addEventListener("change", notify);
         return () => query.removeEventListener("change", notify);
      },
      () => phoneQuery()?.matches ?? false,
      () => false,
   );
}

// The before view hides the whole workspace rather than unmounting it: the hook lives on, so the keyboard path must
// answer for the board the learner can actually see. A hidden board that still opened would put an invisible dialog
// over the before view and inert it — Back to now included.
const boardHidden = (el: HTMLElement | null) => {
   for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      if (node.hidden || node.classList.contains("hidden")) return true;
   }
   return false;
};

const typingIn = (target: EventTarget | null) =>
   target instanceof Element && (target.matches("input, textarea, select, [contenteditable=''], [contenteditable='true']") || !!target.closest("[contenteditable='true']"));

const FOCUSABLE = "button:not(:disabled), input, textarea, select, [tabindex='0'], a[href]";

/**
 * The drawing's full screen (contract §5.1): the board's own container becomes the dialog, so the live canvas, the open
 * note and every save keep their state — nothing remounts. The button or Alt+F opens it; Close, Esc or Alt+F leaves it
 * and focus returns to the button. On a computer the real fullscreen API goes with it, so the browser's own exit (the
 * Esc the browser reserves for itself) leaves through the fullscreenchange listener instead. While it is open the rest
 * of the page is inert — sibling by sibling up the tree — and Tab cycles inside the dialog.
 */
export function useFullscreenBoard() {
   const [open, setOpen] = useState(false);
   const phone = usePhoneWidth();
   const containerRef = useRef<HTMLDivElement>(null);
   const openButtonRef = useRef<HTMLButtonElement>(null);
   const closeButtonRef = useRef<HTMLButtonElement>(null);

   const close = useCallback(() => {
      setOpen(false);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
   }, []);

   const show = useCallback(() => {
      if (boardHidden(containerRef.current)) return;
      setOpen(true);
      // Only a computer asks for the real fullscreen: on a phone the design turns the sheet instead, and the request
      // would fail or, worse, succeed and trap the rotation inside the browser's own chrome.
      if (!phoneQuery()?.matches && document.documentElement.requestFullscreen) {
         document.documentElement.requestFullscreen().catch(() => {});
      }
   }, []);

   // Alt+F toggles from anywhere outside a text control, open or closed.
   useEffect(() => {
      const onKey = (event: KeyboardEvent) => {
         if (!event.altKey || event.code !== "KeyF" || typingIn(event.target)) return;
         event.preventDefault();
         if (open) close();
         else show();
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
   }, [open, close, show]);

   // While open: focus the Close button, keep Tab inside, leave on Escape — unless the canvas consumed it first
   // (cancelling a connect gesture or a selection is the nearer meaning), and follow the browser's own fullscreen exit.
   useEffect(() => {
      if (!open) return;
      const container = containerRef.current;
      closeButtonRef.current?.focus();

      const onKey = (event: KeyboardEvent) => {
         if (event.key === "Escape" && !event.defaultPrevented) {
            event.preventDefault();
            close();
            return;
         }
         if (event.key !== "Tab" || !container) return;
         const focusables = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
         if (focusables.length === 0) return;
         const first = focusables[0];
         const last = focusables[focusables.length - 1];
         const active = document.activeElement;
         if (event.shiftKey && (active === first || !container.contains(active))) {
            event.preventDefault();
            last.focus();
         } else if (!event.shiftKey && (active === last || !container.contains(active))) {
            event.preventDefault();
            first.focus();
         }
      };
      const onFullscreenChange = () => {
         if (!document.fullscreenElement) setOpen(false);
      };
      document.addEventListener("keydown", onKey);
      document.addEventListener("fullscreenchange", onFullscreenChange);

      // Everything outside the dialog is inert, sibling by sibling from the container up to the body — the modal's
      // half of aria-modal that the attribute itself only announces.
      const inerted: HTMLElement[] = [];
      let node: HTMLElement | null = container;
      while (node && node.parentElement) {
         for (const sibling of Array.from(node.parentElement.children)) {
            if (sibling !== node && sibling instanceof HTMLElement) {
               sibling.inert = true;
               inerted.push(sibling);
            }
         }
         node = node.parentElement;
      }
      return () => {
         document.removeEventListener("keydown", onKey);
         document.removeEventListener("fullscreenchange", onFullscreenChange);
         for (const el of inerted) el.inert = false;
      };
   }, [open, close]);

   // Leaving returns focus to the button that opened it (contract §5.1) — but not when the dialog never opened it
   // from there, and never blindly: the button is in the canvas toolbar, which a failed canvas may not render.
   const wasOpen = useRef(false);
   useEffect(() => {
      if (open) {
         wasOpen.current = true;
      } else if (wasOpen.current) {
         wasOpen.current = false;
         openButtonRef.current?.focus();
      }
   }, [open]);

   return { open, phone, show, close, containerRef, openButtonRef, closeButtonRef };
}
