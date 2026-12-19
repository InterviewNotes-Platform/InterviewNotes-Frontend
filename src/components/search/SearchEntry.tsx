"use client";

import { Search } from "lucide-react";
import { usePathname } from "next/navigation";
import { lazy, Suspense, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { inertPage } from "@/lib/inertPage";
import { OPEN_SEARCH_EVENT } from "./openSearch";

// The palette and its matching code load on the first open only (AC-17).
const SearchPalette = lazy(() => import("./SearchPalette"));

const unchanging = () => () => {};
const onApple = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** ⌘K is left to a field that is being typed in. */
const editable = (target: EventTarget | null) =>
   target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]') !== null;

/** The header's search button and the ⌘K / Ctrl+K shortcut (FE-3 §8.1). */
export function SearchEntry() {
   const apple = useSyncExternalStore(unchanging, onApple, () => true);
   const [open, setOpen] = useState(false);
   const [used, setUsed] = useState(false);
   const opener = useRef<Element | null>(null);
   const releasePage = useRef<() => void>(undefined);

   // Radix's `aria-hidden` spares a page with a live region, so the page is made inert before the dialog's layers mount.
   const changeOpen = useCallback((next: boolean) => {
      releasePage.current?.();
      releasePage.current = next ? inertPage() : undefined;
      setOpen(next);
   }, []);
   const show = useCallback(() => {
      // Already open: running again would make the dialog's own portal inert.
      if (releasePage.current) return;
      opener.current = document.activeElement;
      setUsed(true);
      changeOpen(true);
   }, [changeOpen]);
   useEffect(() => () => releasePage.current?.(), []);

   // However the page was left (a leave guard navigates without the result's own handler), the palette does not follow.
   const pathname = usePathname();
   const at = useRef(pathname);
   useEffect(() => {
      if (at.current === pathname) return;
      at.current = pathname;
      changeOpen(false);
   }, [pathname, changeOpen]);

   useEffect(() => {
      const onKey = (event: KeyboardEvent) => {
         if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
         if (event.defaultPrevented || editable(event.target)) return;
         event.preventDefault();
         show();
      };
      window.addEventListener("keydown", onKey);
      window.addEventListener(OPEN_SEARCH_EVENT, show);
      return () => {
         window.removeEventListener("keydown", onKey);
         window.removeEventListener(OPEN_SEARCH_EVENT, show);
      };
   }, [show]);

   const returnFocus = useCallback(() => {
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
   }, []);

   return (
      <>
         <Button
            type="button"
            variant="outline"
            aria-label="Search the library"
            aria-keyshortcuts="Meta+K Control+K"
            onClick={show}
            className="size-11 border-0 px-0 text-foreground/70 shadow-none lg:h-8 lg:w-auto lg:border lg:px-3 lg:shadow-xs"
         >
            <Search aria-hidden="true" className="size-5 lg:size-4" />
            <span className="hidden text-sm font-medium lg:inline xl:hidden">Search</span>
            <span className="hidden text-sm font-medium xl:inline">Search the library</span>
            <kbd aria-hidden="true" className="hidden rounded border border-border px-1.5 font-sans text-xs text-muted-foreground lg:inline">
               {apple ? "⌘K" : "Ctrl K"}
            </kbd>
         </Button>
         {used ? (
            <Suspense fallback={null}>
               <SearchPalette open={open} onOpenChange={changeOpen} returnFocus={returnFocus} />
            </Suspense>
         ) : null}
      </>
   );
}
