"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { MockInterviewContent, MockInterviewReadyMock, MockQuestionReference, PrepCategory } from "@/lib/preparation/types";
import { MOCK_ROUND_TYPE_TEXT } from "@/lib/preparation/mock-display";
import { PreparationUnavailable } from "./PreparationUnavailable";
import { useSignin, SignInState } from "./reads";

/**
 * The set-up screen at `/practice/mocks/new` (the mock-rounds contract amendment §3, §10): pick one of the
 * five ready mocks exactly as the API serves them — a preset the serving read omits is never shown — or
 * build your own mix, then adjust order, minutes and count within the 1–8 round bound before anything
 * starts. Creating is atomic and starts no clock: the new mock waits in Earlier mocks as "Set up, not
 * started". A round with no explicit question is choose-for-me, resolved once inside creation, never
 * re-picked. An open mock is never silently replaced: the page says so and offers the way back to it.
 *
 * Wiring honesty: the content read (`GET /mock-interview-content`) and the atomic create are not on backend
 * dev yet, so with a live backend the ready-mock rail is honestly empty and creation fails honestly; both
 * are exercised against the contract-shaped fixture here. Per-round explicit question picking is not in
 * this slice: rounds added by hand are choose-for-me, which the contract makes a complete valid choice.
 */

/** The minute ladder of the approved layout, inside the server's 5–240 bound. */
const MINUTE_OPTIONS = [10, 15, 20, 25, 30, 40, 45, 50, 60, 75, 90];

/** The four round kinds a new mock can be built from, in the approved order. */
const ADDABLE: { category: PrepCategory; minutes: number }[] = [
   { category: "coding", minutes: 45 },
   { category: "system_design", minutes: 60 },
   { category: "low_level_design", minutes: 45 },
   { category: "behavioral", minutes: 15 },
];

interface EditableRound {
   key: number;
   category: PrepCategory;
   minutes: number;
   reference: MockQuestionReference | null;
}

let nextKey = 1;

/** The content vocabulary's `dsa_coding` is the create vocabulary's `coding`; every other type passes through. */
function categoryOf(roundType: string): PrepCategory {
   return roundType === "dsa_coding" ? "coding" : (roundType as PrepCategory);
}

function roundsOfPreset(preset: MockInterviewReadyMock): EditableRound[] {
   return preset.rounds.map((round) => ({ key: nextKey++, category: categoryOf(round.round_type), minutes: round.minutes, reference: round.question_reference }));
}

function totalMinutes(rounds: EditableRound[]): number {
   return rounds.reduce((total, round) => total + round.minutes, 0);
}

function sameRounds(rounds: EditableRound[], preset: MockInterviewReadyMock): boolean {
   return rounds.length === preset.rounds.length && rounds.every((round, index) => round.category === categoryOf(preset.rounds[index].round_type) && round.minutes === preset.rounds[index].minutes && round.reference === preset.rounds[index].question_reference);
}

type Reads =
   | { kind: "loading" }
   | { kind: "failed" }
   | { kind: "unauthenticated" }
   | { kind: "ready"; content: MockInterviewContent | null; openTitle: string | null; openId: string | null };

function Shell({ children }: { children: React.ReactNode }) {
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-5xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/practice/mocks" prefetch={false} className="inline-flex min-h-11 items-center -my-3 underline-offset-4 hover:underline">
                        Earlier mocks
                     </Link>
                  </p>
                  <h1 className="m-0 mt-2.5 text-title text-balance">Set up a mock interview.</h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     The time starts only when you start round one — setting up commits nothing but the plan itself.
                  </p>
               </header>
               {children}
            </div>
         </PageContainer>
      </div>
   );
}

