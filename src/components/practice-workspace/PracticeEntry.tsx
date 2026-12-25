"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { SessionOwner } from "@/hooks/use-session-owner";
import { practiceEnabled } from "@/lib/practice-flag";
import type { Seniority } from "@/lib/practice-workspace/types";
import { useBoundPractice, useKeyedSession } from "./practiceSession";
import { StartPracticeDialog } from "./StartPracticeDialog";

export interface PracticeEntryProps {
   /** The Problem's `problem.<slug>` content ID. */
   contentId: string;
   apiUrl: string | null;
   /** The seniorities the Problem targets, from the reader's released sections; none means Practice is not offered here. */
   seniorities: readonly string[];
   getAccessToken?: () => Promise<string | null>;
   fetch?: typeof fetch;
   owner?: SessionOwner;
}

const KNOWN: readonly Seniority[] = ["junior", "mid", "senior", "staff", "principal"];

type Availability =
   | { kind: "checking" }
   | { kind: "ready" }
   | { kind: "not-ready" }
   | { kind: "service-unavailable" }
   | { kind: "check-failed" }
   | { kind: "signed-out" };

function readerHref(contentId: string): string {
   return /^problem\.[a-z0-9][a-z0-9._-]*$/.test(contentId) ? `/problems/${contentId.slice("problem.".length)}` : "/practice";
}

function Notice({ children }: { children: ReactNode }) {
   return (
      <div role="group" aria-label="Practice" data-practice-entry="" className="mt-6 flex flex-wrap items-center gap-3">
         {children}
      </div>
   );
}

function NoticeText({ children, role }: { children: ReactNode; role?: "status" }) {
   return (
      <p role={role} className="m-0 max-w-reading text-supporting text-pretty text-muted-foreground">
         {children}
      </p>
   );
}

/**
 * "Practise this Problem" on the reader. The backend capability answer alone can open practice; the frontend flag may only hide it.
 * When it cannot open, the reader still says why at the level the contract knows: sign-in is needed, this Problem is not released for
 * practice, the service is unavailable, or the check failed. No tag, category, entitlement or frontend flag is treated as permission.
 * Keyed to the signed-in user, so one user's answer is never shown to the next.
 */
