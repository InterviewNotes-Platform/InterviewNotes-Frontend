"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { preparationRepository } from "@/lib/preparation/client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { EvidenceState, NextProblems } from "@/lib/preparation/types";
import { PreparationUnavailable } from "@/components/preparation/PreparationUnavailable";
import { SignInState, usePreparationRead, useSignin } from "@/components/preparation/reads";
import { candidateContentId, CandidateMeta, noReasonFallback, ReasonChips, weakSkillLabels } from "./candidate";
import { SkillLeaf } from "./Leaf";
import { SkillPlate } from "./SkillPlate";
import { StartPracticeControl } from "./StartPracticeControl";
import { S7_HANDOFF_KEY, S7_HEADING_STYLE } from "./presentation";
import { useState } from "react";

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

/**
 * The signed-in S7 Next-up island for Home. It renders nothing into the signed-out public homepage: both reads
 * happen client-side with the reader's own token, so no learner data enters shared HTML or snapshots.
 */
export function S7NextUp({ repository: injected }: { repository?: PreparationRepository }) {
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   if (signin === "checking" || signin !== "signed-in") return null;
   if (!repository) return <PreparationUnavailable />;
   return <NextUpReads repository={repository} />;
}

function NextUpReads({ repository }: { repository: PreparationRepository }) {
   const router = useRouter();
   const [progressAttempt, retryProgress] = useRetry();
   const [nextAttempt, retryNext] = useRetry();
   const progress = usePreparationRead(repository, (repo) => repo.readProgress(), progressAttempt);
   const next = usePreparationRead(repository, (repo) => repo.readNextProblems({ limit: 3 }), nextAttempt);

   const openSkill = (label: string) => {
      window.sessionStorage.setItem(S7_HANDOFF_KEY, label);
      router.push("/progress");
   };

   return (
      <section aria-labelledby="s7-next-up-heading" className="mx-auto mt-10 w-[calc(100%-2rem)] max-w-5xl rounded-[24px] border border-border/70 bg-background px-5 py-6 shadow-sm md:px-8 md:py-8" data-s7-next-up>
         <h2 style={S7_HEADING_STYLE} id="s7-next-up-heading" className="m-0 text-3xl font-semibold tracking-tight">
            Next up
         </h2>
         {progress.kind === "failed" ? (
            <div role="status" className="mt-4 rounded-xl border border-border/70 bg-card p-4">
               <p className="m-0 text-sm text-muted-foreground">Your topic evidence could not be read right now.</p>
               <button type="button" onClick={retryProgress} className="mt-2 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-micro hover:bg-muted">
                  Try again
               </button>
            </div>
         ) : null}
         {progress.kind === "unauthenticated" ? <SignInState path="/" holds="Your next practice is part of your preparation." /> : null}
         {next.kind === "loading" ? (
            <p role="status" className="mt-4 text-body text-muted-foreground">
               Reading your next Problem…
            </p>
         ) : null}
         {next.kind === "unauthenticated" ? <SignInState path="/" holds="Your next practice is part of your preparation." /> : null}
         {next.kind === "failed" ? <NextFailed onRetry={retryNext} /> : null}
         {next.kind === "ready" ? <NextUpBody next={next.value} onOpenSkill={openSkill} /> : null}
      </section>
   );
}

function NextFailed({ onRetry }: { onRetry: () => void }) {
   return (
      <div className="mt-5 grid justify-items-center rounded-2xl border border-border/70 bg-card px-6 py-8 text-center">
         <h3 style={S7_HEADING_STYLE} className="m-0 text-xl font-semibold">Couldn’t load this</h3>
         <p className="m-0 mt-2 text-sm text-muted-foreground">Your work is safe.</p>
         <button type="button" onClick={onRetry} className="mt-4 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90">
            Try again
         </button>
      </div>
   );
}

function NextUpBody({ next, onOpenSkill }: { next: NextProblems; onOpenSkill: (label: string) => void }) {
   const [first, ...rest] = next.items;
   if (!first) {
      return (
         <div className="mt-5 grid justify-items-center rounded-2xl border border-border/70 bg-card px-6 py-8 text-center">
            <h3 style={S7_HEADING_STYLE} className="m-0 text-xl font-semibold">Nothing to suggest now</h3>
            <p className="m-0 mt-2 max-w-[42ch] text-sm text-muted-foreground">You can still pick any Problem.</p>
            <Link href="/problems" prefetch={false} className="mt-4 inline-flex min-h-11 items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90">
               Browse practice
            </Link>
         </div>
      );
   }
   const firstContentId = candidateContentId(first);
   // The approved specimen draws the weak-skill leaves attached to the first candidate. Their weak state is
   // grounded directly in `weak_dimension_evidence`; the separate progress read is never needed to invent it.
   const plateEntries = weakSkillLabels(first).map((label) => ({ label, state: "weak" as EvidenceState }));
   const reasons = first.reasons.filter((reason) => reason.code !== "not_enough_evidence" && reason.code !== "in_progress");
   return (
      <>
         <div className="mt-5 grid gap-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center">
            <SkillPlate entries={plateEntries} onOpenSkill={onOpenSkill} />
            <div className="min-w-0">
               <h3 style={S7_HEADING_STYLE} className="m-0 text-2xl font-semibold tracking-tight">{first.title}</h3>
               <CandidateMeta item={first} className="mt-1" />
               {reasons.length > 0 ? <ReasonChips item={first} onOpenSkill={onOpenSkill} rows="list" /> : <p className="m-0 mt-4 text-sm text-muted-foreground">{noReasonFallback(next.has_practice_attempt)}</p>}
               {firstContentId ? (
                  <div className="mt-5">
                     <StartPracticeControl contentId={firstContentId} title={first.title} prominence="primary" large />
                  </div>
               ) : null}
            </div>
         </div>
         {rest.length > 0 ? (
            <section aria-labelledby="s7-or-try" className="mt-8">
               <h3 style={S7_HEADING_STYLE} id="s7-or-try" className="m-0 text-lg font-semibold">
                  Or try
               </h3>
               <ul className="m-0 mt-2 list-none border-y border-border/70 p-0">
                  {rest.map((item) => {
                     const contentId = candidateContentId(item);
                     const label = weakSkillLabels(item)[0] ?? null;
                     return (
                        <li key={item.rank} className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-t border-border/70 py-3 first:border-t-0 md:grid-cols-[64px_minmax(0,1fr)_auto]">
                           <span aria-hidden="true" className="w-16 shrink-0">
                              <SkillLeaf label={label} state={label ? "weak" : "not_enough_evidence"} compact />
                           </span>
                           <span className="min-w-0 flex-1">
                              <b className="block font-semibold text-foreground">{item.title}</b>
                              <CandidateMeta item={item} className="mt-1" />
                              <ReasonChips item={item} onOpenSkill={onOpenSkill} rows="mini" />
                              {item.reasons.length === 0 || item.reasons.every((reason) => reason.code === "not_enough_evidence") ? <p className="m-0 mt-2 text-sm text-muted-foreground">{noReasonFallback(next.has_practice_attempt)}</p> : null}
                           </span>
                           {contentId ? (
                              <span className="col-start-2 md:col-start-3 md:row-start-1">
                                 <StartPracticeControl contentId={contentId} title={item.title} prominence="secondary" />
                              </span>
                           ) : null}
                        </li>
                     );
                  })}
               </ul>
               <Link href="/progress" prefetch={false} className="mt-4 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline">
                  All topics
                  <ArrowRight aria-hidden="true" className="size-4" />
               </Link>
            </section>
         ) : null}
      </>
   );
}
