"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { sessionToken, useStoryClient, type StoryApiProps } from "@/components/prepare/stories/useStoryClient";
import { useLearnerDataGeneration } from "@/hooks/use-session-owner";
import { cachedCompletion, claimCompletions, completedList, completionLearner, rememberCompletion } from "./completionCache";
import { subscribeCompletion } from "./completionEvents";
import { learnerOf } from "./learnerOf";
import { ModuleOpenContext } from "./ModuleSection";

/** Without the completed list (B1): at most this many per-item reads are in flight at once (P7-T46; the bound F-5 leaves to this task). */
export const ITEM_STATE_READ_CONCURRENCY = 4;
/** At most this many per-item reads for one page view (FE-3 §10.2.1); rows past it show no mark. */
export const ITEM_STATE_READ_CAP = 60;

type Marks = ReadonlyMap<string, "complete" | "incomplete">;
type Store = { marks: Marks; want: (contentId: string) => void; generation: number };

const MarksContext = createContext<Store | null>(null);

const readable = (contentId: string) => /^(lesson|problem)\./.test(contentId);

type ProviderProps = StoryApiProps & {
   children: ReactNode;
   /** The item the page itself reads (its reader controls report it), so it is never read here. */
   skip?: string | null;
};

/**
 * Reads each wanted Lesson or Problem once through the per-item read (api-contract §15.3), after the capability read
 * (§15.9) says M2 is on, never more than four at a time. A read that fails leaves its row unknown: no mark, no claim.
 * A completion the page's own reader reports (`publishCompletion`) is taken as known without a read. Inside another
 * provider it adds nothing, so the Track sidebar and the Track page share one set of reads.
 */
export function CompletionMarksProvider(props: ProviderProps) {
   return useContext(MarksContext) ? props.children : <MarksStore {...props} />;
}

