"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { NextStepModel } from "@/lib/next-step/resolve";

/*
 * The big card every area page opens on (owner-approved Design A, 2026-12-27): ONE fixed height in every state —
 * normal, signed out, nothing started, all finished, loading, read-failed — so the page never shifts under the
 * reader. The height is reserved for the longest state at 390 px with large text. Loading is a skeleton at the
 * real height; after 3 seconds the honest line; a failed read keeps its fallback actions and adds Try again.
 */

export type CardState =
   | { status: "loading" }
   | { status: "ready"; model: NextStepModel; onRetry?: () => void; autoRetryLine?: string | null };

/** Reserved for the longest state: 22 rem below 768 px, where large text wraps the most; above that the longest
    state measures about 15 rem (design review, look 1). */
const CARD_HEIGHT = "h-[22rem] md:h-[15rem]";

function Action({ action, primary }: { action: { label: string; href: string }; primary: boolean }) {
   return (
      <Button asChild variant={primary ? "default" : "outline"} size="lg" className="min-h-11">
         <Link href={action.href} prefetch={false}>
            {action.label}
         </Link>
      </Button>
   );
}

export function NextStepCard({ state, areaLabel }: { state: CardState; areaLabel: string }) {
   // The slow-read line appears only after 3 whole seconds, and only while still loading.
   const [slow, setSlow] = useState(false);
   // Entering loading starts the three seconds anew (integrator review, small): a Try again that returns the
   // card to loading never keeps the old line. State is adjusted during render — the same pattern
   // useKeyedSession follows — so the effect never sets state synchronously.
   const [wasLoading, setWasLoading] = useState(state.status === "loading");
   if (state.status === "loading" !== wasLoading) {
      setWasLoading(state.status === "loading");
      if (state.status === "loading") setSlow(false);
   }
   useEffect(() => {
      if (state.status !== "loading") return;
      const timer = setTimeout(() => setSlow(true), 3000);
      return () => clearTimeout(timer);
   }, [state.status]);

   return (
      <section aria-label={areaLabel} data-next-step-card="" className={`${CARD_HEIGHT} rounded-xl border border-border bg-surface p-6 shadow-sm md:p-8`}>
         {state.status === "loading" ? (
            <div role="status" aria-label="Loading" className="flex h-full flex-col justify-center gap-4">
               <div className="h-6 w-2/3 animate-pulse rounded bg-border" />
               <div className="h-4 w-1/3 animate-pulse rounded bg-border" />
               <div className="h-11 w-40 animate-pulse rounded-md bg-border" />
               {slow ? <p className="m-0 text-supporting text-muted-foreground">Still loading. This can take up to half a minute.</p> : null}
               <span className="sr-only">Loading the next step.</span>
            </div>
         ) : (
            <div className="flex h-full flex-col">
               {state.model.note ? <p className="m-0 mb-3 text-supporting text-muted-foreground">{state.model.note}</p> : null}
               <h2 className="m-0 text-section text-balance">{state.model.title}</h2>
               {state.model.detail ? <p className="mt-2 mb-0 text-body text-muted-foreground">{state.model.detail}</p> : null}
               <div className="mt-auto flex flex-wrap items-center gap-3 pt-6">
                  {state.model.primary.href ? <Action action={state.model.primary} primary /> : null}
                  {state.model.retry && state.onRetry ? (
                     <Button variant={state.model.primary.href ? "outline" : "default"} size="lg" className="min-h-11" onClick={state.onRetry}>
                        Try again
                     </Button>
                  ) : null}
                  {state.model.secondary ? <Action action={state.model.secondary} primary={false} /> : null}
                  {state.model.signIn ? (
                     <Button asChild variant="ghost" size="lg" className="min-h-11">
                        <Link href={state.model.signIn.href} prefetch={false}>
                           {state.model.signIn.label}
                        </Link>
                     </Button>
                  ) : null}
               </div>
               {state.model.retry && state.autoRetryLine ? (
                  <p role="status" className="m-0 mt-3 text-supporting text-muted-foreground">
                     {state.autoRetryLine}
                  </p>
               ) : null}
            </div>
         )}
      </section>
   );
}

/** One quiet row (Design A): one line, one small line, one button. */
export function QuietRow({ title, detail, action }: { title: string; detail: string; action: { label: string; href: string } }) {
   return (
      <li data-quiet-row="" className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
         <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-body text-foreground">{title}</p>
            <p className="m-0 text-supporting text-muted-foreground">{detail}</p>
         </div>
         <Button asChild variant="ghost" size="sm" className="min-h-11 shrink-0 md:min-h-9">
            <Link href={action.href} prefetch={false}>
               {action.label}
            </Link>
         </Button>
      </li>
   );
}

/** A short group of quiet rows; a group with no rows is left out by the caller. */
export function QuietGroup({ label, children }: { label: string; children: ReactNode }) {
   return (
      <section aria-label={label} className="mt-8">
         <h3 className="m-0 mb-1 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">{label}</h3>
         <ul role="list" className="m-0 list-none divide-y divide-border p-0">
            {children}
         </ul>
      </section>
   );
}
