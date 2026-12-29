"use client";

import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import { openSearch } from "@/components/search/openSearch";

const unchanging = () => () => {};
const onApple = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** The 404 page's client pieces: the requested path (text only, never HTML) and the search action
    that opens the header palette. */

export function RequestedPath() {
   const pathname = usePathname();
   // Server-rendered 404 HTML cannot know the requested URL, so usePathname() serves `/_not-found` there and the
   // real path only in the browser — a hydration mismatch. The store reads false on the server and true on the
   // client, so the path block renders solely after hydration settles.
   const mounted = useSyncExternalStore(unchanging, () => true, () => false);
   if (!mounted || !pathname) return null;
   // usePathname never carries the query string or hash; the cap keeps a crafted endless path readable.
   const path = pathname.length > 200 ? `${pathname.slice(0, 199)}…` : pathname;
   return (
      <div className="mt-8">
         <p className="m-0 text-supporting font-semibold text-muted-foreground">You asked for</p>
         <p className="m-0 mt-1 rounded-md border border-dashed border-border px-3 py-2 font-mono text-supporting break-all text-foreground">{path}</p>
      </div>
   );
}

export function NotFoundSearchButton() {
   // The visitor's own platform shortcut only — never both (design nit), matching the header's search entry.
   const apple = useSyncExternalStore(unchanging, onApple, () => true);
   return (
      <button
         type="button"
         onClick={openSearch}
         className="mt-6 flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-foreground px-4 py-3 text-body font-semibold text-background transition-colors hover:bg-foreground/90"
      >
         Search Lessons, Problems and Knowledge
         <span aria-hidden="true" className="hidden rounded border border-background/40 px-1.5 py-0.5 text-xs font-normal sm:inline">
            {apple ? "⌘K" : "Ctrl K"}
         </span>
      </button>
   );
}

/* The mailto lives inside this client component on purpose: the framework serializes the not-found
   boundary into every document's payload as element props, and a production-origin address in those
   props would be served by every preview deployment on every page. Assembled here, no prop carries it. */
const SUPPORT_INBOX = "support@interviewnotes.io";

export function SupportMailto() {
   return (
      <a href={`mailto:${SUPPORT_INBOX}`} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">
         Tell us at {SUPPORT_INBOX}
      </a>
   );
}
