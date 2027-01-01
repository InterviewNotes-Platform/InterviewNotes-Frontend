"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useBoundPractice } from "@/components/practice-workspace/practiceSession";
import { StartPracticeDialog } from "@/components/practice-workspace/StartPracticeDialog";
import { createBehavioralClient, type BehavioralClient } from "@/lib/behavioral-v2/client";
import { dsaRepository } from "@/lib/preparation/dsa";
import type { DsaRepository } from "@/lib/preparation/dsa-repository";
import type { MixedMock, MixedMockRound, MockQuestionReference } from "@/lib/preparation/types";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { roundSurfaceAvailable } from "@/lib/preparation/mock-surface";
import { createClient } from "@/lib/supabase/client";

const PLAN_REFUSAL = "Starting a round inside a multi-round mock needs the paid plan. Your practice work outside mocks is unchanged.";

type Step =
   | { kind: "idle" }
   | { kind: "busy" }
   | { kind: "no-reference" }
   | { kind: "choice"; questionId: string; candidates: { row_id: string; url: string; title: string | null; status: string; created_at: string }[] }
   | { kind: "failed"; message: string };

/**
 * Beginning one pending round (contract amendment §4): the activation rides inside the practice surface's own
 * authoritative create transaction — the round wrapper id goes with the start call, never a second write. A failure
 * activates nothing, so retrying the same click is always safe. Nothing here starts the work itself: the learner is
 * navigated to the surface once the round is active, exactly as the amendment's canonical start semantics say.
 *
 * Wiring honesty: a round whose question reference is not yet resolved cannot begin here — choosing the question for
 * the learner is the server's resolution step, and this build does not wire it; the round stays pending and the screen
 * says so. The whole-mock clock starts when the first activation lands, never before.
 */
