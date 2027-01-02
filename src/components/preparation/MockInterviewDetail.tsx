"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/practice-workspace/ConfirmDialog";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { MixedMock, MockSession } from "@/lib/preparation/types";
import { isOpenMixedMock, MIXED_MOCK_STATE_TEXT, MOCK_ROUND_STATE_TEXT, MOCK_ROUND_TYPE_TEXT, mockPlannedMinutes } from "@/lib/preparation/mock-display";
import { MockRoundCockpit } from "./MockRoundCockpit";
import { MockLookingBack } from "./MockLookingBack";
import { MockRoundDrawing } from "./MockRoundDrawing";
import type { MockInterviewRoundGuidance } from "@/lib/preparation/types";
import { PreparationUnavailable } from "./PreparationUnavailable";
import { useSigninIdentity, SignInState } from "./reads";

/**
 * One mock's own page at `/practice/mocks/{id}`: what it is, where every round stands, and the two irreversible
 * acts — ending an open mock and deleting one — each behind an explicit confirm that says what is kept.
 * Ending is never deleting: an ended mock stays in Earlier mocks with its never-started rounds reading
 * "Never started", and deleting never touches the learner's own practice work.
 *
 * A legacy single-round wrapper is addressed as `session-{id}` because the two kinds share the route.
 * The in-round experience arrives in its own slice: rounds that are running say so here, and Continue
 * returns to the list rather than pretending a round surface exists before it does.
 */

type Detail =
   | { kind: "mixed"; mock: MixedMock }
   | { kind: "single"; session: MockSession };

type DetailState =
   | { kind: "loading" }
   | { kind: "failed" }
   | { kind: "notfound" }
   | { kind: "unauthenticated" }
   | { kind: "ready"; detail: Detail };

function dateOf(iso: string): string {
   const date = new Date(iso);
   return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function Shell({ children }: { children: React.ReactNode }) {
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/practice/mocks" prefetch={false} className="inline-flex min-h-11 items-center -my-3 underline-offset-4 hover:underline">
                        Earlier mocks
                     </Link>
                  </p>
                  {children}
               </header>
            </div>
         </PageContainer>
      </div>
   );
}

