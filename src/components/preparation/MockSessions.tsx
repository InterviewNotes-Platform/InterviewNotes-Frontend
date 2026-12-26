"use client";

import Link from "next/link";
import { useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationUnavailable } from "./PreparationUnavailable";
import type { MockSession } from "@/lib/preparation/types";
import { usePaginatedRead, useSignin, ListFooter, SectionFailed, SignInState } from "./reads";

/**
 * The mock-interview list at `/practice/mocks` (design ruling 8104874391): the owner's configured, active,
 * completed and abandoned mocks. A wrapper copies no practice text — the work itself lives in the attempt
 * or Behavioral session it links to. Where no authoritative session type exists yet (low-level design,
 * coding), a configured mock says so honestly rather than offering a start that cannot happen. Completing
 * a mock marks activity only, never quality. Read-only in this slice: the write slice brings configuration.
 */

const CATEGORY_TEXT: Record<MockSession["category"], string> = {
   system_design: "System design",
   ml_system_design: "ML system design",
   low_level_design: "Low-level design",
   coding: "Coding",
   behavioral: "Behavioral",
};

const STATUS_TEXT: Record<MockSession["status"], string> = {
   configured: "Configured",
   active: "In progress",
   completed: "Completed",
   abandoned: "Abandoned",
};

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

function MockRow({ mock, activatable }: { mock: MockSession; activatable: boolean }) {
   return (
      <li className="border-t border-border py-4 first:border-t-0 first:pt-0">
         <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="m-0 text-body font-medium text-foreground">
               {CATEGORY_TEXT[mock.category]} · {mock.duration_minutes} min
            </p>
            <p className="m-0 text-supporting text-muted-foreground">{STATUS_TEXT[mock.status]}</p>
         </div>
         <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-supporting text-muted-foreground">
            <span>{mock.mode === "voice" ? "Voice" : "Text"}</span>
            {mock.status === "configured" && !activatable ? <span>This kind of mock cannot start yet — its practice surface is still being built</span> : null}
            {mock.status === "completed" ? <span>Counts as activity only — completing says nothing about quality</span> : null}
            {mock.link && !mock.link.available ? <span>The linked session is no longer available</span> : null}
         </div>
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
                  <h1 className="m-0 mt-2.5 text-title text-balance">Mock interviews.</h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     Timed practice you configure yourself. Your answers live in the session itself — this list keeps only what kind of mock it was
                     and what became of it.
                  </p>
               </header>
               {children}
            </div>
         </PageContainer>
      </div>
   );
}

export function MockSessions({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   const [attempt, retry] = useRetry();
   // Reads wait for the session: a signed-out reader never fires one — the hook reads a null repository as never-read.
   const [state, showMore] = usePaginatedRead(signin === "signed-in" ? repository : null, (repo, offset) => repo.listMockSessions({ offset }), attempt);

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
            <SignInState path="/practice/mocks" holds="This list holds your mock interviews — what kind of mock each was and what became of it." />
         </Shell>
      );
   }

   return (
      <Shell>
         {state.kind === "loading" ? (
            <p role="status" className="text-body text-muted-foreground">
               Reading your mock interviews…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label="Your mock interviews" onRetry={retry} /> : null}
         {state.kind === "unauthenticated" ? <SignInState path="/practice/mocks" holds="This list holds your mock interviews — what kind of mock each was and what became of it." /> : null}
         {state.kind === "ready" ? (
            <>
               {state.items.length === 0 ? (
                  // Until the write slice exists there is no way to configure one here: the empty state says what is (integrator review 8104847773 point 7).
                  <p className="text-body text-muted-foreground">No mock interviews yet.</p>
               ) : (
                  <ul className="list-none p-0">
                     {state.items.map((mock) => (
                        <MockRow key={mock.id} mock={mock} activatable={state.firstPage.options.find((option) => option.category === mock.category)?.activatable ?? false} />
                     ))}
                  </ul>
               )}
               <ListFooter shown={state.items.length} total={state.total} more={state.more} onShowMore={showMore} />
            </>
         ) : null}
      </Shell>
   );
}
