"use client";

import { useEffect, useMemo, useState } from "react";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { sessionToken } from "@/components/prepare/stories/useStoryClient";
import { useSessionOwner } from "@/hooks/use-session-owner";
import { isLevelChoiceTrack } from "@/lib/catalog/levelChoice";
import { createPrepClient } from "@/lib/prep/client";
import { completedIds } from "@/lib/prep/completedIds";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { loadSearchIndex } from "@/lib/search/indexClient";
import type { SearchIndex } from "@/lib/search/searchIndex";
import { percentOf } from "./ProgressBar";
import { subscribeCompletion } from "./completionEvents";

const NONE: ReadonlyMap<string, number> = new Map();

function percents(index: SearchIndex, completed: ReadonlySet<string>): Map<string, number> {
   const steps = new Set(index.items.filter(({ type }) => type === "lesson" || type === "problem").map(({ content_id }) => content_id));
   return new Map(
      index.tracks.flatMap((track) => {
         // Levels are alternatives (A-9), so no share of them is progress.
         const own = isLevelChoiceTrack(track) ? [] : track.modules.flatMap(({ items }) => items).filter((id) => steps.has(id));
         return own.length ? [[track.slug, percentOf(own.filter((id) => completed.has(id)).length, own.length)] as const] : [];
      })
   );
}

/**
 * Each Track's completed share by slug, for the signed-in learner: from the completed list and the public outlines.
 * Empty, so nothing is shown, when signed out, with item state off, or where the list is not served (AC-21).
 */
export function useTrackPercents(): ReadonlyMap<string, number> {
   const apiUrl = prepEnabled() ? prepApiUrl() : null;
   const owner = useSessionOwner();
   const [read, setRead] = useState<{ owner: string; index: SearchIndex; completed: ReadonlySet<string> }>();

   useEffect(() => {
      if (!apiUrl || !owner) return;
      let live = true;
      const load = async () => {
         const client = createPrepClient({ baseUrl: apiUrl, getAccessToken: sessionToken });
         if (!(await itemStateAvailable(apiUrl, client))) return;
         const completed = await completedIds(client);
         if (!completed) return;
         const index = await loadSearchIndex();
         if (live) setRead({ owner, index, completed });
      };
      load().catch((error) => console.error("Track progress:", error));
      return () => {
         live = false;
      };
   }, [apiUrl, owner]);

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

   // Another learner's read is never shown, even for the render that sees the change.
   return useMemo(() => (read && read.owner === owner ? percents(read.index, read.completed) : NONE), [read, owner]);
}