function MixedDetail({ mock, repository, onEnded }: { mock: MixedMock; repository: PreparationRepository; onEnded: (mock: MixedMock) => void }) {
   const router = useRouter();
   const [askingEnd, setAskingEnd] = useState(false);
   const [askingDelete, setAskingDelete] = useState(false);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState<string | null>(null);
   const openMock = isOpenMixedMock(mock.state);
   // The written time-use steps come from the content read, keyed on the mock so a fresh mock never shows
   // a previous one's steps. `null` while reading or when the read is not there — never substituted text.
   const guidanceKey = `${mock.id}:${mock.version}`;
   const [guidanceResult, setGuidanceResult] = useState<{ key: string; guidance: MockInterviewRoundGuidance[] | null } | null>(null);
   useEffect(() => {
      if (!openMock && !mock.rounds.some((round) => round.state === "completed" || round.state === "abandoned")) return;
      let cancelled = false;
      const key = guidanceKey;
      repository.readMockInterviewContent().then(
         (content) => !cancelled && setGuidanceResult({ key, guidance: content.round_type_guidance }),
         () => !cancelled && setGuidanceResult({ key, guidance: null }),
      );
      return () => {
         cancelled = true;
      };
   }, [guidanceKey, openMock, mock.rounds, repository]);
   const guidance = guidanceResult?.key === guidanceKey ? guidanceResult.guidance : null;

   const end = useCallback(async () => {
      if (busy) return;
      setBusy(true);
      setFailed(null);
      try {
         const ended = await repository.endMockInterview(mock.id);
         setAskingEnd(false);
         onEnded(ended);
      } catch (error) {
         setFailed(error instanceof PreparationReadError && error.conflict ? "conflict" : "end");
      } finally {
         setBusy(false);
      }
   }, [busy, mock, repository, onEnded]);

   const remove = useCallback(async () => {
      if (busy) return;
      setBusy(true);
      setFailed(null);
      try {
         await repository.deleteMockInterview(mock.id, mock.version);
         router.replace("/practice/mocks");
      } catch (error) {
         setFailed(error instanceof PreparationReadError && error.conflict ? "conflict" : "delete");
         setBusy(false);
      }
   }, [busy, mock, repository, router]);

   return (
      <>
         <h1 className="m-0 mt-2.5 text-title text-balance">{mock.title ?? "A mock interview"}</h1>
         <p className="mt-3 mb-0 text-body text-muted-foreground">
            {dateOf(mock.created_at)} · {MIXED_MOCK_STATE_TEXT[mock.state]}
            {mock.state === "abandoned" ? " — ended early" : ""} · {mockPlannedMinutes(mock.rounds)} min planned
         </p>
         {!openMock ? (
         <ol className="m-0 mt-8 list-none p-0">
            {mock.rounds.map((round, index) => (
               <li key={round.position} className="border-t border-border py-4 first:border-t-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                     <p className="m-0 text-body font-medium text-foreground">
                        {index + 1}. {MOCK_ROUND_TYPE_TEXT[round.category]} · {round.duration_minutes} min
                     </p>
                     <p className="m-0 text-supporting text-muted-foreground">{MOCK_ROUND_STATE_TEXT[round.state]}</p>
                  </div>
                  {(round.category === "system_design" || round.category === "ml_system_design" || round.category === "low_level_design") &&
                  (round.state === "completed" || round.state === "abandoned") ? (
                     <MockRoundDrawing repository={repository} mockSessionId={round.mock_session_id} />
                  ) : null}
               </li>
            ))}
         </ol>
         ) : null}
         <p className="mt-4 mb-0 text-supporting text-muted-foreground">Round states are activity only. Ending the mock never removes it — it stays in Earlier mocks, and its rounds that never ran read Never started.</p>
         {openMock ? <MockRoundCockpit mock={mock} repository={repository} guidance={guidance} onChanged={onEnded} /> : null}
         {!openMock ? <MockLookingBack mock={mock} repository={repository} guidance={guidance} /> : null}
         {failed === "conflict" ? (
            <p role="alert" className="mt-4 mb-0 text-body text-destructive">
               This mock changed elsewhere just now. Read it again before acting.
            </p>
         ) : null}
         <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button asChild variant="outline" className="min-h-11">
               <Link href="/practice/mocks" prefetch={false}>
                  Back to Earlier mocks
               </Link>
            </Button>
            {openMock ? (
               <Button type="button" variant="outline" className="min-h-11" onClick={() => setAskingEnd(true)}>
                  End the mock
               </Button>
            ) : null}
            <Button type="button" variant="ghost" className="min-h-11 text-destructive" onClick={() => setAskingDelete(true)}>
               Delete
            </Button>
         </div>
         <ConfirmDialog open={askingEnd} onOpenChange={setAskingEnd} title={`End ${mock.title ?? "this mock"}?`} confirm="End the mock" cancel="Keep it open" onConfirm={end} busy={busy}>
            <p className="m-0">
               The clock stops for every round still running. Rounds that never started will read Never started, and the mock stays in Earlier mocks — ending is not deleting. Anything you
               wrote or drew in Practice stays exactly where it is.
            </p>
            {failed === "end" ? (
               <p role="alert" className="m-0 text-destructive">
                  The end did not go through. The mock is still open — try again.
               </p>
            ) : null}
         </ConfirmDialog>
         <ConfirmDialog open={askingDelete} onOpenChange={setAskingDelete} title={`Delete ${mock.title ?? "this mock"}?`} confirm="Delete this mock" cancel="Keep it" onConfirm={remove} busy={busy} destructive>
            <p className="m-0">
               This removes the mock, its round records and its reflection lines. Anything you wrote or drew in Practice stays — deleting a mock never removes your work.
            </p>
            {failed === "delete" ? (
               <p role="alert" className="m-0 text-destructive">
                  The delete did not go through. Nothing was removed — try again.
               </p>
            ) : null}
         </ConfirmDialog>
      </>
   );
}

