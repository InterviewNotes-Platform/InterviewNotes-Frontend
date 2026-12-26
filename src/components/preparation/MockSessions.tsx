"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationUnavailable } from "./PreparationUnavailable";
import type { MockSession, MockSessionList } from "@/lib/preparation/types";

/**
 * The mock-interview list (specs#494 §12): the owner's configured, active, completed and abandoned mocks.
 * A wrapper copies no practice text — the work itself lives in the attempt or Behavioral session it links to.
 * Where no authoritative session type exists yet (low-level design, coding), a configured mock says so honestly
 * rather than offering a start that cannot happen. Completing a mock marks activity only, never quality.
 */

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; list: MockSessionList };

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

export function MockSessions({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const [state, setState] = useState<State>({ kind: "loading" });
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      if (!repository) return;
      let current = true;
      repository.listMockSessions().then(
         (list) => current && setState({ kind: "ready", list }),
         () => current && setState({ kind: "failed" })
      );
      return () => {
         current = false;
      };
   }, [repository, attempt]);

   if (!repository) return <PreparationUnavailable />;

   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/prep" prefetch={false} className="underline-offset-4 hover:underline">
                        Preparation
                     </Link>
                  </p>
                  <h1 className="m-0 mt-2.5 text-title text-balance">Mock interviews.</h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     Timed practice you configure yourself. Your answers live in the session itself — this list keeps only what kind of mock it was
                     and what became of it.
                  </p>
               </header>
               {state.kind === "loading" ? (
                  <p role="status" className="text-body text-muted-foreground">
                     Reading your mock interviews…
                  </p>
               ) : null}
               {state.kind === "failed" ? (
                  <div role="status" className="text-body text-muted-foreground">
                     <p>Your mock interviews could not be read just now.</p>
                     <button type="button" onClick={() => {
                           setState({ kind: "loading" });
                           setAttempt((n) => n + 1);
                        }} className="mt-2 underline underline-offset-4 hover:text-foreground">
                        Try again
                     </button>
                  </div>
               ) : null}
               {state.kind === "ready" ? (
                  state.list.items.length === 0 ? (
                     <p className="text-body text-muted-foreground">No mock interviews yet. When you configure one, it appears here.</p>
                  ) : (
                     <ul className="list-none p-0">
                        {state.list.items.map((mock) => (
                           <MockRow key={mock.id} mock={mock} activatable={state.list.options.find((option) => option.category === mock.category)?.activatable ?? false} />
                        ))}
                     </ul>
                  )
               ) : null}
            </div>
         </PageContainer>
      </div>
   );
}