function MarksStore({ children, skip = null, ...api }: ProviderProps) {
   const client = useStoryClient(api);
   const [marks, setMarks] = useState<Marks>(new Map());
   const [drainVersion, pokeDrain] = useReducer((count: number) => count + 1, 0);
   const [availableOn, setAvailableOn] = useState(false);
   const wanted = useRef<string[]>([]);
   const asked = useRef(new Set<string>());
   const inFlight = useRef(0);
   const reads = useRef(0);
   const live = useRef(true);
   const available = useRef<Promise<boolean> | null>(null);
   // The learner's completed list where it is served: it answers every row, and no item is read on its own.
   const listed = useRef<ReadonlySet<string> | null>(null);
   const { apiUrl, getAccessToken = sessionToken } = api;

   // A sign-out or another user, in this tab or another, or a Delete all in another, takes every mark down and asks again.
   const generation = useLearnerDataGeneration();
   const [shown, setShown] = useState(generation);
   if (shown !== generation) {
      setShown(generation);
      setMarks(new Map());
      setAvailableOn(false);
   }
   const epoch = useRef(generation);
   // Before the rows' own effects ask again.
   useLayoutEffect(() => {
      epoch.current = generation;
      asked.current.clear();
      wanted.current = [];
      reads.current = 0;
      available.current = null;
      listed.current = null;
   }, [generation]);

   useEffect(() => {
      live.current = true;
      return () => {
         live.current = false;
      };
   }, []);

   useEffect(
      () =>
         subscribeCompletion((contentId, completed) => {
            if (!readable(contentId)) return;
            asked.current.add(contentId);
            wanted.current = wanted.current.filter((id) => id !== contentId);
            setMarks((previous) => new Map(previous).set(contentId, completed ? "complete" : "incomplete"));
         }),
      []
   );

   const drain = useCallback(() => {
      const list = listed.current;
      if (list) {
         const ids = wanted.current.splice(0);
         if (ids.length) setMarks((previous) => new Map([...previous, ...ids.map((id) => [id, list.has(id) ? "complete" : "incomplete"] as const)]));
         return;
      }
      // Once the page is left, reads already in flight finish but none is started.
      while (client && live.current && inFlight.current < ITEM_STATE_READ_CONCURRENCY && wanted.current.length > 0) {
         const contentId = wanted.current.shift()!;
         const known = cachedCompletion(contentId);
         if (known !== undefined) {
            setMarks((previous) => new Map(previous).set(contentId, known ? "complete" : "incomplete"));
            continue;
         }
         if (reads.current >= ITEM_STATE_READ_CAP) continue;
         reads.current += 1;
         inFlight.current += 1;
         const asking = epoch.current;
         const learner = completionLearner();
         void getAccessToken()
            .then(async (token) => {
               // Sent as the learner it is filed under, or not at all: another tab may have signed in.
               if (!token || learnerOf(token) !== learner) return;
               const result = await client.getItemState(contentId, token);
               if (asking !== epoch.current) return;
               if (result.status === "notFound" || result.status === "unauthenticated") wanted.current = [];
               if (result.status !== "ok") return;
               rememberCompletion(contentId, Boolean(result.data.completed_at), learner);
               if (!live.current) return;
               setMarks((previous) => new Map(previous).set(contentId, result.data.completed_at ? "complete" : "incomplete"));
            })
            .catch((error) => console.error("Completion mark:", error))
            .finally(() => {
               inFlight.current -= 1;
               if (live.current) pokeDrain();
            });
      }
   }, [client, getAccessToken]);

   useEffect(() => {
      if (availableOn) drain();
   }, [availableOn, drain, drainVersion]);
   const want = useCallback(
      (contentId: string) => {
         if (!client || !apiUrl || !readable(contentId) || contentId === skip || asked.current.has(contentId)) return;
         asked.current.add(contentId);
         wanted.current.push(contentId);
         const asking = epoch.current;
         available.current ??= itemStateAvailable(apiUrl, client).then(async (on) => {
            const token = await getAccessToken();
            if (asking !== epoch.current) return false;
            claimCompletions(token);
            if (!on) return false;
            const list = await completedList(client, token);
            if (list instanceof Set && asking === epoch.current) listed.current = list;
            // A failed list read shows nothing: it is not a reason to read every item instead.
            return list !== null;
         });
         void available.current.then((on) => {
            if (on && live.current && asking === epoch.current) {
               setAvailableOn(true);
               pokeDrain();
            }
         });
      },
      [client, apiUrl, skip, getAccessToken]
   );

   const store = useMemo(() => ({ marks, want, generation: shown }), [marks, want, shown]);
   return <MarksContext value={store}>{children}</MarksContext>;
}

/** Whether marks can show here at all: a provider is present (the build offers preparation). */
export function useMarksEnabled(): boolean {
   return useContext(MarksContext) !== null;
}

/** The row's known completion, asked for once its Module is open; null without a provider or until it is known. */
export function useCompletionMark(contentId: string): "complete" | "incomplete" | null {
   const store = useContext(MarksContext);
   const open = useContext(ModuleOpenContext);
   const want = store?.want;
   const generation = store?.generation;
   useEffect(() => {
      if (open) want?.(contentId);
   }, [open, want, contentId, generation]);
   return store?.marks.get(contentId) ?? null;
}

export interface StepProgress {
   done: number;
   total: number;
   /** The first step not completed, in the order given; null when all are. */
   next: string | null;
}

/**
 * How far these steps are, once every one of them is known; null until then, past the read cap, signed out or with item
 * state off, so a partial count is never shown (FE-3 §10.2.1). `first` are read before the rest; `next` follows `ids`.
 */
export function useStepProgress(ids: readonly string[], first?: readonly string[]): StepProgress | null {
   const store = useContext(MarksContext);
   const want = store?.want;
   const generation = store?.generation;
   useEffect(() => {
      for (const id of first ?? []) want?.(id);
      for (const id of ids) want?.(id);
   }, [ids, first, want, generation]);
   if (!store || ids.length === 0 || !ids.every((id) => store.marks.has(id))) return null;
   const left = ids.filter((id) => store.marks.get(id) !== "complete");
   return { done: ids.length - left.length, total: ids.length, next: left[0] ?? null };
}
