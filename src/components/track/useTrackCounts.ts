"use client";

import { useEffect, useMemo, useState } from "react";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { sessionToken } from "@/components/prepare/stories/useStoryClient";
import { useSessionOwner } from "@/hooks/use-session-owner";
import { isLevelChoiceTrack } from "@/lib/catalog/levelChoice";
import { createPrepClient } from "@/lib/prep/client";
import { useDataDeletions } from "@/lib/prep/dataDeleted";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { loadSearchIndex } from "@/lib/search/indexClient";
import type { SearchIndex } from "@/lib/search/searchIndex";
import { completedList } from "./completionCache";
import { subscribeCompletion } from "./completionEvents";

export type TrackCounts = ReadonlyMap<string, { done: number; total: number }>;

const NONE: TrackCounts = new Map();

function counts(index: SearchIndex, completed: ReadonlySet<string>): TrackCounts {
   const steps = new Set(index.items.filter(({ type }) => type === "lesson" || type === "problem").map(({ content_id }) => content_id));
   return new Map(
      index.tracks.flatMap((track) => {
         // Levels are alternatives (A-9), so no share of them is progress.
         const own = isLevelChoiceTrack(track) ? [] : track.modules.flatMap(({ items }) => items).filter((id) => steps.has(id));
         return own.length ? [[track.slug, { done: own.filter((id) => completed.has(id)).length, total: own.length }] as const] : [];
      })
   );
}

/**
 * Each Track's completed steps by slug, for the signed-in learner: from the completed list and the public outlines.
 * Empty, so nothing is shown, when signed out, with item state off, or where the list is not served (AC-21).
 */
export function useTrackCounts(): TrackCounts {
   const apiUrl = prepEnabled() ? prepApiUrl() : null;
   const owner = useSessionOwner();
   const deletions = useDataDeletions();
   const [read, setRead] = useState<{ owner: string; deletions: number; index: SearchIndex; completed: ReadonlySet<string> }>();

   useEffect(() => {
      if (!apiUrl || !owner) return;
      let live = true;
      const load = async () => {
         const client = createPrepClient({ baseUrl: apiUrl, getAccessToken: sessionToken });
         if (!(await itemStateAvailable(apiUrl, client))) return;
         const completed = await completedList(client, await sessionToken());
         if (!(completed instanceof Set)) return;
         const index = await loadSearchIndex();
         if (live) setRead({ owner, deletions, index, completed: new Set(completed) });
      };
      load().catch((error) => console.error("Track progress:", error));
      return () => {
         live = false;
      };
   }, [apiUrl, owner, deletions]);

   useEffect(
      () =>
         subscribeCompletion((contentId, done) =>
            setRead((previous) => {
               if (!previous) return previous;
               const completed = new Set(previous.completed);
               if (done) completed.add(contentId);
               else completed.delete(contentId);
               return { ...previous, completed };
            })
         ),
      []
   );

   // Another learner's read, or one from before a deletion, is never shown, even for the render that sees the change.
   return useMemo(() => (read && read.owner === owner && read.deletions === deletions ? counts(read.index, read.completed) : NONE), [read, owner, deletions]);
}
