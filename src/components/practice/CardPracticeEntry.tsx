"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { practiceEnabled } from "@/lib/practice-flag";
import type { Seniority } from "@/lib/practice-workspace/types";
import { useBoundPractice, useKeyedSession, type PracticeSession } from "@/components/practice-workspace/practiceSession";
import { StartPracticeDialog } from "@/components/practice-workspace/StartPracticeDialog";

const KNOWN: readonly Seniority[] = ["junior", "mid", "senior", "staff", "principal"];
/** The attempts list accepts at most 50 a page; a page cap keeps a broken cursor from looping forever. */
const PAGE = 50;
const MAX_PAGES = 20;

type ResumeRead =
   | { kind: "pending" }
   | { kind: "failed" }
   | { kind: "off" }
   | { kind: "ok"; map: ReadonlyMap<string, { attemptId: string; stagesDone: number; stagesTotal: number }> };

interface CardsState {
   session: PracticeSession | null;
   /** The learner's active attempts, read once for the whole list: pending until the read answers, off when practice is off. */
   resume: ResumeRead;
   /** Sets the batched read back to pending and runs it again — the only way a failed shared read is retried. */
   retry: () => void;
}

const CardsContext = createContext<CardsState | null>(null);

/**
 * One practice read for a whole list of Problem cards: the signed-in learner's active attempts, so a card can offer
 * Resume without a round trip of its own. Signed-out visitors and a missing API read nothing — the cards stay pure
 * discovery, exactly as a signed-out /practice page reads today.
 */
export interface PracticeCardsProviderProps {
   apiUrl: string | null;
   children: ReactNode;
   getAccessToken?: () => Promise<string | null>;
   fetch?: typeof fetch;
   owner?: string | null;
}

export function PracticeCardsProvider({ apiUrl, children, getAccessToken, fetch: fetchImpl, owner: given }: PracticeCardsProviderProps) {
   const { generation, owner } = useKeyedSession(given);
   // One stable outer component from the first render: resolving the session must never remount the card list
   // underneath it (a remount blanks every card for a frame — and races any measurement of them).
   return (
      <ProviderSession key={generation} apiUrl={apiUrl} owner={owner ?? null} signedOut={owner === null} pending={owner === undefined} getAccessToken={getAccessToken} fetch={fetchImpl}>
         {children}
      </ProviderSession>
   );
}

function ProviderSession({ apiUrl, owner, signedOut, pending = false, getAccessToken, fetch: fetchImpl, children }: Omit<PracticeCardsProviderProps, "children"> & { owner: string | null; signedOut: boolean; pending?: boolean; children: ReactNode }) {
   const session = useBoundPractice({ apiUrl, owner, getAccessToken, fetch: fetchImpl });
   const [resume, setResume] = useState<ResumeRead>({ kind: "pending" });
   const [reads, setReads] = useState(0);

   useEffect(() => {
      // While the session owner is unknown the read must not start at all: it would run once bound to nobody and again
      // once the owner arrives, and the first answer could leave a stale failure behind the second.
      if (pending || !practiceEnabled() || signedOut || !session) return;
      let current = true;
      void (async () => {
         const map = new Map<string, { attemptId: string; stagesDone: number; stagesTotal: number; updated: string }>();
         let cursor: string | undefined;
         for (let page = 0; page < MAX_PAGES; page += 1) {
            const result = await session.client.listAttempts({ status: "active", limit: PAGE, cursor }, { signal: session.signal });
            if (!current || session.signal.aborted) return;
            if (result.status === "disabled") {
               setResume({ kind: "off" });
               return;
            }
            if (result.status !== "ok") {
               setResume({ kind: "failed" });
               return;
            }
            for (const item of result.data.items) {
               const existing = map.get(item.content_id);
               // Two open attempts on one Problem: Resume belongs to the one the learner touched last, whatever
               // order the pages arrive in, so a newer update always wins the slot.
               if (!existing || item.updated_at > existing.updated) map.set(item.content_id, { attemptId: item.id, stagesDone: item.stages_done, stagesTotal: item.stages_total, updated: item.updated_at });
            }
            if (!result.data.next_cursor) break;
            cursor = result.data.next_cursor;
         }
         if (current && !session.signal.aborted) setResume({ kind: "ok", map });
      })();
      return () => {
         current = false;
      };
   }, [session, signedOut, pending, reads]);

   // A failed batched read never hides Resume for good: retrying sets the read back to pending and runs it again,
   // and every surface riding the provider — the rows, the card — follows the one answer.
   const retry = () => {
      setResume({ kind: "pending" });
      setReads((count) => count + 1);
   };

   return <CardsContext.Provider value={{ session: practiceEnabled() && !signedOut && !pending ? session : null, resume, retry }}>{children}</CardsContext.Provider>;
}

