"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { memoryDiagramClient, newIdempotencyKey, createMemoryDiagramClient, type MemoryDiagramClient } from "@/lib/memory-diagrams/client";
import { memoryDiagramEnabled } from "@/lib/memory-diagrams/flag";
import { markMemoryStudyOnce } from "@/lib/memory-diagrams/studyMarkers";
import type { MemoryDiagramAttemptList } from "@/lib/memory-diagrams/types";
import { useSignin, SignInState } from "@/components/preparation/reads";
import { useSessionGeneration } from "@/hooks/use-session-owner";

interface Props {
   contentId: string;
   interactionId: string;
   title: string;
   apiUrl?: string;
   fetch?: typeof fetch;
   getAccessToken?: () => Promise<string | null>;
}

type ListState = { kind: "idle" } | { kind: "loading" } | { kind: "failed" } | { kind: "disabled" } | { kind: "ready"; value: MemoryDiagramAttemptList };

/** The quiet entry under an eligible served diagram. It reads the complete bounded list before deciding
    Start, Continue or a limit explanation; a failed read never guesses. */
export function MemoryDiagramEntry(props: Props) {
   const generation = useSessionGeneration();
   // Whether this account has an active drawing is private too; account changes re-read it from nothing.
   return <MemoryDiagramEntrySession key={generation} {...props} />;
}

function MemoryDiagramEntrySession({ contentId, interactionId, title, apiUrl, fetch: injectedFetch, getAccessToken }: Props) {
   const router = useRouter();
   const signin = useSignin();
   const client: MemoryDiagramClient | null = useMemo(() => {
      if (apiUrl && getAccessToken) return createMemoryDiagramClient({ baseUrl: apiUrl, getAccessToken, fetch: injectedFetch });
      return memoryDiagramClient();
   }, [apiUrl, getAccessToken, injectedFetch]);
   const [list, setList] = useState<ListState>({ kind: "loading" });
   const [busy, setBusy] = useState(false);
   const [message, setMessage] = useState<string | null>(null);
   const [nonce, setNonce] = useState(0);

   useEffect(() => {
      if (signin !== "signed-in") return;
      let live = true;
      client?.listAttempts({ limit: 100, offset: 0 }).then((result) => {
         if (!live) return;
         if (result.status === "ok") setList({ kind: "ready", value: result.data });
         else if (result.status === "disabled") setList({ kind: "disabled" });
         else setList({ kind: "failed" });
      });
      return () => {
         live = false;
      };
   }, [client, signin, nonce]);

   if (!memoryDiagramEnabled()) return null;
   if (!client) return null;
   // The server flag is a second condition. Once the bounded read says it is off, the entry disappears
   // rather than promising an unavailable server feature.
   if (list.kind === "disabled") return null;



   const start = async () => {
      setBusy(true);
      setMessage(null);
      try {
         const result = await client.createAttempt({ content_id: contentId, interaction_id: interactionId }, newIdempotencyKey());
         if (result.status === "ok") {
            markMemoryStudyOnce(result.data.id);
            router.push(`/progress/drawings/${encodeURIComponent(result.data.id)}`);
            return;
         }
         if (result.status === "failed" && result.code === "memory_diagram_active_exists" && result.attemptId) {
            router.push(`/progress/drawings/${encodeURIComponent(result.attemptId)}`);
            return;
         }
         if (result.status === "failed" && result.code === "preparation_limit_reached") {
            if (list.kind !== "ready") setMessage("You have reached a drawing limit. Read your drawings to see which limit it is.");
            else if (list.value.items.filter((row) => row.status === "active").length >= 20) setMessage("You can keep up to 20 not finished. Finish or give up on one before starting another.");
            else if (list.value.total >= 100) setMessage("You can keep 100 drawings. Delete one before starting another.");
            else setMessage("You have reached a drawing limit.");
         } else if (result.status === "failed" && result.code === "memory_diagram_not_available") setMessage("This diagram cannot be drawn from memory now.");
         else if (result.status === "disabled") setMessage("Draw from memory is not available now.");
         else if (result.status === "unauthenticated") setMessage("Sign in to draw this from memory.");
         else setMessage("We could not start the drawing. Try again.");
      } finally {
         setBusy(false);
      }
   };

   const rows = list.kind === "ready" ? list.value.items : [];
   const active = rows.find((row) => row.content_id === contentId && row.interaction_id === interactionId && row.status === "active");
   return (
      <section aria-label={`Draw ${title} from memory`} className="mt-4 rounded-lg border border-border bg-background px-4 py-4" data-memory-entry="">
         <h4 className="m-0 text-base font-semibold">Draw this from memory</h4>
         <p className="mt-1 text-sm leading-relaxed text-muted-foreground">Study it once, hide it and draw it yourself. It is practice only — not a score or a test.</p>
         {signin === "signed-out" ? <SignInState path="/progress/drawings" holds="Your saved drawings stay private to you." /> : null}
         {signin !== "signed-out" ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
               {list.kind === "ready" && active ? (
                  <Button asChild className="min-h-11">
                     <Link prefetch={false} href={`/progress/drawings/${encodeURIComponent(active.id)}`}>Continue</Link>
                  </Button>
               ) : null}
               {list.kind === "ready" && !active ? (
                  <Button type="button" className="min-h-11" disabled={busy || signin === "checking"} onClick={() => void start()}>
                     {busy ? "Starting…" : "Start"}
                  </Button>
               ) : null}
               {list.kind === "loading" ? <span className="text-sm text-muted-foreground">Reading your drawings…</span> : null}
               {list.kind === "failed" ? (
                  <>
                     <span className="text-sm text-muted-foreground">We could not read your drawing state.</span>
                     <Button type="button" variant="outline" className="min-h-11" onClick={() => { setList({ kind: "loading" }); setNonce((value) => value + 1); }}>
                        Try again
                     </Button>
                  </>
               ) : null}
               <Button asChild variant="ghost" className="min-h-11">
                  <Link prefetch={false} href="/progress/drawings">Your drawings</Link>
               </Button>
            </div>
         ) : null}
         {list.kind === "ready" && !active ? <p className="mt-2 text-sm text-muted-foreground">No unfinished drawing for this diagram.</p> : null}
         {message ? (
            <p className="mt-2 text-sm text-foreground" role="alert">
               {message}
            </p>
         ) : null}
      </section>
   );
}

