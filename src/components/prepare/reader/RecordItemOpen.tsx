"use client";

import { useEffect, useRef } from "react";
import { sessionToken, useStoryClient, type StoryApiProps } from "@/components/prepare/stories/useStoryClient";
import { useLearnerDataGeneration } from "@/hooks/use-session-owner";
import { itemStateAvailable } from "./itemStateAvailable";

/**
 * The last-visit record of a Knowledge item open, and nothing more. The contract holds the last-visit behavior
 * identical across Lessons, Problems and Knowledge items; the Lesson and Problem readers record theirs through
 * the reader controls, which a Knowledge page does not carry — so the visit is posted here, invisibly.
 *
 * The semantics mirror the controls' exactly: nothing leaves the page until the server says item state is on,
 * the post goes only for a signed-in learner, once per open, best-effort and silent — a visit the server never
 * learns of changes nothing the reader sees. After a Delete all the open page records nothing more, exactly
 * like the reopened reader controls.
 */
export function RecordItemOpen({ contentId, ...api }: StoryApiProps & { contentId: string }) {
   // Another account, or a Delete all in another tab, starts over: a page already open then is not recorded again.
   const generation = useLearnerDataGeneration();
   return <Poster key={generation} fresh={generation === 0} contentId={contentId} {...api} />;
}

function Poster({ contentId, fresh, ...api }: StoryApiProps & { contentId: string; fresh: boolean }) {
   const client = useStoryClient(api);
   const posted = useRef<string | null>(null);
   const { getAccessToken = sessionToken, apiUrl } = api;
   useEffect(() => {
      if (!client || !apiUrl || !fresh || posted.current === contentId) return;
      let live = true;
      (async () => {
         // The token first, like the reader controls: a signed-out visitor makes no request at all.
         const token = await getAccessToken();
         if (!token || !live) return;
         if (!(await itemStateAvailable(apiUrl, client)) || !live) return;
         posted.current = contentId;
         void client.recordVisit(contentId, token);
      })();
      return () => {
         live = false;
      };
   }, [client, apiUrl, contentId, fresh, getAccessToken]);
   return null;
}
