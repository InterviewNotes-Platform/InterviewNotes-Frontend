"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/practice-workspace/ConfirmDialog";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import type { MockInterviewSummary } from "@/lib/preparation/types";
import { isOpenMixedMock, MIXED_MOCK_STATE_TEXT, MOCK_ROUND_STATE_TEXT, MOCK_ROUND_TYPE_TEXT, mockPlannedMinutes, mockRoundsLine } from "@/lib/preparation/mock-display";
import { MockSessions } from "./MockSessions";
import { PreparationUnavailable } from "./PreparationUnavailable";
import { usePaginatedRead, useSigninIdentity, ListFooter, SectionFailed, SignInState } from "./reads";

/**
 * The Earlier-mocks screen at `/practice/mocks` (the mock-rounds contract amendment): every mock the owner
 * has, mixed and legacy single rounds in one list, newest first. The rail picks a mock; the pane shows its
 * rounds as activity — what state each is in, never how well it went. Deleting a mock removes the mock, its
 * round records and its reflection lines; the learner's own work in Practice is never deleted, and the
 * confirm dialog says exactly that.
 *
 * Where the unified list cannot exist — the deployment answers `preparation_feature_disabled` because the
 * mixed-mock tables are gated off, or 404 because they are absent — the screen falls back to the single-mock
 * list the page always showed (`MockSessions`, unchanged): no set-up or multi-round entry points, since none
 * of that exists there. Every other failure keeps this screen's failed state. The in-round and looking-back
 * surfaces arrive in later slices; the round rows here are status only.
 */

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

