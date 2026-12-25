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
   if (!practiceEnabled() || owner === undefined) return null;
   if (owner === null) {
      return (
         <Notice>
            <NoticeText>Sign in to see whether you can practise this Problem.</NoticeText>
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/login?redirect=${encodeURIComponent(readerHref(props.contentId))}`} prefetch={false}>
                  Sign in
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
         // An active attempt on this Problem is offered for resuming; failing to find one changes nothing.
         const active = await session.client.listAttempts({ contentId, status: "active", limit: 1 }, { signal: session.signal });
         if (current && active.status === "ok" && active.data.items[0]) setResume(active.data.items[0].id);
      })();
      return () => {
         current = false;
      };
   }, [session, contentId, targeted.length, checks]);

   if (!session) return null;
   if (targeted.length === 0) {
      return (
         <Notice>
            <NoticeText>Practice is not available for this Problem yet. It has not been released for practice.</NoticeText>
         </Notice>
      );
   }
   if (availability.kind === "checking") {
      // The capability read can take tens of seconds on a cold service. Rendering nothing here hid the practice entry
      // at the exact moment a reader came looking for it (RC-2, specs#283 8052181454); the check is named instead.
      return (
         <Notice>
            {/* role="status" so the check — and its re-run after Check again — is announced, matching the workspace precedent. */}
            <NoticeText role="status">Checking whether you can practise this Problem…</NoticeText>
         </Notice>
      );
   }
   if (availability.kind === "signed-out") {
      return (
         <Notice>
            <NoticeText>Your session has ended. Sign in again to see whether you can practise this Problem.</NoticeText>
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/login?redirect=${encodeURIComponent(readerHref(contentId))}`} prefetch={false}>
                  Sign in
               </Link>
            </Button>
         </Notice>
      );
   }
   if (availability.kind === "not-ready") {
      return (
         <Notice>
            <NoticeText>Practice is not available for this Problem yet. It has not been released for practice.</NoticeText>
         </Notice>
      );
   }
   if (availability.kind === "service-unavailable") {
      return (
         <Notice>
            <NoticeText>Practice is not currently available for your account. Your reading is unaffected.</NoticeText>
         </Notice>
      );
   }
   if (availability.kind === "check-failed") {
      return (
         <Notice>
            <NoticeText>We could not check whether Practice is available for this Problem. Your reading is unaffected.</NoticeText>
            <Button
               type="button"
               variant="outline"
               className="min-h-11"
               onClick={() => {
                  setAvailability({ kind: "checking" });
                  setResume(null);
                  setChecks((count) => count + 1);
               }}
            >
               Check again
            </Button>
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
         {resume ? (
            <Button asChild variant="outline" className="min-h-11">
               <Link href={`/practice/attempts/${encodeURIComponent(resume)}`} prefetch={false}>
                  Resume your attempt
               </Link>
            </Button>
         ) : null}
      </div>
   );
}