export function MockBeginRound({
   mock,
   round,
   repository,
   dsa,
   behavioral,
   practiceSession,
   onActivated,
}: {
   mock: MixedMock;
   round: MixedMockRound;
   repository: PreparationRepository;
   dsa?: DsaRepository | null;
   behavioral?: BehavioralClient | null;
   /** Test injection for the design begin practice binding; production binds the signed-in session itself. */
   practiceSession?: import("@/components/practice-workspace/practiceSession").PracticeSession | null;
   onActivated: () => void;
}) {
   const router = useRouter();
   const [step, setStep] = useState<Step>({ kind: "idle" });
   const busy = step.kind === "busy";

   /* A lost answer is never read as a lost round: the activation may already have landed, so the mock is
      re-read before anything is said. Active means the round began — the cockpit refreshes and the learner
      is told so; anything else gets the unconfirmed wording, which never claims nothing was started. */
   async function reportUnconfirmed() {
      try {
         const fresh = await repository.readMixedMock(mock.id);
         const current = fresh.rounds.find((candidate) => candidate.position === round.position);
         if (current?.state === "active") {
            onActivated();
            setStep({ kind: "failed", message: "The round reads in progress — it began. Open its practice surface when you are ready." });
            return;
         }
      } catch {
         // The re-read failing changes nothing about what is said: the outcome is unconfirmed either way.
      }
      setStep({ kind: "failed", message: "We could not confirm whether the round began. It may have — check how the round reads before you try again." });
   }

   async function beginCoding(dsaRepo: DsaRepository, reference: Extract<MockQuestionReference, { kind: "dsa_bank_question" }>, decision?: "fresh" | "link", rowId?: string) {
      setStep({ kind: "busy" });
      try {
         const answer = await dsaRepo.startQuestion(reference.id, {
            mockSessionId: round.mock_session_id,
            ...(decision ? { decision, rowId } : {}),
         });
         if (answer.outcome === "choice_required") {
            setStep({ kind: "choice", questionId: reference.id, candidates: answer.candidates });
            return;
         }
         onActivated();
         router.push(`/prepare/dsa/questions/${encodeURIComponent(reference.id)}`);
      } catch (failure) {
         const status = (failure as { status?: number | null })?.status;
         if (status === 402) {
            setStep({ kind: "failed", message: PLAN_REFUSAL });
         } else if ((failure as { unauthenticated?: boolean })?.unauthenticated) {
            setStep({ kind: "failed", message: "Your session has ended. Sign in again to begin the round." });
         } else {
            await reportUnconfirmed();
         }
      }
   }

   async function beginBehavioral(client: BehavioralClient) {
      setStep({ kind: "busy" });
      const answer = await client.createPracticeSession({ mode: "text", turns: [], preparation_mock_session_id: round.mock_session_id });
      if (answer.status === "ok") {
         onActivated();
         router.push(`/prepare/behavioral?practice_session=${encodeURIComponent(answer.data.id)}`);
         return;
      }
      if (answer.status === "unauthenticated") {
         setStep({ kind: "failed", message: "Your session has ended. Sign in again to begin the round." });
         return;
      }
      // The behavioral create's refusal is the status-based one: HTTP 402 `subscription_required`, mapped by the
      // client onto the entitlement shape. The 422 field error belongs to the technical attempt route alone.
      if (answer.status === "entitlement" && answer.code === "subscription_required") {
         setStep({ kind: "failed", message: PLAN_REFUSAL });
         return;
      }
      await reportUnconfirmed();
   }

   async function begin() {
      if (busy) return;
      // Design rounds carry their own begin control (the practice start dialog below); this path is coding and behavioral.
      if (round.category !== "coding" && round.category !== "behavioral") return;
      setStep({ kind: "busy" });
      let reference: MockQuestionReference | null = null;
      try {
         const detail = await repository.readMockSession(round.mock_session_id);
         reference = detail.question_reference ?? null;
      } catch {
         setStep({ kind: "failed", message: "We could not read the round. Nothing was started — try again." });
         return;
      }
      if (round.category === "coding") {
         const dsaRepo = dsa !== undefined ? dsa : dsaRepository();
         if (!dsaRepo) {
            setStep({ kind: "failed", message: "We could not begin the round. Nothing was started — try again." });
            return;
         }
         if (reference?.kind !== "dsa_bank_question") {
            setStep({ kind: "no-reference" });
            return;
         }
         await beginCoding(dsaRepo, reference);
         return;
      }
      const client = behavioral !== undefined ? behavioral : productionBehavioral();
      if (!client) {
         setStep({ kind: "failed", message: "We could not begin the round. Nothing was started — try again." });
         return;
      }
      await beginBehavioral(client);
   }

   async function choose(decision: "fresh" | "link", rowId?: string) {
      if (step.kind !== "choice" || busy) return;
      const dsaRepo = dsa !== undefined ? dsa : dsaRepository();
      if (!dsaRepo) return;
      await beginCoding(dsaRepo, { kind: "dsa_bank_question", id: step.questionId }, decision, rowId);
   }

   /* The destination surface decides whether a round can start here at all: flag-off — or the Behavioral in-browser
      fake, where an API-created session can never exist — means activating would run the clock against a not-found
      page. Nothing is activated, the round stays pending, and Skip remains offered beside this line. */
   if (!roundSurfaceAvailable(round.category)) {
      return (
         <p className="m-0 mt-3 text-supporting text-muted-foreground">
            This round cannot be started here yet — its practice surface is not available in this deployment. Nothing was started.
         </p>
      );
   }

   if (round.category === "system_design" || round.category === "low_level_design" || round.category === "ml_system_design") {
      return <DesignBegin mock={mock} round={round} repository={repository} practiceSession={practiceSession} onActivated={onActivated} />;
   }

   return (
      <div className="mt-3">
         {step.kind === "choice" ? (
            <div>
               <p className="m-0 text-body text-foreground">You have tracked this question before. Link that work to the round, or start fresh?</p>
               <ul className="m-0 mt-2 grid gap-2 pl-0">
                  {step.candidates.map((candidate) => (
                     <li key={candidate.row_id} className="flex flex-wrap items-center gap-3">
                        <span className="text-body text-muted-foreground">{candidate.title ?? candidate.url}</span>
                        <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => choose("link", candidate.row_id)}>
                           Link this work
                        </Button>
                     </li>
                  ))}
               </ul>
               <Button type="button" variant="ghost" className="mt-2 min-h-11" disabled={busy} onClick={() => choose("fresh")}>
                  Start fresh instead
               </Button>
            </div>
         ) : (
            <Button type="button" className="min-h-11" disabled={busy} onClick={() => void begin()}>
               {busy ? "Beginning…" : "Begin the round"}
            </Button>
         )}
         {step.kind === "no-reference" ? (
            <p role="alert" className="mt-2 mb-0 text-supporting text-muted-foreground">
               This round&apos;s question is not assigned yet. Choosing it for you is not wired in this build — the round stays as it is.
            </p>
         ) : null}
         {step.kind === "failed" ? (
            <p role="alert" className="mt-2 mb-0 text-supporting text-destructive">
               {step.message}
            </p>
         ) : null}
      </div>
   );
}