function dateOf(iso: string): string {
   const date = new Date(iso);
   return Number.isNaN(date.getTime()) ? iso.slice(0, 10) : date.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

function stateTextOf(item: MockInterviewSummary): string {
   if (item.kind === "mixed") return MIXED_MOCK_STATE_TEXT[item.state];
   return item.state === "configured" ? "Set up, not started" : item.state === "active" ? "In progress" : item.state === "completed" ? "Done" : "Ended early";
}

export function mockDetailHref(item: MockInterviewSummary): string {
   return `/practice/mocks/${item.kind === "mixed" ? item.id : `session-${item.id}`}`;
}

function OpenMockBanner({ open }: { open: MockInterviewSummary }) {
   return (
      <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-border bg-muted/40 px-4 py-3">
         <p className="m-0 text-body text-foreground">
            <span className="font-medium">You have a mock open.</span> {open.title ?? "A mock interview"} — {stateTextOf(open)}. Ending it later never removes it from this list.
         </p>
         <Button asChild variant="outline" className="min-h-11">
            <Link href={mockDetailHref(open)} prefetch={false}>
               Continue
            </Link>
         </Button>
      </div>
   );
}

function RoundRows({ item }: { item: MockInterviewSummary }) {
   return (
      <ol className="m-0 list-none p-0">
         {item.rounds.map((round, index) => (
            <li key={`${round.position}-${round.category}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-border py-3 first:border-t-0 first:pt-0">
               <p className="m-0 text-body text-foreground">
                  <span className="text-muted-foreground">{index + 1}.</span> {MOCK_ROUND_TYPE_TEXT[round.category]} · {round.duration_minutes} min
               </p>
               <p className="m-0 text-supporting text-muted-foreground">{MOCK_ROUND_STATE_TEXT[round.state]}</p>
            </li>
         ))}
      </ol>
   );
}

function MockPane({ item, repository, onDeleted }: { item: MockInterviewSummary; repository: PreparationRepository; onDeleted: (id: string, kind: MockInterviewSummary["kind"]) => void }) {
   const [asking, setAsking] = useState(false);
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const versionRef = useRef<number | null>(null);

   // The list summary carries no version; the delete's compare-and-set reads it from the detail when the
   // dialog opens, so a delete never fires without a fresh version and never blocks the dialog on a read.
   const readVersion = useCallback(async (): Promise<number | null> => {
      const detail = item.kind === "mixed" ? repository.readMixedMock(item.id).then((mock) => mock.version) : repository.readMockSession(item.id).then((session) => session.version);
      try {
         const version = await detail;
         versionRef.current = version;
         return version;
      } catch {
         versionRef.current = null;
         return null;
      }
   }, [item, repository]);

   useEffect(() => {
      if (!asking) return;
      // Opening the dialog always reads afresh, so a version left over from an earlier ask never serves twice.
      versionRef.current = null;
      void readVersion();
   }, [asking, readVersion]);

   const remove = useCallback(async () => {
      if (busy) return;
      setBusy(true);
      setFailed(false);
      try {
         // Version 0 rows are legacy singles carried without one; the CAS contract deletes with the read
         // version or, where the wrapper predates versioning, without the query.
         // A failed or unfinished read must not lock the dialog: every attempt re-reads the version first,
         // so a retry after the detail read failed can succeed without reopening the dialog.
         const version = versionRef.current ?? (await readVersion());
         if (version === null) throw new Error("version_unread");
         if (item.kind === "mixed") {
            await repository.deleteMockInterview(item.id, version);
         } else {
            await repository.deleteMockSession(item.id, version);
         }
         setAsking(false);
         onDeleted(item.id, item.kind);
      } catch {
         setFailed(true);
      } finally {
         setBusy(false);
      }
   }, [busy, item, repository, readVersion, onDeleted]);

   return (
      <section aria-label={`${item.title ?? "A mock interview"}, ${dateOf(item.created_at)}`} className="min-w-0">
         <h2 className="m-0 text-subsection text-foreground">{item.title ?? "A mock interview"}</h2>
         <p className="mt-1 mb-0 text-supporting text-muted-foreground">
            {dateOf(item.created_at)} · {item.ended_early ? "Ended early. " : ""}
            {mockPlannedMinutes(item.rounds)} min planned · {stateTextOf(item)}
         </p>
         <div className="mt-4">
            <RoundRows item={item} />
         </div>
         <p className="mt-3 mb-0 text-supporting text-muted-foreground">States are activity only — a done round says it ended, never that it went well.</p>
         <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button asChild variant="outline" className="min-h-11">
               <Link href={mockDetailHref(item)} prefetch={false}>
                  Open this mock
               </Link>
            </Button>
            <Button type="button" variant="ghost" className="min-h-11 text-destructive" onClick={() => setAsking(true)}>
               Delete
            </Button>
         </div>
         <ConfirmDialog open={asking} onOpenChange={setAsking} title={`Delete ${item.title ?? "this mock"}?`} confirm="Delete this mock" cancel="Keep it" onConfirm={remove} busy={busy} destructive>
            <p className="m-0">
               This removes the mock, its round records and its reflection lines from {dateOf(item.created_at)}. Anything you wrote or drew in Practice stays — deleting a mock never
               removes your work.
            </p>
            {failed ? (
               <p role="alert" className="m-0 text-destructive">
                  The delete did not go through. Nothing was removed — try again.
               </p>
            ) : null}
         </ConfirmDialog>
      </section>
   );
}

function Shell({ children }: { children: React.ReactNode }) {
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-5xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/practice" prefetch={false} className="inline-flex min-h-11 items-center -my-3 underline-offset-4 hover:underline">
                        Practice
                     </Link>
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                     <h1 className="m-0 mt-2.5 text-title text-balance">Mock interviews.</h1>
                     <Button asChild className="mt-2.5 min-h-11">
                        <Link href="/practice/mocks/new" prefetch={false}>
                           New mock
                        </Link>
                     </Button>
                  </div>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     Timed practice rounds you put together yourself. Your work lives in the round itself — this list keeps what kind of mock each one was and what became of it.
                  </p>
               </header>
               {children}
            </div>
         </PageContainer>
      </div>
   );
}

export function MockInterviews({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const { signin, userId } = useSigninIdentity();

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
   /* The workspace remounts when the signed-in identity changes: an account switch in another tab can never
      show the previous account's mocks, because nothing of the previous account survives the remount. */
   return <MockInterviewsWorkspace key={userId ?? "unknown"} repository={repository} />;
}

function MockInterviewsWorkspace({ repository }: { repository: PreparationRepository }) {
   const [attempt, retry] = useRetry();
   const [state, showMore, removeItems] = usePaginatedRead(repository, (repo, offset) => repo.listMockInterviews({ offset }), attempt);
   const [selectedId, setSelectedId] = useState<string | null>(null);

   const onDeleted = useCallback(
      (id: string) => {
         removeItems((item) => item.id === id);
         setSelectedId((current) => (current === id ? null : current));
      },
      [removeItems]
   );

   // The unified list can be absent where the deployment cannot serve it: the feature gate answers
   // `preparation_feature_disabled`, or the tables are missing and the route is not there at all. Either way
   // the page renders the single-mock list it always had — unchanged, without the set-up or multi-round
   // entries, because none of that exists there. Any other failure keeps the failed state below.
   if (state.kind === "failed" && (state.code === "preparation_feature_disabled" || state.status === 404)) {
      return <MockSessions repository={repository} />;
   }

   const items = state.kind === "ready" ? state.items : [];
   const open = items.find((item) => item.kind === "mixed" && isOpenMixedMock(item.state)) ?? items.find((item) => item.state === "configured" || item.state === "active");
   const selected = items.find((item) => item.id === selectedId) ?? items[0] ?? null;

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
               {open ? <OpenMockBanner open={open} /> : null}
               {items.length === 0 ? (
                  <p className="text-body text-muted-foreground">No mock interviews yet.</p>
               ) : (
                  <div className="grid gap-8 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-10">
                     <nav aria-label="Earlier mocks" className="min-w-0">
                        <ul className="m-0 list-none p-0">
                           {items.map((item) => (
                              <li key={item.id} className="border-t border-border first:border-t-0">
                                 <button
                                    type="button"
                                    aria-pressed={selected?.id === item.id}
                                    onClick={() => setSelectedId(item.id)}
                                    className="block min-h-11 w-full py-3 text-left underline-offset-4 aria-pressed:font-semibold hover:underline"
                                 >
                                    <span className="block text-body text-foreground">{item.title ?? "A mock interview"}</span>
                                    <span className="mt-0.5 block text-supporting text-muted-foreground">
                                       {dateOf(item.created_at)} · {mockRoundsLine(item.rounds)}
                                    </span>
                                 </button>
                              </li>
                           ))}
                        </ul>
                        <ListFooter shown={items.length} total={state.total} more={state.more} onShowMore={showMore} />
                     </nav>
                     {selected ? <MockPane key={`${selected.kind}-${selected.id}`} item={selected} repository={repository} onDeleted={onDeleted} /> : null}
                  </div>
               )}
            </>
         ) : null}
      </Shell>
   );
}
