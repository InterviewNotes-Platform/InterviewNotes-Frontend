"use client";

import Link from "next/link";
import { useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationUnavailable } from "./PreparationUnavailable";
import type { ExternalCodingProblem } from "@/lib/preparation/types";
import { usePaginatedRead, useSignin, ListFooter, SectionFailed, SignInState } from "./reads";

/**
 * The tracker of practice done elsewhere, at `/practice/coding` (design ruling 8104874391): problems the
 * owner practiced on other platforms, recorded by hand. Everything here is self-reported — InterviewNotes
 * never crawls the link, never runs the code, never validates the outcome, and nobody reviews the record
 * (integrator review 8104847773 point 6). Read-only in this slice.
 */

const STATUS_TEXT: Record<ExternalCodingProblem["status"], string> = {
   active: "In progress",
   solved: "Solved",
   abandoned: "Abandoned",
};

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

function ProblemRow({ problem }: { problem: ExternalCodingProblem }) {
   return (
      <li className="border-t border-border py-4 first:border-t-0 first:pt-0">
         <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="m-0 text-body font-medium text-foreground">{problem.title ?? "Untitled problem"}</p>
            <p className="m-0 text-supporting text-muted-foreground">{STATUS_TEXT[problem.status]}</p>
         </div>
         <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-supporting text-muted-foreground">
            {problem.platform_label ? <span>{problem.platform_label}</span> : null}
            {problem.topic_keys.length > 0 ? <span>Topics: {problem.topic_keys.join(", ")}</span> : null}
         </div>
         {problem.notes ? <p className="mt-1.5 mb-0 text-sm text-pretty text-muted-foreground line-clamp-2">{problem.notes}</p> : null}
      </li>
   );
}

function Shell({ children }: { children: React.ReactNode }) {
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/practice" prefetch={false} className="inline-flex min-h-11 items-center -my-3 underline-offset-4 hover:underline">
                        Practice
                     </Link>
                  </p>
                  <h1 className="m-0 mt-2.5 text-title text-balance">Practice done elsewhere.</h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     Problems you practiced on other platforms, recorded by you. Results are your own record. InterviewNotes does not open the link or run your code.
                  </p>
               </header>
               {children}
            </div>
         </PageContainer>
      </div>
   );
}

export function ExternalTracker({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   const [attempt, retry] = useRetry();
   // Reads wait for the session: a signed-out reader never fires one — the hook reads a null repository as never-read.
   const [state, showMore] = usePaginatedRead(signin === "signed-in" ? repository : null, (repo, offset) => repo.listExternalProblems({ offset }), attempt);

   if (!repository) return <PreparationUnavailable />;
   if (signin === "checking") {
      return (
         <Shell>
            <p role="status" className="text-sm text-muted-foreground">
               Checking your sign-in…
            </p>
         </Shell>
      );
   }
   if (signin !== "signed-in") {
      return (
         <Shell>
            <SignInState path="/practice/coding" holds="This list holds the problems you practiced on other platforms, recorded by you." />
         </Shell>
      );
   }

   return (
      <Shell>
         {state.kind === "loading" ? (
            <p role="status" className="text-body text-muted-foreground">
               Reading your external practice…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label="Your external practice" onRetry={retry} /> : null}
         {state.kind === "unauthenticated" ? <SignInState path="/practice/coding" holds="This list holds the problems you practiced on other platforms, recorded by you." /> : null}
         {state.kind === "ready" ? (
            <>
               {state.items.length === 0 ? (
                  // Until the write slice exists there is no way to record one here: the empty state says what is (integrator review 8104847773 point 7).
                  <p className="text-body text-muted-foreground">No problems recorded.</p>
               ) : (
                  <ul className="list-none p-0">
                     {state.items.map((problem) => (
                        <ProblemRow key={problem.id} problem={problem} />
                     ))}
                  </ul>
               )}
               <ListFooter shown={state.items.length} total={state.total} more={state.more} onShowMore={showMore} />
            </>
         ) : null}
      </Shell>
   );
}
