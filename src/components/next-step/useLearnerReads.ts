"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useKeyedSession } from "@/components/practice-workspace/practiceSession";
import { useBoundPractice } from "@/components/practice-workspace/practiceSession";
import { sessionToken } from "@/components/prepare/stories/useStoryClient";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { createPrepClient } from "@/lib/prep/client";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { practiceEnabled } from "@/lib/practice-flag";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";
import { preparationRepository } from "@/lib/preparation/client";
import { preparationResourceHref } from "@/lib/preparation/href";
import { loadSearchIndex } from "@/lib/search/indexClient";
import type { SearchIndex } from "@/lib/search/searchIndex";
import type { LearnerReads } from "@/lib/next-step/resolve";
import { markPracticed, unmarkPracticed } from "@/lib/practice/practiced";

/*
 * The reads the big cards resolve from (owner decision 2026-12-27: "from reads that already exist"). One batched
 * read per area page: the public search index, the signed-in learner's item states, practice attempts of every
 * status, and — where the preparation experience is on — today's plan and the revision schedule. Nothing here
 * is a ranking or a score: every answer is passed through positional, exactly as read.
 *
 * Integrator review 8120633072: the state is keyed by owner, so a sign-out or an account change never shows the
 * previous account's reads while the new ones run; every paged read follows its pages to the end within a bound
 * and says honestly when the bound was hit; premium is resolved at render time, never a reason to re-read.
 */

export type ReadsState =
   | { status: "loading" }
   | {
        status: "ready";
        index: SearchIndex | null;
        reads: LearnerReads;
        retry: () => void;
     };

/** A plan entry's button target: its catalog item where it is one, else the surface its kind lives on. */
function planEntryHref(action: string, resourceHref: string | null): string {
   if (resourceHref) return resourceHref;
   switch (action) {
      case "revise_mistake":
         return "/progress/mistakes";
      case "practice_problem":
         return "/practice";
      case "external_coding":
         return "/practice/coding";
      case "mock_session":
         return "/practice/mocks";
      default:
         return "/progress";
   }
}

const PLAN_ACTION_LABEL: Record<string, string> = {
   revise_mistake: "Revise a mistake",
   practice_problem: "Practice a Problem",
   complete_catalog_item: "Finish the next Lesson",
   external_coding: "Practice done elsewhere",
   mock_session: "A mock interview",
   review_note: "Review your notes",
   confidence_check: "A confidence check",
};

/** Paged reads follow their pages to the end within this bound; hitting it means the list may be incomplete. */
const PAGE_BOUND = 10;

type Round = { owner: string | null; index: SearchIndex | null; reads: LearnerReads };

