"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { NextStepModel } from "@/lib/next-step/resolve";
import { trackIdentity } from "@/lib/catalog/trackFamily";

/*
 * The big card every area page opens on (owner-approved Design A, 2026-12-27, launch layout): a loaded card is
 * as tall as its content — kicker, title, one detail or meter line, 24 px of air, the buttons; nothing is
 * pinned to the bottom and nothing reserves height it does not use. The loading skeleton alone keeps a fixed
 * height, shaped like the standard card, so the waiting page does not collapse; after 3 seconds the honest
 * line; a failed read keeps its fallback actions and adds Try again.
 *
 * Track colour (the launch-layout decision): only where the model names a Track — Learn's Lesson cards, the
 * Progress plan card when today's item is a Lesson; never a Practice or Problem card. The border, the gradient,
 * the dotted kicker and the meter's rail all read the family's own variables, and the primary button stays the
 * reader's primary in every family.
 */

export type CardState =
   | { status: "loading"; waitingLine?: string | null }
   | { status: "ready"; model: NextStepModel; onRetry?: () => void; autoRetryLine?: string | null };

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

   // The 200 ms fade belongs to the skeleton-to-content swap alone: it applies only when this very card
   // instance showed its skeleton first, so a card ready on the first render never animates the first paint.
   const [sawSkeleton, setSawSkeleton] = useState(false);
   if (state.status === "loading" && !sawSkeleton) setSawSkeleton(true);
   const fadeIn = state.status === "ready" && sawSkeleton;

   const family = state.status === "ready" && state.model.trackSlug ? trackIdentity(state.model.trackSlug).family : null;
   return (
      <section
         aria-label={areaLabel}
         data-next-step-card=""
         {...(family ? { "data-track": family, "data-track-card": "" } : {})}
         className="relative overflow-hidden rounded-xl border border-border bg-surface p-6 shadow-sm md:p-8"
      >
         {state.status === "loading" ? (
            <div role="status" aria-label="Loading" className="flex h-[13.5rem] flex-col justify-center gap-4 md:h-48">
               <div className="h-3 w-1/4 animate-pulse rounded bg-border" />
               <div className="h-6 w-2/3 animate-pulse rounded bg-border" />
               <div className="h-4 w-1/3 animate-pulse rounded bg-border" />
               <div className="h-11 w-40 animate-pulse rounded-md bg-border" />
               {state.status === "loading" && state.waitingLine ? <p className="m-0 text-supporting text-muted-foreground">{state.waitingLine}</p> : slow ? <p className="m-0 text-supporting text-muted-foreground">Still loading. This can take up to half a minute.</p> : null}
               <span className="sr-only">Loading the next step.</span>
            </div>
         ) : (
            <div {...(fadeIn ? { "data-replaced-skeleton": "" } : {})}>
               {state.model.note ? <p className="m-0 mb-3 text-supporting text-muted-foreground">{state.model.note}</p> : null}
               {state.model.kicker ? (
                  <p data-card-kicker="" className={`m-0 mb-2 flex items-center gap-2 text-[12.5px] font-bold tracking-[0.05em] uppercase ${family ? "text-[var(--track-ink)]" : "text-muted-foreground"}`}>
                     {family ? <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-[var(--track-mark)]" /> : null}
                     {state.model.kicker}
                  </p>
               ) : null}
               <h2 className="m-0 text-section text-balance">{state.model.title}</h2>
               {state.model.meter ? (
                  <p data-card-meter="" className="mt-2 mb-0 flex items-center gap-2.5 text-supporting text-muted-foreground">
                     <span aria-hidden="true" className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-[color-mix(in_srgb,var(--track-mark)_18%,transparent)]">
                        <span data-progress-fill="" className="block h-full w-full origin-left rounded-full bg-[var(--track-mark)]" style={{ transform: `scaleX(${Math.min(1, state.model.meter.read / Math.max(1, state.model.meter.total))})` }} />
                     </span>
                     {state.model.meter.read} of {state.model.meter.total} read
                  </p>
               ) : state.model.detail ? (
                  <p className="mt-2 mb-0 text-body text-muted-foreground">{state.model.detail}</p>
               ) : null}
               <div className="flex flex-wrap items-center gap-3 pt-6">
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

/** One quiet row (Design A): one line, one small line, one button. A Track's row wears the family's 10 px dot
    before its title — the only colour a quiet row ever carries (the launch-layout decision). */
export function QuietRow({ title, detail, action, trackSlug }: { title: string; detail: string; action: { label: string; href: string }; trackSlug?: string }) {
   const family = trackSlug ? trackIdentity(trackSlug).family : null;
   return (
      <li data-quiet-row="" className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3" {...(family ? { "data-track": family } : {})}>
         <div className="min-w-0 flex-1">
            <p className="m-0 flex items-center gap-2 truncate text-body text-foreground">
               {family ? <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-[var(--track-mark)]" /> : null}
               <span className="truncate">{title}</span>
            </p>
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
