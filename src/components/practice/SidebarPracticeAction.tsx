"use client";

import Link from "next/link";
import { useState } from "react";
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
   | { kind: "failed" };

const ACTION =
   "inline-flex min-h-8 shrink-0 items-center rounded-md px-2 text-xs font-semibold text-[var(--primary-text)] transition-micro hover:bg-muted hover:text-foreground dark:hover:bg-input/50";

/**
 * The one trailing action a sidebar Problem row carries (N3): Resume when the outline's one batched read found an
 * active attempt on the Problem, otherwise Practise — which asks the server on the click, never on the row's render,
 * exactly as the Problem cards do — or Read when the server has said the Problem is not practice-ready. The row title
 * keeps linking to the reading page either way. A premium row and a signed-out or practice-off reader render no action:
 * nothing is asked of the backend for them, and the reading link is already the row itself.
 */
export function SidebarPracticeAction({ contentId, title, href, access }: { contentId: string; title: string; href: string; access?: string }) {
   const state = usePracticeCardsState();
   const [check, setCheck] = useState<Check>({ kind: "idle" });
   const [resumeId, setResumeId] = useState<string | null>(null);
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
            <Link href={`/practice/attempts/${encodeURIComponent(active.attemptId)}`} prefetch={false} aria-label={resumeLabel} className={cn(ACTION, "text-primary")}>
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
         setCheck(capability.status === "unauthenticated" || capability.status === "disabled" ? { kind: "unavailable" } : { kind: "failed" });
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
         <Link href={`/practice/attempts/${encodeURIComponent(resumeId)}`} prefetch={false} aria-label={resumeLabel} className={cn(ACTION, "text-primary")}>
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
               <Button type="button" variant="ghost" size="sm" className="min-h-8 px-2 text-xs font-semibold" aria-label={practiseLabel}>
                  Practise
               </Button>
            }
         />
      );
   }

   if (check.kind === "not-ready" || check.kind === "unavailable") {
      // The server has answered: practice is not there for this row, so the action is the reading the row already is.
      return (
         <Link href={href} prefetch={false} aria-label={`Read ${title}`} className={ACTION}>
            Read
         </Link>
      );
   }

   return (
      <span className="inline-flex shrink-0 items-center">
         <Button
            type="button"
            variant="ghost"
            size="sm"
            className="min-h-8 px-2 text-xs font-semibold"
            aria-label={practiseLabel}
            aria-disabled={check.kind === "checking" || undefined}
            onClick={() => {
               if (check.kind === "checking") return;
               void run(session.client, session.signal);
            }}
         >
            {check.kind === "checking" ? "Checking…" : "Practise"}
         </Button>
         {check.kind === "checking" ? (
            <p role="status" className="sr-only">
               Checking whether you can practise this Problem…
            </p>
         ) : null}
         {check.kind === "failed" ? (
            <p role="status" className="sr-only">
               The check failed; try again.
            </p>
         ) : null}
      </span>
   );
}
