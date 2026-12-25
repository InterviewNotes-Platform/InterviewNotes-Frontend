"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Seniority } from "@/lib/practice-workspace/types";
import { StartPracticeDialog } from "@/components/practice-workspace/StartPracticeDialog";
import { usePracticeCardsState } from "@/components/practice/CardPracticeEntry";
import { cn } from "@/lib/utils";

const KNOWN: readonly Seniority[] = ["junior", "mid", "senior", "staff", "principal"];

type Check =
   | { kind: "idle" }
   | { kind: "checking" }
   | { kind: "ready"; seniorities: readonly Seniority[]; aiAvailable: boolean }
   | { kind: "not-ready" }
   | { kind: "unavailable" }
   | { kind: "session-ended" }
   | { kind: "failed" };

// 44 px: the row already carries that height, and the action must not be smaller than the target rule.
const ACTION =
   "inline-flex min-h-11 shrink-0 items-center rounded-md px-2 text-xs font-semibold text-[var(--primary-text)] transition-micro hover:bg-muted hover:text-foreground dark:hover:bg-input/50";

/**
 * The one trailing action a sidebar Problem row carries (N3): Resume when the outline's one batched read found an
 * active attempt on the Problem, otherwise Practise — which asks the server on the click, never on the row's render,
 * exactly as the Problem cards do — or Read when the server has said the Problem is not practice-ready. The row title
 * keeps linking to the reading page either way. A premium row and a signed-out or practice-off reader render no action:
 * nothing is asked of the backend for them, and the reading link is already the row itself. A failure is said in
 * words in the row — never a screen-reader-only note on a control that looks unchanged.
 */
export function SidebarPracticeAction({ contentId, title, href, access, onNavigate }: { contentId: string; title: string; href: string; access?: string; onNavigate?: () => void }) {
   const state = usePracticeCardsState();
   const [check, setCheck] = useState<Check>({ kind: "idle" });
   const [resumeId, setResumeId] = useState<string | null>(null);
   const changed = useRef<HTMLAnchorElement | null>(null);

   // When the click turns the action into a Read or Resume link, focus follows the change: the control the keyboard
   // user pressed is gone, and leaving focus nowhere would make them start over.
   const becameLink = resumeId !== null || check.kind === "not-ready" || check.kind === "unavailable";
   useEffect(() => {
      if (becameLink) changed.current?.focus();
   }, [becameLink]);

   if (!state?.session) return null;
   if (access && access !== "free") return null;
   const { session, resume } = state;
   if (resume.kind === "pending" || resume.kind === "off") return null;

   const practiseLabel = `Practise ${title}`;
   const resumeLabel = `Resume practice: ${title}`;

   if (resume.kind === "ok" && check.kind === "idle") {
      const active = resume.map.get(contentId);
      if (active) {
         return (
            <Link href={`/practice/attempts/${encodeURIComponent(active.attemptId)}`} prefetch={false} aria-label={resumeLabel} onClick={onNavigate} className={cn(ACTION, "text-primary")}>
               Resume
            </Link>
         );
      }
   }

   async function run(client: NonNullable<typeof session>["client"], signal: AbortSignal) {
      setCheck({ kind: "checking" });
      if (resume.kind === "failed") {
         // The outline's read failed, so whether this Problem already has an active attempt is unknown: ask for this
         // Problem's own before anything else, or the learner could start a second one over it.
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
            setCheck({ kind: "idle" });
            // The row cannot know the attempt id from a failed outline read any other way; keep it and offer Resume.
            setResumeId(open.id);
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

   if (resumeId) {
      return (
         <Link ref={changed} href={`/practice/attempts/${encodeURIComponent(resumeId)}`} prefetch={false} aria-label={resumeLabel} onClick={onNavigate} className={cn(ACTION, "text-primary")}>
            Resume
         </Link>
      );
   }

   if (check.kind === "ready") {
      return (
         <StartPracticeDialog
            contentId={contentId}
            seniorities={check.seniorities}
            aiAvailable={check.aiAvailable}
            client={session.client}
            signal={session.signal}
            initialOpen
            trigger={
               <Button type="button" variant="ghost" size="sm" className="min-h-11 px-2 text-xs font-semibold" aria-label={practiseLabel}>
                  Practise
               </Button>
            }
         />
      );
   }

   if (check.kind === "not-ready" || check.kind === "unavailable") {
      // The server has answered: practice is not there for this row, so the action is the reading the row already is.
      return (
         <Link ref={changed} href={href} prefetch={false} aria-label={`Read ${title}`} onClick={onNavigate} className={ACTION}>
            Read
         </Link>
      );
   }

   if (check.kind === "session-ended") {
      // An ended session is said in words, never degraded to a Read that pretends nothing happened.
      return (
         <span className="flex shrink-0 flex-col items-end">
            <Link href={`/login?redirect=${encodeURIComponent(href)}`} prefetch={false} className={ACTION}>
               Sign in again
            </Link>
            <span className="px-2 text-xs text-muted-foreground">Your session has ended.</span>
         </span>
      );
   }

   return (
      <span className="flex shrink-0 flex-col items-end">
         <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-11 px-2 text-xs font-semibold"
            aria-label={practiseLabel}
            aria-disabled={check.kind === "checking" || undefined}
            onClick={() => {
               if (check.kind === "checking") return;
               void run(session.client, session.signal);
            }}
         >
            {check.kind === "checking" ? "Checking…" : check.kind === "failed" ? "Retry" : "Practise"}
         </Button>
         {check.kind === "checking" ? (
            <span role="status" className="px-2 text-xs text-muted-foreground">
               Checking practice…
            </span>
         ) : null}
         {check.kind === "failed" ? (
            <span role="alert" className="px-2 text-xs text-muted-foreground">
               The check failed.
            </span>
         ) : null}
         {check.kind === "idle" && resume.kind === "failed" ? (
            <span role="status" className="px-2 text-xs text-muted-foreground">
               Open attempts unread.
            </span>
         ) : null}
      </span>
   );
}
