"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { MixedMock, MixedMockRound, MockInterviewRoundGuidance, PrepCategory } from "@/lib/preparation/types";
import { MOCK_ROUND_STATE_TEXT, MOCK_ROUND_TYPE_TEXT } from "@/lib/preparation/mock-display";
import { MockBeginRound } from "./MockBeginRound";
import { clockText, remainingNow } from "@/lib/preparation/mock-clock";
import { roundSurfaceAvailable } from "@/lib/preparation/mock-surface";

/**
 * The in-round cockpit inside one open mock's page (the mock-rounds contract amendment): the continuous
 * whole-mock clock, where every round stands, the written time-use steps for the round in hand, and the
 * round-lifecycle acts — finish (coding and Behavioral only), skip, end the round. The clock never blocks
 * anything: zero reads as time up and every control still works, nothing starts by itself between rounds,
 * and gaps count in the one clock.
 *
 * Beginning a round activates it inside the practice surface's own create transaction (the amendment's
 * canonical start): the Begin control passes the round wrapper id with the start call, a failure activates
 * nothing, and nothing ever auto-starts. The time-use steps come from the content read, which is not on
 * backend dev: with a live backend they stay absent rather than substituted. During a round this screen
 * serves no answer, checklist, rubric or model feedback — only the learner-revealed written steps.
 */

/** Where the round's own work happens — the round frame never holds the work itself. */
export function roundWorkHref(category: PrepCategory): string {
   if (category === "coding") return "/prepare/dsa";
   if (category === "behavioral") return "/prepare/behavioral";
   return "/practice";
}

function useNow(active: boolean): number {
   const [now, setNow] = useState(() => Date.now());
   useEffect(() => {
      if (!active) return;
      const timer = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(timer);
   }, [active]);
   return now;
}

function guidanceFor(guidance: MockInterviewRoundGuidance[] | null, round: MixedMockRound): MockInterviewRoundGuidance | null {
   if (!guidance) return null;
   // The content vocabulary calls a coding round `dsa_coding`; design round types carry their own names.
   const wanted = round.category === "coding" ? ["dsa_coding", "coding"] : [round.category];
   return guidance.find((entry) => wanted.includes(entry.round_type)) ?? null;
}

/**
 * The active round's own work link. The round wrapper detail carries the linked authoritative record once the
 * activation created it, so returning to the cockpit reopens the exact question, attempt or Behavioral session —
 * never just the category homepage. When the detail cannot be read or nothing is linked, the generic surface link
 * below remains the only offer, and nothing is promised.
 */
function MockResumeWork({ round, repository }: { round: MixedMockRound; repository: PreparationRepository }) {
   /* The same availability rule as the begin control: never link into a surface this deployment cannot host. */
   const surfaceAvailable = roundSurfaceAvailable(round.category);
   const [href, setHref] = useState<string | null>(null);
   useEffect(() => {
      let live = true;
      repository
         .readMockSession(round.mock_session_id)
         .then((detail) => {
            if (!live) return;
            const link = detail.link;
            if (!link || !link.available) return;
            if (link.kind === "technical_practice_attempt") {
               setHref(`/practice/attempts/${encodeURIComponent(link.id)}`);
            } else if (link.kind === "behavioral_practice_session") {
               setHref(`/prepare/behavioral?practice_session=${encodeURIComponent(link.id)}`);
            } else if (link.kind === "external_coding_problem" && detail.question_reference?.kind === "dsa_bank_question") {
               setHref(`/prepare/dsa/questions/${encodeURIComponent(detail.question_reference.id)}`);
            }
         })
         .catch(() => {});
      return () => {
         live = false;
      };
   }, [repository, round.mock_session_id]);
   if (!href || !surfaceAvailable) return null;
   return (
      <>
         {" · "}
         <Link href={href} prefetch={false} className="underline underline-offset-4">
            Reopen the round&apos;s own work
         </Link>
      </>
   );
}

