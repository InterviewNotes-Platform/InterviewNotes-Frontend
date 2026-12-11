"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { itemStateAvailable } from "@/components/prepare/reader/itemStateAvailable";
import { useStoryClient, type StoryApiProps } from "@/components/prepare/stories/useStoryClient";
import { subscribeCompletion } from "./completionEvents";
import { ModuleOpenContext } from "./ModuleSection";

/** At most this many per-item reads are in flight at once (P7-T46; the bound F-5 leaves to this task). */
export const ITEM_STATE_READ_CONCURRENCY = 4;

type Marks = ReadonlyMap<string, "complete" | "incomplete">;
type Store = { marks: Marks; want: (contentId: string) => void };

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
   const live = useRef(true);
   const available = useRef<Promise<boolean> | null>(null);
   const { apiUrl } = api;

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
      // Once the page is left, reads already in flight finish but none is started.
      while (client && live.current && inFlight.current < ITEM_STATE_READ_CONCURRENCY && wanted.current.length > 0) {
         const contentId = wanted.current.shift()!;
         inFlight.current += 1;
         void client
            .getItemState(contentId)
            .then((result) => {
               if (result.status === "notFound" || result.status === "unauthenticated") wanted.current = [];
               if (result.status !== "ok" || !live.current) return;
               setMarks((previous) => new Map(previous).set(contentId, result.data.completed_at ? "complete" : "incomplete"));
            })
            .finally(() => {
               inFlight.current -= 1;
               if (live.current) pokeDrain();
            });
      }
   }, [client]);

   useEffect(() => {
      if (availableOn) drain();
   }, [availableOn, drain, drainVersion]);
   const want = useCallback(
      (contentId: string) => {
         if (!client || !apiUrl || !readable(contentId) || contentId === skip || asked.current.has(contentId)) return;
         asked.current.add(contentId);
         wanted.current.push(contentId);
         available.current ??= itemStateAvailable(apiUrl, client);
         void available.current.then((on) => {
            if (on && live.current) {
               setAvailableOn(true);
               pokeDrain();
            }
         });
      },
      [client, apiUrl, skip]
   );

   const store = useMemo(() => ({ marks, want }), [marks, want]);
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
   useEffect(() => {
      if (open) want?.(contentId);
   }, [open, want, contentId]);
   return store?.marks.get(contentId) ?? null;
}

/**
 * A row's leading slot. Without a provider, or until the row's state is known to be complete, it is the plain slot with the
 * type icon; a complete row shows a check in the same 2rem box, named "Completed" for assistive technology.
 */
export function EntryLeading({ contentId, children }: { contentId: string; children: ReactNode }) {
   if (useCompletionMark(contentId) === "complete") {
      return (
         <span data-slot="entry-leading" data-state="completed" className="flex size-8 items-center justify-center text-primary">
            <CheckCircle2 aria-hidden="true" className="size-4" />
            <span className="sr-only">Completed </span>
         </span>
      );
   }
   return (
      <span data-slot="entry-leading" aria-hidden="true" className="flex size-8 items-center justify-center text-muted-foreground">
         {children}
      </span>
   );
}