export function PracticeEntry({ owner: given, ...props }: PracticeEntryProps) {
   const { generation, owner } = useKeyedSession(given);
   // Practice off on this site outranks every other state, signed-in or not: it still says so in place —
   // the worked design stays readable as today (§6) — and nothing is asked of the backend.
   if (!practiceEnabled()) {
      return (
         <Notice>
            <NoticeText>Practice isn&apos;t available here yet. You can study the worked design now.</NoticeText>
         </Notice>
      );
   }
   if (owner === undefined) return null;
   if (owner === null) {
      return (
         <Notice>
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/login?redirect=${encodeURIComponent(readerHref(props.contentId))}`} prefetch={false}>
                  Sign in to practise
               </Link>
            </Button>
         </Notice>
      );
   }
   return <EntrySession key={generation} owner={owner} {...props} />;
}

function EntrySession({ contentId, apiUrl, seniorities, getAccessToken, fetch: fetchImpl, owner }: Omit<PracticeEntryProps, "owner"> & { owner: string }) {
   const session = useBoundPractice({ apiUrl, getAccessToken, fetch: fetchImpl, owner });
   const [availability, setAvailability] = useState<Availability>({ kind: "checking" });
   const [checks, setChecks] = useState(0);
   const [resume, setResume] = useState<string | null>(null);
   const [underReview, setUnderReview] = useState<string | null>(null);
   const [seeAttempt, setSeeAttempt] = useState<string | null>(null);
   const [feedback, setFeedback] = useState<string | null>(null);
   // A-01: the server's own list of the seniorities the Problem offers wins over the reader-derived one when it is given.
   const [offered, setOffered] = useState<Seniority[] | null>(null);
   const [aiAvailable, setAiAvailable] = useState(false);
   const targeted = seniorities.filter((value): value is Seniority => (KNOWN as readonly string[]).includes(value));

   useEffect(() => {
      if (!session || targeted.length === 0) return;
      let current = true;
      (async () => {
         const capability = await session.client.capability(contentId, { signal: session.signal });
         if (!current) return;
         if (capability.status === "unauthenticated") {
            setAvailability({ kind: "signed-out" });
            return;
         }
         if (capability.status !== "ok") {
            setAvailability(capability.status === "disabled" || capability.status === "notFound" ? { kind: "service-unavailable" } : { kind: "check-failed" });
            return;
         }
         if (!capability.data.practice_available) {
            setAvailability({ kind: "service-unavailable" });
            return;
         }
         if (!capability.data.practice_ready) {
            setAvailability({ kind: "not-ready" });
            return;
         }
         const fromServer = (Array.isArray(capability.data.seniorities) ? capability.data.seniorities : []).filter((value): value is Seniority => (KNOWN as readonly string[]).includes(value));
         setOffered(fromServer.length > 0 ? fromServer : null);
         setAiAvailable(capability.data.ai_available);
         setAvailability({ kind: "ready" });
         // The newest attempts on this Problem drive the §6 rows: an active one is offered for resuming, one in
         // review replaces the start options, and feedback on an evaluated one is a link away. The read failing
         // changes nothing — the start options stand on their own.
         const list = await session.client.listAttempts({ contentId, limit: 10 }, { signal: session.signal });
         if (!current || list.status !== "ok") return;
         const recent = [...list.data.items].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
         const activeAttempt = recent.find((item) => item.status === "active");
         if (activeAttempt) setResume(activeAttempt.id);
         // The newest attempt decides the §6 rows; the server's list is already newest-first by creation. `submitted` is
         // final for a self-guided attempt — only an AI attempt goes on to `evaluating` — so a scan that treats any
         // recent `submitted` as under review would hide the start options for good, and one older `evaluating` attempt
         // would hide them behind a newer active one.
         const newest = list.data.items[0];
         if (newest?.status === "evaluating") setUnderReview(newest.id);
         if (newest?.status === "submitted" || newest?.status === "evaluation_failed") setSeeAttempt(newest.id);
         const evaluated = recent.find((item) => item.status === "evaluated");
         if (evaluated) setFeedback(evaluated.id);
      })();
      return () => {
         current = false;
      };
   }, [session, contentId, targeted.length, checks]);

   if (!session) return null;
   if (targeted.length === 0) {
      return (
         <Notice>
            <NoticeText>Practice opens when this Problem is released.</NoticeText>
         </Notice>
      );
   }
   if (availability.kind === "checking") {
      // The capability read can take tens of seconds on a cold service. Rendering nothing here hid the practice entry
      // at the exact moment a reader came looking for it (RC-2, specs#283 8052181454); the check is named instead.
      return (
         <Notice>
            {/* role="status" so the check — and its re-run after Retry — is announced, matching the workspace precedent. */}
            <NoticeText role="status">Checking whether you can practise this Problem…</NoticeText>
         </Notice>
      );
   }
   if (availability.kind === "signed-out") {
      return (
         <Notice>
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/login?redirect=${encodeURIComponent(readerHref(contentId))}`} prefetch={false}>
                  Sign in to practise
               </Link>
            </Button>
         </Notice>
      );
   }
   if (availability.kind === "not-ready") {
      return (
         <Notice>
            <NoticeText>Practice opens when this Problem is released.</NoticeText>
         </Notice>
      );
   }
   if (availability.kind === "service-unavailable") {
      return (
         <Notice>
            <NoticeText>Practice isn&apos;t available here yet. You can study the worked design now.</NoticeText>
         </Notice>
      );
   }
   if (availability.kind === "check-failed") {
      return (
         <Notice>
            <NoticeText>We couldn&apos;t check practice right now.</NoticeText>
            <Button
               type="button"
               variant="outline"
               className="min-h-11"
               onClick={() => {
                  setAvailability({ kind: "checking" });
                  setResume(null);
                  setUnderReview(null);
                  setSeeAttempt(null);
                  setFeedback(null);
                  setChecks((count) => count + 1);
               }}
            >
               Retry
            </Button>
         </Notice>
      );
   }
   if (underReview) {
      // §6: while the newest attempt is being reviewed the start options step back — the review is the news.
      // Resuming is not a start option: an older active attempt keeps its way back in even now.
      return (
         <Notice>
            <NoticeText>Your attempt is being reviewed.</NoticeText>
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/practice/attempts/${encodeURIComponent(underReview)}`} prefetch={false}>
                  See your attempt
               </Link>
            </Button>
            {resume ? (
               <Button asChild variant="outline" className="min-h-11">
                  <Link href={`/practice/attempts/${encodeURIComponent(resume)}`} prefetch={false}>
                     Resume your attempt
                  </Link>
               </Button>
            ) : null}
         </Notice>
      );
   }
   return (
      <div role="group" aria-label="Practice" data-practice-entry="" className="mt-6 flex flex-wrap items-center gap-3">
         <StartPracticeDialog
            contentId={contentId}
            seniorities={offered ?? targeted}
            aiAvailable={aiAvailable}
            client={session.client}
            signal={session.signal}
            trigger={<Button type="button" className="min-h-11">Practise this Problem</Button>}
         />
         {seeAttempt ? (
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/practice/attempts/${encodeURIComponent(seeAttempt)}`} prefetch={false}>
                  See your attempt
               </Link>
            </Button>
         ) : null}
         {resume ? (
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/practice/attempts/${encodeURIComponent(resume)}`} prefetch={false}>
                  Resume your attempt
               </Link>
            </Button>
         ) : null}
         {feedback ? (
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/practice/attempts/${encodeURIComponent(feedback)}`} prefetch={false}>
                  See feedback
               </Link>
            </Button>
         ) : null}
      </div>
   );
}