export function MockRoundCockpit({ mock, repository, guidance, onChanged }: { mock: MixedMock; repository: PreparationRepository; guidance: MockInterviewRoundGuidance[] | null; onChanged: (mock: MixedMock) => void }) {
   const clockRunning = mock.timing.started_at !== null;
   const now = useNow(clockRunning && !mock.timing.expired);
   const remaining = clockRunning ? remainingNow(mock.timing.expires_at, now) : null;
   const [busyKey, setBusyKey] = useState<string | null>(null);
   const [failed, setFailed] = useState<string | null>(null);

   const act = useCallback(
      async (key: string, run: () => Promise<unknown>, readBack: boolean) => {
         if (busyKey) return;
         setBusyKey(key);
         setFailed(null);
         try {
            if (readBack) {
               onChanged((await run()) as MixedMock);
            } else {
               await run();
               onChanged(await repository.readMixedMock(mock.id));
            }
         } catch (error) {
            // The write may have landed before its answer was lost, so never claim nothing changed on a
            // lost answer: re-read the authoritative mock so the screen shows what truly stands, and only
            // a definite refusal — the server read the write and rejected it — may say nothing changed.
            try {
               onChanged(await repository.readMixedMock(mock.id));
            } catch {
               // The re-read failing too changes nothing about what the failure means.
            }
            const definite = error instanceof PreparationReadError && error.status !== null && error.status >= 400 && error.status < 500;
            setFailed(definite ? `${key}:definite` : `${key}:unconfirmed`);
         } finally {
            setBusyKey(null);
         }
      },
      [busyKey, mock.id, repository, onChanged],
   );

   const finishRound = (round: MixedMockRound) => act(`finish-${round.position}`, () => repository.completeMockSession(round.mock_session_id), false);
   const skipRound = (round: MixedMockRound) => act(`skip-${round.position}`, () => repository.skipMockRound(mock.id, round.position), true);
   const stopRound = (round: MixedMockRound) => act(`stop-${round.position}`, () => repository.stopMockSession(round.mock_session_id), false);

   return (
      <section aria-label="This mock while it runs" className="mt-8 rounded-md border border-border px-5 py-5">
         <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            <h2 className="m-0 text-heading">While it runs.</h2>
            {clockRunning ? (
               <p className="m-0 text-body text-foreground" role="timer" aria-live="off">
                  <span className="font-medium tabular-nums">{remaining !== null ? clockText(remaining) : "—"}</span>{" "}
                  <span className="text-muted-foreground">{remaining !== null && remaining <= 0 ? "— time is up. Nothing stops you; finish in your own time." : "left on the whole mock"}</span>
               </p>
            ) : (
               <p className="m-0 text-body text-muted-foreground">The clock starts when you begin the first round — never before, and it does not stop between rounds.</p>
            )}
         </div>
         <ol className="m-0 mt-4 list-none p-0">
            {mock.rounds.map((round, index) => {
               const isCurrent = mock.current_position === round.position && (round.state === "pending" || round.state === "active");
               const steps = isCurrent ? guidanceFor(guidance, round) : null;
               return (
                  <li key={round.position} aria-current={isCurrent ? "step" : undefined} className="border-t border-border py-4 first:border-t-0 first:pt-0">
                     <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <p className="m-0 text-body font-medium text-foreground">
                           {index + 1}. {MOCK_ROUND_TYPE_TEXT[round.category]} · {round.duration_minutes} min
                        </p>
                        <p className="m-0 text-supporting text-muted-foreground">{MOCK_ROUND_STATE_TEXT[round.state]}</p>
                     </div>
                     {isCurrent ? (
                        <div className="mt-3">
                           <p className="m-0 text-body text-muted-foreground">
                              The work itself lives in Practice — this page keeps the clock and the round.{" "}
                              <Link href={roundWorkHref(round.category)} prefetch={false} className="underline underline-offset-4">
                                 Open the round&apos;s practice surface
                              </Link>
                              {round.state === "active" ? <MockResumeWork round={round} repository={repository} /> : null}
                              . Leaving never pauses anything: the clock keeps running while you are away.
                           </p>
                           {steps ? (
                              <div className="mt-3">
                                 <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">Using the time</p>
                                 <ol className="m-0 mt-2 list-decimal pl-5 text-body text-foreground">
                                    {steps.time_use_steps.map((step, stepIndex) => (
                                       <li key={stepIndex} className="mt-1 first:mt-0">
                                          {step}
                                       </li>
                                    ))}
                                 </ol>
                              </div>
                           ) : null}
                           {round.state === "pending" && round.available ? (
                              <MockBeginRound
                                 mock={mock}
                                 round={round}
                                 repository={repository}
                                 onActivated={() => {
                                    void repository.readMixedMock(mock.id).then(onChanged, () => {});
                                 }}
                              />
                           ) : null}
                           <div className="mt-3 flex flex-wrap items-center gap-3">
                              {round.state === "active" && (round.category === "coding" || round.category === "behavioral") ? (
                                 <Button type="button" variant="outline" className="min-h-11" disabled={busyKey !== null} onClick={() => finishRound(round)}>
                                    Finish this round
                                 </Button>
                              ) : null}
                              {round.state === "pending" ? (
                                 <Button type="button" variant="outline" className="min-h-11" disabled={busyKey !== null} onClick={() => skipRound(round)}>
                                    Skip this round
                                 </Button>
                              ) : null}
                              {round.state === "active" ? (
                                 <Button type="button" variant="ghost" className="min-h-11 text-destructive" disabled={busyKey !== null} onClick={() => stopRound(round)}>
                                    End the round
                                 </Button>
                              ) : null}
                           </div>
                           {failed && (failed.startsWith(`finish-${round.position}:`) || failed.startsWith(`skip-${round.position}:`) || failed.startsWith(`stop-${round.position}:`)) ? (
                              <p role="alert" className="mt-2 mb-0 text-supporting text-destructive">
                                 {failed.endsWith(":definite")
                                    ? "That did not go through. Nothing changed — try again."
                                    : "We could not confirm whether that went through — the write may have. The mock was read again and shows as it stands now; check how the round reads before you try again."}
                              </p>
                           ) : null}
                        </div>
                     ) : null}
                  </li>
               );
            })}
         </ol>
      </section>
   );
}
