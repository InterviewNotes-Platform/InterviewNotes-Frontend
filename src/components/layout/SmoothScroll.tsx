"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { ReactLenis, useLenis } from "lenis/react";
import "lenis/dist/lenis.css";

const NO_PREFERENCE = "(prefers-reduced-motion: no-preference)";

function subscribe(onChange: () => void) {
   const query = window.matchMedia?.(NO_PREFERENCE); // optional call: jsdom has no matchMedia
   query?.addEventListener?.("change", onChange);
   return () => query?.removeEventListener?.("change", onChange);
}

/**
 * Wheel and touch input Lenis leaves to the browser: overlays (they own their scrolling and focus), and the whole page while
 * a modal holds the body's scroll lock (Radix sets `data-scroll-locked` on `<body>`), so the page behind a dialog stays put.
 */
const OVERLAY = '[role="dialog"], [role="menu"], [role="listbox"]';
const SCROLL_LOCKED = "data-scroll-locked";
const leaveToBrowser = (node: HTMLElement) => node.matches(OVERLAY) || node.hasAttribute(SCROLL_LOCKED);

/** The homepage prototype's settings (homepage/src/app/motion.tsx): inertial wheel scrolling with a 0.09 lerp. */
const OPTIONS = {
   autoRaf: true,
   lerp: 0.09,
   anchors: true,
   // A scrollable region inside the page (a sidebar, a code block, a list) scrolls natively under the pointer, then hands over.
   allowNestedScroll: true,
   // A wheel glide still running when a link is followed must not drag the next page.
   stopInertiaOnNavigate: true,
   prevent: leaveToBrowser,
} as const;

const SCROLL_KEYS = new Set(["Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", " ", "Spacebar"]);
const KEY_OWNER = [
   "input",
   "textarea",
   "select",
   '[contenteditable]:not([contenteditable="false"])',
   '[role="textbox"]',
   '[role="combobox"]',
   '[role="listbox"]',
   '[role="menu"]',
   '[role="tree"]',
   '[role="grid"]',
   '[role="slider"]',
   '[role="spinbutton"]',
   '[role="dialog"]',
].join(",");
const SPACE_OWNER = ['button', "summary", '[role="button"]', '[role="checkbox"]', '[role="radio"]', '[role="switch"]'].join(",");

function inVerticalScrollable(target: Element): boolean {
   let node: Element | null = target;
   while (node && node !== document.body && node !== document.documentElement) {
      if (node instanceof HTMLElement) {
         const overflowY = getComputedStyle(node).overflowY;
         if ((overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") && node.scrollHeight > node.clientHeight) return true;
      }
      node = node.parentElement;
   }
   return false;
}

/**
 * Lenis ignores a native scroll while its own glide is smooth-scrolling, so a Home/End/Page key pressed during that glide is
 * overwritten on the next animation frame. Chromium also animates End/Home itself, so a quick reversal depends on the browser
 * replacing one animation with another; plain End/Home therefore get one deterministic instant jump, while the other page-scroll keys
 * keep the browser's own behaviour after any Lenis glide is stopped.
 */
function NativeKeyboardScroll() {
   const lenis = useLenis();

   useEffect(() => {
      if (!lenis) return;
      const onKeyDown = (event: KeyboardEvent) => {
         if (event.defaultPrevented || !SCROLL_KEYS.has(event.key)) return;
         const target = event.target;
         if (target instanceof Element && target.closest(KEY_OWNER)) return;
         if (target instanceof Element && inVerticalScrollable(target)) return;
         if ((event.key === " " || event.key === "Spacebar") && target instanceof Element && target.closest(SPACE_OWNER)) return;
         if (lenis.isScrolling === "smooth") {
            lenis.stop();
            lenis.start();
         }
         if ((event.key !== "Home" && event.key !== "End") || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
         event.preventDefault();
         const scrollingElement = document.scrollingElement ?? document.documentElement;
         const top = event.key === "Home" ? 0 : Math.max(0, scrollingElement.scrollHeight - window.innerHeight);
         window.scrollTo({ top, left: window.scrollX, behavior: "instant" });
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
   }, [lenis]);

   return null;
}

/**
 * Inertial wheel scrolling on the homepage only (P6-D-39; the product owner's site-wide extension of 2026-11-21 was reverted to
 * the homepage on 2026-11-27). One instance lives in the root layout and exists only while the homepage is shown, so lessons,
 * problems, knowledge, practice and app pages scroll natively. Readers who prefer reduced motion never get one.
 *
 * On the homepage Lenis also animates in-page anchors (S6-HOME-17).
 */
export function SmoothScroll() {
   const smooth = useSyncExternalStore(subscribe, () => window.matchMedia?.(NO_PREFERENCE).matches ?? false, () => false);
   const onHomepage = usePathname() === "/";
   return smooth && onHomepage ? (
      <ReactLenis root options={OPTIONS}>
         <NativeKeyboardScroll />
      </ReactLenis>
   ) : null;
}