function productionBehavioral(): BehavioralClient | null {
   const baseUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
   if (!baseUrl) return null;
   return createBehavioralClient({
      baseUrl,
      getAccessToken: async () => {
         const { data } = await createClient().auth.getSession();
         return data.session?.access_token ?? null;
      },
   });
}

/**
 * A design round's begin: the ordinary practice start, driven into interview shape with the round's minutes, the
 * activation riding the same create. The dialog is the practice surface's own — level choice, the practice-data
 * acknowledgement when the server asks for one, and the paid-plan refusal all read exactly as they do outside mocks.
 */
function DesignBegin({
   mock,
   round,
   repository,
   practiceSession,
   onActivated,
}: {
   mock: MixedMock;
   round: MixedMockRound;
   repository: PreparationRepository;
   practiceSession?: import("@/components/practice-workspace/practiceSession").PracticeSession | null;
   onActivated: () => void;
}) {
   const bound = useBoundPractice({ apiUrl: process.env.NEXT_PUBLIC_API_URL?.trim() ?? null, owner: null });
   const session = practiceSession !== undefined ? practiceSession : bound;
   const [reference, setReference] = useState<{ contentId: string } | { kind: "no-reference" } | { kind: "failed" } | null>(null);
   const [capability, setCapability] = useState<{ seniorities: readonly import("@/lib/practice-workspace/types").Seniority[]; ready: boolean } | null>(null);
   const [reading, setReading] = useState(false);

   async function open() {
      if (!session || reading) return;
      setReading(true);
      try {
         const detail = await repository.readMockSession(round.mock_session_id);
         const ref = detail.question_reference;
         if (ref?.kind !== "catalog_item") {
            setReference({ kind: "no-reference" });
            return;
         }
         const answer = await session.client.capability(ref.id, { signal: session.signal });
         if (answer.status !== "ok" || !answer.data.practice_ready) {
            setReference({ kind: "failed" });
            return;
         }
         setReference({ contentId: ref.id });
         setCapability({ seniorities: answer.data.seniorities, ready: true });
      } catch {
         setReference({ kind: "failed" });
      } finally {
         setReading(false);
      }
   }

   if (!session) return null;

   if (capability && reference && "contentId" in reference) {
      return (
         <div className="mt-3">
            <StartPracticeDialog
               contentId={reference.contentId}
               seniorities={capability.seniorities}
               client={session.client}
               signal={session.signal}
               initialOpen
               mockActivation={{ mockSessionId: round.mock_session_id, timeLimitMinutes: round.duration_minutes }}
               trigger={
                  <Button type="button" className="min-h-11" disabled>
                     Begin the round
                  </Button>
               }
               onClosed={() => {
                  // A close without navigation leaves the round pending; the begin control comes back so the learner can try again.
                  setReference(null);
                  setCapability(null);
                  onActivated();
               }}
            />
            <p className="m-0 mt-2 text-supporting text-muted-foreground">The round begins as an interview-format attempt of {round.duration_minutes} minutes, inside the mock.</p>
         </div>
      );
   }

   return (
      <div className="mt-3">
         <Button type="button" className="min-h-11" disabled={reading} onClick={() => void open()}>
            {reading ? "Reading the round…" : "Begin the round"}
         </Button>
         {reference && "kind" in reference && reference.kind === "no-reference" ? (
            <p role="alert" className="mt-2 mb-0 text-supporting text-muted-foreground">
               This round&apos;s question is not assigned yet. Choosing it for you is not wired in this build — the round stays as it is.
            </p>
         ) : null}
         {reference && "kind" in reference && reference.kind === "failed" ? (
            <p role="alert" className="mt-2 mb-0 text-supporting text-destructive">
               We could not begin the round. Nothing was started — try again.
            </p>
         ) : null}
      </div>
   );
}
