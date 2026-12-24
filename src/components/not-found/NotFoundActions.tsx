"use client";

import { usePathname } from "next/navigation";
import { openSearch } from "@/components/search/openSearch";

/** The 404 page's client pieces: the requested path (text only, never HTML) and the search action
    that opens the header palette. */

export function RequestedPath() {
   const pathname = usePathname();
   if (!pathname) return null;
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
   return (
      <button
         type="button"
         onClick={openSearch}
         className="mt-6 flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-foreground px-4 py-3 text-body font-semibold text-background transition-colors hover:bg-foreground/90"
      >
         Search Lessons, Problems and Knowledge
         <span aria-hidden="true" className="hidden rounded border border-background/40 px-1.5 py-0.5 text-xs font-normal sm:inline">
            ⌘K / Ctrl K
         </span>
      </button>
   );
}