/** The shared list-level practice state, for the sibling surfaces that ride the same batched read (the Track sidebar's rows). */
export function usePracticeCardsState(): CardsState | null {
   return useContext(CardsContext);
}

type Check =
   | { kind: "idle" }
   | { kind: "checking" }
   | { kind: "ready"; seniorities: readonly Seniority[]; aiAvailable: boolean }
   | { kind: "resume"; attemptId: string }
   | { kind: "not-ready" }
   | { kind: "unavailable" }
   | { kind: "session-ended" }
   | { kind: "failed" };

/**
 * The direct practice action on one Problem card (spec §5.4 correction direction: reaching Practice from Problems).
 * An active attempt is a Resume link straight into the workspace. Otherwise Practise checks the Problem's capability
 * on the click — never on the card's render, so a page of cards asks nothing until the learner means it — and opens
 * the start dialog with the server's own seniority list. Until the list read answers there is no action at all, and
 * when it failed the click first asks for this Problem's own active attempt, so a learner never starts a second
 * attempt over a running one. A Problem that is not ready, a service that is unavailable and a check that fails each
 * say so in place; none of them invents an entry.
 */
export function CardPracticeEntry({ contentId, title, access }: { contentId: string; title: string; access?: string }) {
   const state = useContext(CardsContext);
   const [check, setCheck] = useState<Check>({ kind: "idle" });
   // Only Free Problems can be practised today: a Premium card shows the Open Problem link and nothing else.
   if (access && access !== "free") return null;
   if (!state?.session) return null;
   const { session, resume } = state;

   if (resume.kind === "pending" || resume.kind === "off") return null;

   const practiseLabel = `Practise ${title}`;
   const resumeLabel = `Resume practice: ${title}`;

   if (check.kind === "resume") {
      return (
         <div className="pointer-events-none relative z-10 mt-3 flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" className="pointer-events-auto min-h-11">
               <Link href={`/practice/attempts/${encodeURIComponent(check.attemptId)}`} prefetch={false} aria-label={resumeLabel}>
                  Resume practice
               </Link>
            </Button>
         </div>
      );
   }

   if (resume.kind === "ok" && check.kind === "idle") {
      const active = resume.map.get(contentId);
      if (active) {
         // The owner-approved wording: the progress in words, straight from the attempts list — no extra read.
         const progress = active.stagesTotal > 0 ? `In progress · ${active.stagesDone} of ${active.stagesTotal} stages done` : "In progress";
         return (
            <div className="pointer-events-none relative z-10 mt-3 flex flex-wrap items-center gap-2">
               <Button asChild variant="outline" className="pointer-events-auto min-h-11">
                  <Link href={`/practice/attempts/${encodeURIComponent(active.attemptId)}`} prefetch={false} aria-label={resumeLabel}>
                     Resume practice
                  </Link>
               </Button>
               {/* The progress always sits under the button, never beside it — however short the line is (design review, #241). */}
               <p className="m-0 basis-full text-supporting text-muted-foreground">{progress}</p>
            </div>
         );
      }
   }

   async function run(client: NonNullable<typeof session>["client"], signal: AbortSignal) {
      setCheck({ kind: "checking" });
      if (resume.kind === "failed") {
         // The list read failed, so the card does not know whether this Problem already has an active attempt:
         // ask for this Problem's own before anything else, or the learner could start a second one over it.
         const active = await client.listAttempts({ contentId, status: "active", limit: 1 }, { signal });
         if (signal.aborted) return;
         if (active.status === "disabled") {
            setCheck({ kind: "unavailable" });
            return;
         }
         if (active.status === "unauthenticated") {
            setCheck({ kind: "session-ended" });
            return;
         }
         if (active.status !== "ok") {
            setCheck({ kind: "failed" });
            return;
         }
         const open = active.data.items[0];
         if (open) {
            setCheck({ kind: "resume", attemptId: open.id });
            return;
         }
      }
      const capability = await client.capability(contentId, { signal });
      if (signal.aborted) return;
      if (capability.status !== "ok") {
         setCheck(capability.status === "unauthenticated" ? { kind: "session-ended" } : capability.status === "disabled" ? { kind: "unavailable" } : { kind: "failed" });
         return;
      }
      if (!capability.data.practice_available || !capability.data.practice_ready) {
         setCheck(capability.data.practice_available ? { kind: "not-ready" } : { kind: "unavailable" });
         return;
      }
      const seniorities = (Array.isArray(capability.data.seniorities) ? capability.data.seniorities : []).filter((value): value is Seniority => (KNOWN as readonly string[]).includes(value));
      if (seniorities.length === 0) {
         setCheck({ kind: "not-ready" });
         return;
      }
      setCheck({ kind: "ready", seniorities, aiAvailable: capability.data.ai_available });
   }

   if (check.kind === "ready") {
      return (
         <div className="pointer-events-none relative z-10 mt-3 flex flex-wrap items-center gap-2" data-card-practice="">
            <StartPracticeDialog
               contentId={contentId}
               seniorities={check.seniorities}
               aiAvailable={check.aiAvailable}
               client={session!.client}
               signal={session!.signal}
               initialOpen
               trigger={
                  <Button type="button" variant="outline" className="pointer-events-auto min-h-11" aria-label={practiseLabel}>
                     Practise
                  </Button>
               }
            />
         </div>
      );
   }

   // The not-ready, unavailable and failed states keep the button mounted with aria-disabled, so keyboard focus
   // never drops off the card when the answer arrives; the message is a live status next to it.
   const message =
      check.kind === "not-ready"
         ? "Practice is not available for this Problem yet."
         : check.kind === "unavailable"
           ? "Practice is not available right now."
           : check.kind === "session-ended"
             ? "Your session has ended. Sign in again to start practice."
             : check.kind === "failed"
               ? "The check failed; try again."
               : null;

   return (
      <div className="pointer-events-none relative z-10 mt-3 flex flex-wrap items-center gap-2" data-card-practice="">
         <Button
            type="button"
            variant="outline"
            className="pointer-events-auto min-h-11"
            aria-label={practiseLabel}
            aria-disabled={check.kind === "not-ready" || check.kind === "unavailable" || check.kind === "session-ended" || check.kind === "checking" || undefined}
            onClick={() => {
               if (check.kind === "not-ready" || check.kind === "unavailable" || check.kind === "session-ended" || check.kind === "checking") return;
               void run(session!.client, session!.signal);
            }}
         >
            {check.kind === "checking" ? "Checking…" : "Practise"}
         </Button>
         {check.kind === "checking" ? (
            // The button's accessible name is fixed to the Problem, so the busy state would be silent: announce it.
            <p role="status" className="sr-only">
               Checking whether you can practise this Problem…
            </p>
         ) : null}
         {message ? (
            <p role="status" className="m-0 text-supporting text-muted-foreground">
               {message}
            </p>
         ) : null}
      </div>
   );
}