export function useLearnerReads(): ReadsState {
   // No argument (integrator blocker 8120673975): undefined follows the session; passing null would mean
   // "signed out" forever, and no signed-in card could ever appear.
   const { owner } = useKeyedSession();
   const practice = useBoundPractice({ apiUrl: practiceEnabled() ? prepApiUrl() : null, owner: owner ?? null });
   const [round, setRound] = useState(0);
   const [state, setState] = useState<{ owner: string | null; round: number; value: Round } | null>(null);
   // Try again goes back to loading visibly (integrator review, small): the card shows the skeleton again and
   // the three-second line starts anew.
   const retry = useCallback(() => {
      setState(null);
      setRound((value) => value + 1);
   }, []);

   // The account the practiced record was last reconciled for: an account change removes both at once — the
   // new account's own read re-establishes them where they belong (the launch-layout decision).
   const lastOwner = useRef<string | null | undefined>(undefined);

   useEffect(() => {
      // While the owner is unknown the reads must not start: they would run once bound to nobody.
      if (owner === undefined) return;
      if (lastOwner.current !== undefined && lastOwner.current !== owner) unmarkPracticed();
      lastOwner.current = owner;
      let live = true;
      void (async () => {
         const index = await loadSearchIndex().catch(() => null);
         const preparationOn = preparationExperienceEnabled();
         const practiceOnAtStart = practiceEnabled();

         // The public fallback needs nothing more; a signed-out reader resolves entirely from the index.
         if (owner === null) {
            // No session: the practiced record is removed with the sign-out (the launch-layout decision).
            unmarkPracticed();
            if (live) {
               setState({
                  owner,
                  round,
                  value: {
                     owner,
                     index,
                     reads: {
                        signedIn: false,
                        itemStates: { kind: "notServed" },
                        attempts: { kind: "notServed" },
                        premium: false,
                        practiceOn: practiceOnAtStart,
                        preparationOn,
                        mistakesDue: { kind: "notServed" },
                        todayItems: { kind: "notServed" },
                     },
                  },
               });
            }
            return;
         }

         // Item states: the recent visits and the completed list, where the prep API serves them. Three honest
         // outcomes (integrator review 8120633072/2): answered, not served (never an error), failed.
         let itemStates: LearnerReads["itemStates"] = { kind: "notServed" };
         const apiUrl = prepEnabled() ? prepApiUrl() : null;
         if (apiUrl) {
            try {
               const client = createPrepClient({ baseUrl: apiUrl, getAccessToken: sessionToken });
               if (await itemStateAvailable(apiUrl, client)) {
                  const token = (await sessionToken()) ?? undefined;
                  const recent = await client.getRecent({ limit: 50 });
                  // The completed list follows its pages to the end within the bound (integrator review
                  // 8120633072/7): a larger catalog must not come back as unread.
                  const completedIds = new Set<string>();
                  let completedComplete = true;
                  let offset = 0;
                  let total = Infinity;
                  let pages = 0;
                  while (offset < total && pages < PAGE_BOUND) {
                     const page = await client.getCompleted({ limit: 100, offset }, token);
                     if (page.status !== "ok") throw new Error("completed read failed");
                     total = page.data.total;
                     for (const item of page.data.items) if (item.completed_at !== null) completedIds.add(item.content_id);
                     offset += page.data.items.length;
                     pages += 1;
                     if (page.data.items.length === 0) break;
                  }
                  if (offset < total) completedComplete = false;
                  if (recent.status === "ok") {
                     itemStates = {
                        kind: "answered",
                        data: {
                           recentIds: recent.data.items.filter(({ last_visited_at }) => last_visited_at !== null).map(({ content_id }) => content_id),
                           completedIds,
                           completedComplete,
                        },
                     };
                  } else {
                     itemStates = { kind: "failed" };
                  }
               }
            } catch (error) {
               console.error("Next step item states:", error);
               itemStates = { kind: "failed" };
            }
         }

         // Practice attempts of EVERY status (integrator review 8120633072/6): practiced means practiced. The
         // list follows its cursor to the end within the bound and says when the bound was hit.
         let attempts: LearnerReads["attempts"] = { kind: "notServed" };
         let practiceOn = practiceEnabled();
         if (practiceOn && practice) {
            try {
               const open: { contentId: string; attemptHref: string; stagesDone: number; stagesTotal: number; updatedAt: string }[] = [];
               const practicedIds = new Set<string>();
               let complete = true;
               let cursor: string | undefined;
               let pages = 0;
               while (pages < PAGE_BOUND) {
                  const result = await practice.client.listAttempts({ limit: 50, cursor }, { signal: practice.signal });
                  if (result.status === "disabled" || result.status === "notFound") {
                     practiceOn = false;
                     attempts = { kind: "answered", data: { open: [], practicedIds: new Set(), complete: true } };
                     cursor = undefined;
                     break;
                  }
                  if (result.status !== "ok") throw new Error("attempts read failed");
                  for (const item of result.data.items) {
                     practicedIds.add(item.content_id);
                     if (item.status === "active")
                        open.push({ contentId: item.content_id, attemptHref: `/practice/attempts/${item.id}`, stagesDone: item.stages_done, stagesTotal: item.stages_total, updatedAt: item.updated_at });
                  }
                  cursor = result.data.next_cursor ?? undefined;
                  pages += 1;
                  if (!cursor) break;
               }
               if (attempts.kind !== "answered") {
                  if (cursor) complete = false;
                  // The server orders updated_at descending; extraction preserves it, so the open list is
                  // most recently saved first.
                  attempts = { kind: "answered", data: { open, practicedIds, complete } };
               }
            } catch (error) {
               if (!practice.signal.aborted) {
                  console.error("Next step attempts:", error);
                  attempts = { kind: "failed" };
               }
            }
         }
         if (!practiceEnabled()) attempts = { kind: "answered", data: { open: [], practicedIds: new Set(), complete: true } };

         // The practiced record (MO-1 v1.1 §4): the attempts read of every status writes the FLAG — never the
         // html record, which only the pre-paint script and the mount sync may touch, so the view never changes
         // while the page is on screen. One item or more sets it; a successful read with zero items removes it
         // — but never a disabled or not-found answer, which the loop above reports as an empty list exactly
         // like a genuine zero (the design check on the launch layout); a failed read changes nothing.
         if (practiceOn && attempts.kind === "answered") {
            if (attempts.data.practicedIds.size > 0 || attempts.data.open.length > 0) markPracticed();
            else unmarkPracticed();
         }

         // The preparation reads: today's plan and the revision schedule, whose rows are mistakes (integrator
         // review 8120633072/5 — never cards). Where the experience is off they answer not served.
         let mistakesDue: LearnerReads["mistakesDue"] = { kind: "notServed" };
         let todayItems: LearnerReads["todayItems"] = { kind: "notServed" };
         if (preparationOn) {
            const client = preparationRepository();
            if (!client) {
               mistakesDue = { kind: "failed" };
               todayItems = { kind: "failed" };
            } else {
               const [plan, schedule] = await Promise.all([client.readPlan({ days: 1 }).catch(() => null), client.readRevisionSchedule().catch(() => null)]);
               if (plan) {
                  const today = plan.days_out[0];
                  todayItems = {
                     kind: "answered",
                     data: (today?.entries ?? []).map((entry) => ({
                        label: entry.title ?? PLAN_ACTION_LABEL[entry.action] ?? "The next preparation step",
                        action: entry.action,
                        href: planEntryHref(entry.action, entry.resource ? preparationResourceHref(entry.resource) : null),
                        // The plan read carries no per-entry completion in v1: every entry reads unfinished, so the
                        // card offers today's first — the honest positional reading of the read that exists.
                        done: false,
                        minutes: entry.planned_minutes,
                        contentId: entry.resource?.kind === "catalog_item" ? entry.resource.id : undefined,
                     })),
                  };
               } else {
                  todayItems = { kind: "failed" };
               }
               if (schedule) {
                  const now = Date.now();
                  const due = schedule.items.filter(({ due_at }) => Date.parse(due_at) <= now);
                  const first = due[0];
                  mistakesDue = { kind: "answered", data: { count: due.length, first: first ? { label: `Revise: ${first.title}` } : null } };
               } else {
                  mistakesDue = { kind: "failed" };
               }
            }
         }

         if (!live) return;
         setState({
            owner,
            round,
            value: {
               owner,
               index,
               reads: {
                  signedIn: true,
                  itemStates,
                  attempts,
                  premium: false,
                  practiceOn,
                  preparationOn,
                  mistakesDue,
                  todayItems,
               },
            },
         });
      })();
      return () => {
         live = false;
      };
      // The owner gates the reads; retry re-runs the whole round. Premium is deliberately NOT here (integrator
      // review, small): it decides nothing the reads ask, so it is applied where the model resolves.
   }, [owner, round, practice]);

   // The previous account's reads never show for the new owner (integrator review 8120633072/1): anything keyed
   // to another owner is loading, as is everything before the first answer.
   if (owner === undefined || state === null || state.owner !== owner || state.round !== round) return { status: "loading" };
   return { status: "ready", index: state.value.index, reads: state.value.reads, retry };
}
