"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Search } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ComponentType } from "react";
import { Button } from "@/components/ui/button";
import { inertPage } from "@/lib/inertPage";
import { OPEN_SEARCH_EVENT } from "./openSearch";

type Palette = ComponentType<{ close: () => void }>;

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
   const [palette, setPalette] = useState<Palette | "failed" | null>(null);
   const requested = useRef(false);
   const dialog = useRef<HTMLDivElement>(null);
   const opener = useRef<Element | null>(null);
   const releasePage = useRef<() => void>(undefined);

   // Radix's `aria-hidden` spares a page with a live region, so the page is made inert before the dialog's layers mount.
   const changeOpen = useCallback((next: boolean) => {
      releasePage.current?.();
      releasePage.current = next ? inertPage() : undefined;
      setOpen(next);
   }, []);
   // The palette and its matching code load on the first open only (AC-17); the dialog is up while they do.
   const load = useCallback(() => {
      setPalette(null);
      import("./SearchPalette")
         .then(({ default: loaded }) => setPalette(() => loaded))
         .catch((error) => {
            console.error("search: could not load the palette:", error);
            setPalette("failed");
         });
   }, []);
   const show = useCallback(() => {
      // Already open: running again would make the dialog's own portal inert.
      if (releasePage.current) return;
      opener.current = document.activeElement;
      setUsed(true);
      changeOpen(true);
      if (!requested.current) {
         requested.current = true;
         load();
      }
   }, [changeOpen, load]);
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

   const returnFocus = (event: Event) => {
      event.preventDefault();
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus();
   };
   // The button that asks leaves with the message, so the dialog keeps the focus until the palette takes it.
   const retry = () => {
      dialog.current?.focus();
      load();
   };
   const Loaded = typeof palette === "function" ? palette : null;

   return (
      <>
         <Button
            type="button"
            variant="outline"
            aria-label="Search the library"
            aria-keyshortcuts="Meta+K Control+K"
            onClick={show}
            className="size-11 border-0 px-0 text-foreground/70 shadow-none min-[1100px]:h-8 min-[1100px]:w-auto min-[1100px]:border min-[1100px]:px-3 min-[1100px]:shadow-xs"
         >
            <Search aria-hidden="true" className="size-5 min-[1100px]:size-4" />
            <span className="hidden text-sm font-medium min-[1100px]:inline xl:hidden">Search</span>
            <span className="hidden text-sm font-medium xl:inline">Search the library</span>
            <kbd aria-hidden="true" className="hidden rounded border border-border px-1.5 font-sans text-xs text-muted-foreground min-[1100px]:inline">
               {apple ? "⌘K" : "Ctrl K"}
            </kbd>
         </Button>
         {used ? (
            <Dialog.Root open={open} onOpenChange={changeOpen}>
               <Dialog.Portal>
                  <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50" />
                  <Dialog.Content
                     ref={dialog}
                     aria-describedby={undefined}
                     data-search-palette
                     onCloseAutoFocus={returnFocus}
                     className="fixed inset-0 z-[60] flex flex-col bg-background outline-none md:inset-x-0 md:top-[12vh] md:bottom-auto md:mx-auto md:max-h-[76vh] md:w-[40rem] md:rounded-xl md:border md:border-border md:shadow-lg"
                  >
                     <Dialog.Title className="sr-only">Search the library</Dialog.Title>
                     {Loaded ? (
                        <Loaded close={() => changeOpen(false)} />
                     ) : (
                        <div className="flex items-start justify-between gap-3 p-3">
                           {palette === "failed" ? (
                              <div role="alert" className="space-y-3">
                                 <p className="m-0 text-body text-foreground">Search isn&apos;t available right now.</p>
                                 <Button type="button" variant="outline" onClick={retry}>
                                    Try again
                                 </Button>
                              </div>
                           ) : (
                              <p role="status" className="m-0 self-center text-supporting text-muted-foreground">
                                 Loading search…
                              </p>
                           )}
                           <Dialog.Close asChild>
                              <Button type="button" variant="ghost" className="h-11 px-3 text-sm">
                                 Close
                              </Button>
                           </Dialog.Close>
                        </div>
                     )}
                  </Dialog.Content>
               </Dialog.Portal>
            </Dialog.Root>
         ) : null}
      </>
   );
}
