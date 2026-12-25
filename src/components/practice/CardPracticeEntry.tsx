"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { practiceEnabled } from "@/lib/practice-flag";
import type { Seniority } from "@/lib/practice-workspace/types";
import { useBoundPractice, useKeyedSession, type PracticeSession } from "@/components/practice-workspace/practiceSession";
import { StartPracticeDialog } from "@/components/practice-workspace/StartPracticeDialog";

const KNOWN: readonly Seniority[] = ["junior", "mid", "senior", "staff", "principal"];

interface CardsState {
   session: PracticeSession | null;
   /** The learner's active attempt by Problem content id, read once for the whole list; null until the read answers. */
   resume: ReadonlyMap<string, string> | null;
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
   if (owner === undefined) return <CardsContext.Provider value={{ session: null, resume: null }}>{children}</CardsContext.Provider>;
   return (
      <ProviderSession key={generation} apiUrl={apiUrl} owner={owner ?? null} signedOut={owner === null} getAccessToken={getAccessToken} fetch={fetchImpl}>
         {children}
      </ProviderSession>
   );
}

function ProviderSession({ apiUrl, owner, signedOut, getAccessToken, fetch: fetchImpl, children }: Omit<PracticeCardsProviderProps, "children"> & { owner: string | null; signedOut: boolean; children: ReactNode }) {
   const session = useBoundPractice({ apiUrl, owner, getAccessToken, fetch: fetchImpl });
   const [resume, setResume] = useState<ReadonlyMap<string, string> | null>(null);

   useEffect(() => {
      if (!practiceEnabled() || signedOut || !session) return;
      let current = true;
      void session.client.listAttempts({ status: "active", limit: 200 }, { signal: session.signal }).then((result) => {
         if (!current || session.signal.aborted || result.status !== "ok") return;
         const map = new Map<string, string>();
         for (const item of result.data.items) if (!map.has(item.content_id)) map.set(item.content_id, item.id);
         setResume(map);
      });
      return () => {
         current = false;
      };
   }, [session, signedOut]);

   return <CardsContext.Provider value={{ session: practiceEnabled() && !signedOut ? session : null, resume }}>{children}</CardsContext.Provider>;
}

type Check =
   | { kind: "idle" }
   | { kind: "checking" }
   | { kind: "ready"; seniorities: readonly Seniority[]; aiAvailable: boolean }
   | { kind: "not-ready" }
   | { kind: "unavailable" }
   | { kind: "failed" };

/**
 * The direct practice action on one Problem card (spec §5.4 correction direction: reaching Practice from Problems).
 * An active attempt is a Resume link straight into the workspace. Otherwise Practise checks the Problem's capability
 * on the click — never on the card's render, so a page of cards asks nothing until the learner means it — and opens
 * the start dialog with the server's own seniority list. A Problem that is not ready, a service that is unavailable
 * and a check that fails each say so in place; none of them invents an entry.
 */
export function CardPracticeEntry({ contentId }: { contentId: string }) {
   const state = useContext(CardsContext);
   const [check, setCheck] = useState<Check>({ kind: "idle" });
   if (!state?.session) return null;
   const { session, resume } = state;

   const attemptId = resume?.get(contentId) ?? null;
   if (attemptId) {
      return (
         <div className="relative z-10 mt-3 flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/practice/attempts/${encodeURIComponent(attemptId)}`} prefetch={false}>
                  Resume practice
               </Link>
            </Button>
         </div>
      );
   }

   async function run(client: NonNullable<typeof session>["client"], signal: AbortSignal) {
      setCheck({ kind: "checking" });
      const capability = await client.capability(contentId, { signal });
      if (signal.aborted) return;
      if (capability.status !== "ok") {
         setCheck(capability.status === "unauthenticated" ? { kind: "unavailable" } : { kind: "failed" });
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
         <div className="relative z-10 mt-3 flex flex-wrap items-center gap-2" data-card-practice="">
            <StartPracticeDialog
               contentId={contentId}
               seniorities={check.seniorities}
               aiAvailable={check.aiAvailable}
               client={session!.client}
               signal={session!.signal}
               initialOpen
               trigger={
                  <Button type="button" variant="outline" className="min-h-11">
                     Practise
                  </Button>
               }
            />
         </div>
      );
   }

   if (check.kind === "not-ready") {
      return <p className="relative z-10 m-0 mt-3 text-supporting text-muted-foreground">Practice is not available for this Problem yet.</p>;
   }
   if (check.kind === "unavailable") {
      return <p className="relative z-10 m-0 mt-3 text-supporting text-muted-foreground">Practice is not currently available for your account.</p>;
   }

   return (
      <div className="relative z-10 mt-3 flex flex-wrap items-center gap-2" data-card-practice="">
         <Button type="button" variant="outline" className="min-h-11" disabled={check.kind === "checking"} onClick={() => void run(session!.client, session!.signal)}>
            {check.kind === "checking" ? "Checking…" : "Practise"}
         </Button>
         {check.kind === "failed" ? <p className="m-0 text-supporting text-muted-foreground">The check failed; try again.</p> : null}
      </div>
   );
}
