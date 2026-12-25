"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { ExternalCodingProblem, ExternalProblemList, ExternalResult } from "@/lib/preparation/types";

/**
 * The external coding-practice tracker (specs#494 §11): problems the owner practised elsewhere, recorded
 * by hand. Everything here is self-reported — InterviewNotes never crawls the link, never runs the code,
 * never validates the outcome. Assisted work is counted separately from independent work, because only
 * independent execution is evidence of what the owner can do alone. Read-only in this slice.
 */

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; list: ExternalProblemList };

const RESULT_TEXT: Record<ExternalResult, string> = {
   unrun: "not run",
   passed: "passed",
   failed: "failed",
   partial: "partially passed",
};

const STATUS_TEXT: Record<ExternalCodingProblem["status"], string> = {
   active: "In progress",
   done: "Done",
   dropped: "Dropped",
};

function ProblemRow({ problem }: { problem: ExternalCodingProblem }) {
   return (
      <li className="border-t border-border py-4 first:border-t-0 first:pt-0">
         <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="m-0 text-body font-medium text-foreground">{problem.title ?? "Untitled problem"}</p>
            <p className="m-0 text-xs text-muted-foreground">{STATUS_TEXT[problem.status]}</p>
         </div>
         <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {problem.platform_label ? <span>{problem.platform_label}</span> : null}
            {problem.latest_result ? <span>Latest self-reported result: {RESULT_TEXT[problem.latest_result]}</span> : <span>No submissions yet</span>}
            {problem.submission_count > 0 ? (
               <span>
                  {problem.submission_count} {problem.submission_count === 1 ? "submission" : "submissions"}
                  {problem.assisted_submission_count > 0 ? ` · ${problem.assisted_submission_count} with assistance` : " · independent"}
               </span>
            ) : null}
            {problem.topic_keys.length > 0 ? <span>Topics: {problem.topic_keys.join(", ")}</span> : null}
         </div>
         {problem.notes ? <p className="mt-1.5 mb-0 text-sm text-pretty text-muted-foreground line-clamp-2">{problem.notes}</p> : null}
      </li>
   );
}

export function ExternalTracker({ repository = fixturePreparationRepository() }: { repository?: PreparationRepository }) {
   const [state, setState] = useState<State>({ kind: "loading" });
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      let current = true;
      repository.listExternalProblems().then(
         (list) => current && setState({ kind: "ready", list }),
         () => current && setState({ kind: "failed" })
      );
      return () => {
         current = false;
      };
   }, [repository, attempt]);

   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/prep" prefetch={false} className="underline-offset-4 hover:underline">
                        Preparation
                     </Link>
                  </p>
                  <h1 className="m-0 mt-2.5 text-title text-balance">External practice.</h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     Problems you practised on other platforms, recorded by you. Results are self-reported — InterviewNotes reviews the record,
                     it does not execute your solutions — and work you did with hints or solutions counts separately from work you did alone.
                  </p>
               </header>
               {state.kind === "loading" ? (
                  <p role="status" className="text-body text-muted-foreground">
                     Reading your external practice…
                  </p>
               ) : null}
               {state.kind === "failed" ? (
                  <div role="status" className="text-body text-muted-foreground">
                     <p>Your external practice could not be read just now.</p>
                     <button type="button" onClick={() => setAttempt((n) => n + 1)} className="mt-2 underline underline-offset-4 hover:text-foreground">
                        Try again
                     </button>
                  </div>
               ) : null}
               {state.kind === "ready" ? (
                  state.list.items.length === 0 ? (
                     <p className="text-body text-muted-foreground">
                        Nothing recorded yet. When you record a problem you practised elsewhere, it appears here with your self-reported results.
                     </p>
                  ) : (
                     <ul className="list-none p-0">
                        {state.list.items.map((problem) => (
                           <ProblemRow key={problem.problem_id} problem={problem} />
                        ))}
                     </ul>
                  )
               ) : null}
            </div>
         </PageContainer>
      </div>
   );
}