export function MockSetup({ repository: injected }: { repository?: PreparationRepository }) {
   const repository = injected ?? preparationRepository();
   const router = useRouter();
   const signin = useSignin();
/* One create click is one write, and a retry of it is the same write: the idempotency key is stable for an
   unchanged plan, so a retry after a lost answer cannot create a second mock. Editing the title or the
   rounds is a different plan and earns a different key. */
function planFingerprint(title: string, rounds: EditableRound[]): string {
   return JSON.stringify({ title: title.trim(), rounds: rounds.map((round) => [round.category, round.minutes, round.reference ?? null]) });
}

/* A definite refusal is a response the server wrote itself: it read the write and rejected it, so nothing
   was written. A lost answer, a network failure or a 5xx proves nothing either way — the write may have
   landed. */
function definiteRefusal(error: unknown): boolean {
   return error instanceof PreparationReadError && error.status !== null && error.status >= 400 && error.status < 500;
}

function createFailureCopy(error: unknown): string {
   if (error instanceof PreparationReadError && error.code === "subscription_required") {
      return "Creating a multi-round mock needs the paid plan. Nothing was written — your practice work outside mocks is unchanged.";
   }
   if (error instanceof PreparationReadError && error.code === "preparation_limit_reached") {
      return "The preparation limit is reached, so this mock was refused. Nothing was written — ending or deleting an earlier mock makes room.";
   }
   if (error instanceof PreparationReadError && error.code === "validation_error") {
      return "The mock could not be created as it stands — a round, a question or the access rules refused it. Nothing was written: change the mix and try again.";
   }
   if (definiteRefusal(error)) {
      return "The mock could not be created — the service refused it. Nothing was written — try again.";
   }
   return "We could not confirm whether the mock was created — the answer was lost on the way. Trying again is safe: the same write cannot land twice, so use Create once more and the plan either lands now or was already there.";
}
   const [reads, setReads] = useState<Reads>({ kind: "loading" });
   const [rounds, setRounds] = useState<EditableRound[]>([]);
   const [title, setTitle] = useState("");
   const [presetId, setPresetId] = useState<string | null>(null);
   const [creating, setCreating] = useState(false);
   const [createFailure, setCreateFailure] = useState<string | null>(null);
   const planKey = useRef<{ fingerprint: string; key: string } | null>(null);

   useEffect(() => {
      if (signin !== "signed-in" || !repository) return;
      let cancelled = false;
      // The content read decides the ready-mock rail alone: when the serving route is absent (backend dev
      // today) or refuses, the rail is honestly empty and building your own mix still works.
      const content = repository.readMockInterviewContent().catch(() => null);
      const list = repository.listMockInterviews({ limit: 25 }).catch(() => null);
      Promise.all([content, list]).then(([served, mocks]) => {
         if (cancelled) return;
         const open = mocks?.items.find((item) => item.state === "configured" || item.state === "active") ?? null;
         setReads({ kind: "ready", content: served, openTitle: open?.title ?? null, openId: open?.id ?? null });
      });
      return () => {
         cancelled = true;
      };
   }, [signin, repository]);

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
            <SignInState path="/practice/mocks/new" holds="This page sets up a mock interview — the rounds you will practise and how long each one runs." />
         </Shell>
      );
   }

   const presets = reads.kind === "ready" ? (reads.content?.ready_mocks ?? []) : [];
   const applyPreset = (preset: MockInterviewReadyMock) => {
      setRounds(roundsOfPreset(preset));
      setPresetId(preset.id);
      setCreateFailure(null);
   };
   const mutate = (next: EditableRound[]) => {
      setRounds(next);
      const still = presets.find((preset) => sameRounds(next, preset));
      setPresetId(still?.id ?? null);
      setCreateFailure(null);
   };
   const moveRound = (index: number, delta: number) => {
      const next = [...rounds];
      const [round] = next.splice(index, 1);
      next.splice(index + delta, 0, round);
      mutate(next);
   };
   const create = async () => {
      if (creating || rounds.length === 0) return;
      setCreating(true);
      setCreateFailure(null);
      try {
         const fingerprint = planFingerprint(title, rounds);
         if (!planKey.current || planKey.current.fingerprint !== fingerprint) {
            planKey.current = { fingerprint, key: `mi-${crypto.randomUUID()}` };
         }
         await repository.createMockInterview(
            {
               title: title.trim() || null,
               rounds: rounds.map((round) => ({ category: round.category, mode: "text", duration_minutes: round.minutes, question_reference: round.reference ?? undefined })),
            },
            { idempotencyKey: planKey.current.key },
         );
         // The write landed, so its key has done its work: setting up the same mix again is a new mock,
         // and replaying the old key would only echo this one.
         planKey.current = null;
         router.replace("/practice/mocks");
      } catch (error) {
         setCreateFailure(createFailureCopy(error));
         setCreating(false);
      }
   };

   return (
      <Shell>
         {reads.kind === "loading" ? (
            <p role="status" className="text-body text-muted-foreground">
               Reading the ready mocks…
            </p>
         ) : null}
         {reads.kind === "ready" ? (
            <>
               {reads.openId ? (
                  <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md border border-border bg-muted/40 px-4 py-3">
                     <p className="m-0 text-body text-foreground">
                        <span className="font-medium">You have a mock open.</span> {reads.openTitle ?? "A mock interview"} — setting up a new one never replaces or ends it.
                     </p>
                     <Button asChild variant="outline" className="min-h-11">
                        <Link href={`/practice/mocks/${reads.openId}`} prefetch={false}>
                           Continue it
                        </Link>
                     </Button>
                  </div>
               ) : null}
               <div className="grid gap-8 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] md:gap-10">
                  <nav aria-label="Ready mocks" className="min-w-0">
                     <h2 className="m-0 text-subsection text-foreground">Pick a ready mock</h2>
                     {presets.length === 0 ? (
                        <p className="mt-3 mb-0 text-supporting text-muted-foreground">No ready mocks are served right now — build your own mix instead.</p>
                     ) : (
                        <ul className="m-0 mt-2 list-none p-0">
                           {presets.map((preset) => (
                              <li key={preset.id} className="border-t border-border first:border-t-0">
                                 <button type="button" aria-pressed={presetId === preset.id} onClick={() => applyPreset(preset)} className="block min-h-11 w-full py-3 text-left underline-offset-4 aria-pressed:font-semibold hover:underline">
                                    <span className="block text-body text-foreground">{preset.title}</span>
                                    <span className="mt-0.5 block text-supporting text-muted-foreground">{preset.total_minutes} min</span>
                                 </button>
                              </li>
                           ))}
                        </ul>
                     )}
                  </nav>
                  <section aria-label="Your rounds" className="min-w-0">
                     <h2 className="m-0 text-subsection text-foreground">{rounds.length > 1 ? "Your rounds" : "Your round"}</h2>
                     <p className="mt-1 mb-0 text-body text-muted-foreground">
                        {rounds.length === 0 ? "Pick a ready mock or add a round." : `${rounds.length} ${rounds.length > 1 ? "rounds" : "round"}, ${totalMinutes(rounds)} min in all. Use it as it is, or change it — nothing is fixed until the mock starts.`}
                     </p>
                     {rounds.length > 0 ? (
                        <ol className="m-0 mt-4 list-none p-0">
                           {rounds.map((round, index) => (
                              <li key={round.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border py-3 first:border-t-0">
                                 <p className="m-0 min-w-0 flex-1 basis-40 text-body text-foreground">
                                    <span className="text-muted-foreground">{index + 1}.</span> {MOCK_ROUND_TYPE_TEXT[round.category]}
                                    {round.reference === null && round.category !== "behavioral" ? <span className="block text-supporting text-muted-foreground">The question is chosen for you when the mock is created.</span> : null}
                                    {round.category === "behavioral" ? <span className="block text-supporting text-muted-foreground">You choose the story inside the round itself.</span> : null}
                                 </p>
                                 <label className="flex items-center gap-2 text-supporting text-muted-foreground">
                                    <span className="sr-only">Minutes for round {index + 1}</span>
                                    <select
                                       value={round.minutes}
                                       onChange={(event) => mutate(rounds.map((candidate) => (candidate.key === round.key ? { ...candidate, minutes: Number(event.target.value) } : candidate)))}
                                       className="min-h-11 rounded-md border border-border bg-background px-2 text-body text-foreground"
                                    >
                                       {MINUTE_OPTIONS.map((minutes) => (
                                          <option key={minutes} value={minutes}>
                                             {minutes} min
                                          </option>
                                       ))}
                                    </select>
                                 </label>
                                 <div className="flex items-center gap-1">
                                    <Button type="button" variant="ghost" className="min-h-11 min-w-11" disabled={index === 0} aria-label={`Move round ${index + 1} earlier`} onClick={() => moveRound(index, -1)}>
                                       ↑
                                    </Button>
                                    <Button type="button" variant="ghost" className="min-h-11 min-w-11" disabled={index === rounds.length - 1} aria-label={`Move round ${index + 1} later`} onClick={() => moveRound(index, 1)}>
                                       ↓
                                    </Button>
                                    <Button type="button" variant="ghost" className="min-h-11 text-destructive" aria-label={`Remove round ${index + 1}`} onClick={() => mutate(rounds.filter((candidate) => candidate.key !== round.key))}>
                                       Remove
                                    </Button>
                                 </div>
                              </li>
                           ))}
                        </ol>
                     ) : null}
                     {rounds.length < 8 ? (
                        <div className="mt-4">
                           <p className="m-0 text-supporting text-muted-foreground">Add a round</p>
                           <div className="mt-2 flex flex-wrap gap-2">
                              {ADDABLE.map((add) => (
                                 <Button key={add.category} type="button" variant="outline" className="min-h-11" onClick={() => mutate([...rounds, { key: nextKey++, category: add.category, minutes: add.minutes, reference: null }])}>
                                    {MOCK_ROUND_TYPE_TEXT[add.category]}
                                 </Button>
                              ))}
                           </div>
                        </div>
                     ) : null}
                     <div className="mt-6">
                        <label className="block text-supporting text-muted-foreground" htmlFor="mock-title">
                           A name for it, if you like
                        </label>
                        <input
                           id="mock-title"
                           type="text"
                           value={title}
                           onChange={(event) => setTitle(event.target.value)}
                           maxLength={80}
                           autoComplete="off"
                           className="mt-1 min-h-11 w-full max-w-md rounded-md border border-border bg-background px-3 text-body text-foreground"
                        />
                     </div>
                     {createFailure ? (
                        <p role="alert" className="mt-4 mb-0 text-body text-destructive">
                           {createFailure}
                        </p>
                     ) : null}
                     <div className="mt-6 flex flex-wrap items-center gap-3">
                        <Button type="button" className="min-h-11" disabled={rounds.length === 0 || creating} aria-busy={creating || undefined} onClick={create}>
                           {creating ? "Creating…" : "Create the mock"}
                        </Button>
                        <p className="m-0 text-supporting text-muted-foreground">Creating writes the plan in one piece — the clock stays still.</p>
                     </div>
                  </section>
               </div>
            </>
         ) : null}
      </Shell>
   );
}