function SingleDetail({ session, repository }: { session: MockSession; repository: PreparationRepository }) {
   const router = useRouter();
   const [askingDelete, setAskingDelete] = useState(false);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);

   const remove = useCallback(async () => {
      if (busy) return;
      setBusy(true);
      setFailed(false);
      try {
         await repository.deleteMockSession(session.id, session.version);
         router.replace("/practice/mocks");
      } catch {
         setFailed(true);
         setBusy(false);
      }
   }, [busy, session, repository, router]);

   const categoryText: Record<MockSession["category"], string> = {
      system_design: "System design",
      ml_system_design: "ML system design",
      low_level_design: "Low-level design",
      coding: "Coding",
      behavioral: "Behavioral",
   };
   const statusText: Record<MockSession["status"], string> = {
      configured: "Set up, not started",
      active: "In progress",
      completed: "Done",
      abandoned: "Ended early",
   };
   return (
      <>
         <h1 className="m-0 mt-2.5 text-title text-balance">
            {categoryText[session.category]} mock · {session.duration_minutes} min
         </h1>
         <p className="mt-3 mb-0 text-body text-muted-foreground">
            {dateOf(session.created_at)} · {statusText[session.status]}
         </p>
         <p className="mt-4 mb-0 text-supporting text-muted-foreground">A single-round mock from before rounds could be combined. States are activity only, never quality.</p>
         <div className="mt-6 flex flex-wrap items-center gap-3">
            <Button asChild variant="outline" className="min-h-11">
               <Link href="/practice/mocks" prefetch={false}>
                  Back to Earlier mocks
               </Link>
            </Button>
            <Button type="button" variant="ghost" className="min-h-11 text-destructive" onClick={() => setAskingDelete(true)}>
               Delete
            </Button>
         </div>
         <ConfirmDialog open={askingDelete} onOpenChange={setAskingDelete} title="Delete this mock?" confirm="Delete this mock" cancel="Keep it" onConfirm={remove} busy={busy} destructive>
            <p className="m-0">This removes the mock and its round record. Anything you wrote or drew in Practice stays — deleting a mock never removes your work.</p>
            {failed ? (
               <p role="alert" className="m-0 text-destructive">
                  The delete did not go through. Nothing was removed — try again.
               </p>
            ) : null}
         </ConfirmDialog>
      </>
   );
}

export function MockInterviewDetail({ id, repository: injected }: { id: string; repository?: PreparationRepository }) {
   const repository = injected ?? preparationRepository();
   const { signin, userId } = useSigninIdentity();
   // The read result is keyed on everything that invalidates it: the loading state is the absence of a
   // result for the current key, so nothing is ever reset inside the effect itself. The identity is part of
   // the key because an account switch in another tab is a sign-in event with no sign-out in between — keyed
   // on the session alone, the previous account's mock would stay on screen and never be re-read.
   const readKey = `${id}:${signin}:${userId ?? ""}`;
   const [result, setResult] = useState<{ key: string; state: DetailState } | null>(null);
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      if (signin !== "signed-in" || !repository) return;
      let cancelled = false;
      const key = `${id}:${signin}:${userId ?? ""}`;
      const fail = (error: unknown) => {
         if (cancelled) return;
         if (error instanceof PreparationReadError && error.unauthenticated) setResult({ key, state: { kind: "unauthenticated" } });
         else if (error instanceof Error && (error.message === "not_found" || (error instanceof PreparationReadError && (error.status === 404 || error.code === "not_found")))) setResult({ key, state: { kind: "notfound" } });
         else setResult({ key, state: { kind: "failed" } });
      };
      if (id.startsWith("session-")) {
         repository.readMockSession(id.slice("session-".length)).then(
            (session) => !cancelled && setResult({ key, state: { kind: "ready", detail: { kind: "single", session } } }),
            fail,
         );
      } else {
         repository.readMixedMock(id).then(
            (mock) => !cancelled && setResult({ key, state: { kind: "ready", detail: { kind: "mixed", mock } } }),
            fail,
         );
      }
      return () => {
         cancelled = true;
      };
   }, [id, repository, signin, userId, attempt]);

   const state: DetailState = result?.key === readKey ? result.state : { kind: "loading" };
   const setReady = (detail: Detail) => setResult({ key: readKey, state: { kind: "ready", detail } });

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
   if (signin !== "signed-in" || state.kind === "unauthenticated") {
      return (
         <Shell>
            <SignInState path={`/practice/mocks/${id}`} holds="This page holds one of your mock interviews — its rounds and what became of them." />
         </Shell>
      );
   }

   return (
      <Shell>
         {state.kind === "loading" ? (
            <p role="status" className="text-body text-muted-foreground">
               Reading this mock…
            </p>
         ) : null}
         {state.kind === "failed" ? (
            <div>
               <p className="text-body text-muted-foreground">This mock could not be read.</p>
               <Button type="button" variant="outline" className="mt-3 min-h-11" onClick={() => setAttempt((value) => value + 1)}>
                  Try again
               </Button>
            </div>
         ) : null}
         {state.kind === "notfound" ? <p className="text-body text-muted-foreground">There is no mock with this address — it may have been deleted.</p> : null}
         {state.kind === "ready" && state.detail.kind === "mixed" ? (
            <MixedDetail mock={state.detail.mock} repository={repository} onEnded={(mock) => setReady({ kind: "mixed", mock })} />
         ) : null}
         {state.kind === "ready" && state.detail.kind === "single" ? <SingleDetail session={state.detail.session} repository={repository} /> : null}
      </Shell>
   );
}
