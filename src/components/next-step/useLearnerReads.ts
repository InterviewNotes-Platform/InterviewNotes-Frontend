"use client";

import { useCallback, useEffect, useState } from "react";
import { useKeyedSession } from "@/components/practice-workspace/practiceSession";
import { useBoundPractice } from "@/components/practice-workspace/practiceSession";
import { sessionToken } from "@/components/prepare/stories/useStoryClient";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { usePremiumEntitlement } from "@/components/layout/usePremiumEntitlement";
import { createPrepClient } from "@/lib/prep/client";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { practiceEnabled } from "@/lib/practice-flag";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";
import { preparationRepository } from "@/lib/preparation/client";
import { preparationResourceHref } from "@/lib/preparation/href";
import { loadSearchIndex } from "@/lib/search/indexClient";
import type { SearchIndex } from "@/lib/search/searchIndex";
import type { LearnerReads } from "@/lib/next-step/resolve";

/*
 * The reads the big cards resolve from (owner decision 2026-12-27: "from reads that already exist"). One batched
 * read per area page: the public search index, the signed-in learner's item states, open practice attempts, and —
 * where the preparation experience is on — today's plan, the revision schedule and the due picture. Nothing here
 * is a ranking or a score: every answer is passed through positional, exactly as read.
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

export function useLearnerReads(): ReadsState {
   const { owner } = useKeyedSession(null);
   const premium = usePremiumEntitlement();
   const practice = useBoundPractice({ apiUrl: practiceEnabled() ? prepApiUrl() : null, owner: owner ?? null });
   const [round, setRound] = useState(0);
   const [state, setState] = useState<ReadsState>({ status: "loading" });
   const retry = useCallback(() => setRound((value) => value + 1), []);

   useEffect(() => {
      // While the owner is unknown the reads must not start: they would run once bound to nobody.
      if (owner === undefined) return;
      let live = true;
      void (async () => {
         const index = await loadSearchIndex().catch(() => null);

         // The public fallback needs nothing more; a signed-out reader resolves entirely from the index.
         if (owner === null) {
            if (live) setState({ status: "ready", index, reads: { signedIn: false, itemStates: null, openAttempts: [], premium: false, practiceOn: practiceEnabled(), cardsDue: null, todayItems: [], progressDue: null }, retry });
            return;
         }

         // Item states: the recent visits and the completed list, where the prep API serves them.
         let itemStates: LearnerReads["itemStates"] = null;
         const apiUrl = prepEnabled() ? prepApiUrl() : null;
         if (apiUrl) {
            try {
               const client = createPrepClient({ baseUrl: apiUrl, getAccessToken: sessionToken });
               if (await itemStateAvailable(apiUrl, client)) {
                  const token = (await sessionToken()) ?? undefined;
                  const [recent, completed] = await Promise.all([client.getRecent({ limit: 50 }), client.getCompleted({ limit: 100 }, token)]);
                  if (recent.status === "ok" && completed.status === "ok") {
                     itemStates = {
                        recentIds: recent.data.items.filter(({ last_visited_at }) => last_visited_at !== null).map(({ content_id }) => content_id),
                        completedIds: new Set(completed.data.items.filter(({ completed_at }) => completed_at !== null).map(({ content_id }) => content_id)),
                     };
                  }
               }
            } catch (error) {
               console.error("Next step item states:", error);
            }
         }

         // Open practice attempts, most recently saved first — the server orders updated_at descending; the
         // first page is enough for the single most recent one.
         let openAttempts: LearnerReads["openAttempts"] = null;
         let practiceOn = practiceEnabled();
         if (practiceEnabled() && practice) {
            const result = await practice.client.listAttempts({ status: "active", limit: 50 }, { signal: practice.signal }).catch(() => null);
            if (result?.status === "ok") {
               openAttempts = [...result.data.items]
                  .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1))
                  .map((item) => ({ contentId: item.content_id, attemptHref: `/practice/attempts/${item.id}` }));
            } else if (result?.status === "disabled" || result?.status === "notFound") {
               practiceOn = false;
               openAttempts = [];
            }
         } else if (!practiceEnabled()) {
            openAttempts = [];
         }

         // The preparation reads: today's plan, cards due, the first due thing. Where the experience is off
         // they answer empty rather than failing — the card degrades to its public states, never to a wrong one.
         let cardsDue: number | null = null;
         let todayItems: LearnerReads["todayItems"] = [];
         let progressDue: LearnerReads["progressDue"] = null;
         if (preparationExperienceEnabled()) {
            try {
               const client = preparationRepository();
               if (!client) throw new Error("no preparation client");
               const [plan, schedule] = await Promise.all([client.readPlan({ days: 1 }).catch(() => null), client.readRevisionSchedule().catch(() => null)]);
               if (plan) {
                  const today = plan.days_out[0];
                  todayItems = (today?.entries ?? []).map((entry) => ({
                     label: entry.title ?? PLAN_ACTION_LABEL[entry.action] ?? "The next preparation step",
                     href: planEntryHref(entry.action, entry.resource ? preparationResourceHref(entry.resource) : null),
                     // The plan read carries no per-entry completion in v1: every entry reads unfinished, so the
                     // card offers today's first — the honest positional reading of the read that exists.
                     done: false,
                  }));
               } else {
                  todayItems = null;
               }
               if (schedule) {
                  const now = Date.now();
                  const due = schedule.items.filter(({ due_at }) => Date.parse(due_at) <= now);
                  cardsDue = due.length;
                  const first = due[0];
                  if (first) progressDue = { label: `Revise: ${first.title}`, href: "/progress/mistakes" };
               }
            } catch (error) {
               console.error("Next step preparation reads:", error);
               todayItems = null;
            }
         }

         if (!live) return;
         setState({
            status: "ready",
            index,
            reads: { signedIn: true, itemStates, openAttempts, premium: premium === "premium", practiceOn, cardsDue, todayItems, progressDue },
            retry,
         });
      })();
      return () => {
         live = false;
      };
      // The owner and premium gate the reads; retry re-runs the whole round.
   }, [owner, premium, round, retry, practice]);

   return state;
}
