"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/practice-workspace/ConfirmDialog";
import { SignInState, useSignin } from "@/components/preparation/reads";
import { createMemoryDiagramClient, memoryDiagramClient, type MemoryDiagramClient } from "@/lib/memory-diagrams/client";
import { memoryDiagramTitle } from "@/lib/memory-diagrams/titles";
import type { MemoryDiagramAttempt, MemoryDiagramAttemptList } from "@/lib/memory-diagrams/types";
import { useSessionGeneration } from "@/hooks/use-session-owner";

interface Props {
   apiUrl?: string;
   fetch?: typeof fetch;
   getAccessToken?: () => Promise<string | null>;
}

type State = { kind: "loading" } | { kind: "failed" } | { kind: "unauthenticated" } | { kind: "ready"; value: MemoryDiagramAttemptList };

function statusWords(status: MemoryDiagramAttempt["status"]): string {
   return status === "active" ? "Not finished" : status === "completed" ? "Finished" : "Gave up";
}

function when(iso: string): string {
   const date = new Date(iso);
   if (Number.isNaN(date.getTime())) return "recently";
   return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/** The complete bounded owner list. Titles come only from ordinary current catalog metadata; a failed lookup is the
    contract's generic title, never a raw content or interaction id. */
export function MemoryDrawingsList(props: Props) {
   const generation = useSessionGeneration();
   // Private rows belong to exactly one session identity; another account starts from nothing, never the prior rows.
   return <MemoryDrawingsListSession key={generation} {...props} />;
}

function MemoryDrawingsListSession({ apiUrl, fetch: injectedFetch, getAccessToken }: Props) {
   const router = useRouter();
   const signin = useSignin();
   const client: MemoryDiagramClient | null = useMemo(() => {
      if (apiUrl && getAccessToken) return createMemoryDiagramClient({ baseUrl: apiUrl, getAccessToken, fetch: injectedFetch });
      return memoryDiagramClient();
   }, [apiUrl, getAccessToken, injectedFetch]);
   const baseUrl = apiUrl ?? process.env.NEXT_PUBLIC_API_URL?.trim() ?? "";
   const [state, setState] = useState<State>({ kind: "loading" });
   const [attempt, setAttempt] = useState(0);
   const [titles, setTitles] = useState<Readonly<Record<string, string>>>({});
   const [deleting, setDeleting] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   const [message, setMessage] = useState<string | null>(null);

   useEffect(() => {
      if (!client || signin !== "signed-in") return;
      let live = true;
      void client.listAttempts({ limit: 100, offset: 0 }).then((result) => {
         if (!live) return;
         if (result.status === "ok") setState({ kind: "ready", value: result.data });
         else if (result.status === "unauthenticated") setState({ kind: "unauthenticated" });
         else setState({ kind: "failed" });
      });
      return () => {
         live = false;
      };
   }, [client, signin, attempt]);

   const rows = useMemo(() => (state.kind === "ready" ? state.value.items : []), [state]);
   useEffect(() => {
      if (!rows.length || !baseUrl) return;
      let live = true;
      const missing = [...new Set(rows.map((row) => row.content_id))].filter((id) => titles[id] === undefined);
      if (!missing.length) return;
      void Promise.all(missing.map(async (id) => [id, await memoryDiagramTitle(baseUrl, id, injectedFetch ?? fetch)] as const)).then((entries) => {
         if (!live) return;
         setTitles((current) => ({ ...current, ...Object.fromEntries(entries) }));
      });
      return () => {
         live = false;
      };
   }, [rows, baseUrl, injectedFetch, titles]);

   const remove = async (id: string) => {
      if (!client) return;
      setBusy(true);
      setMessage(null);
      const result = await client.deleteAttempt(id);
      setBusy(false);
      if (result.status === "ok" || result.status === "notFound") {
         setDeleting(null);
         setAttempt((value) => value + 1);
         router.refresh();
      } else {
         // The overlay would hide the page-level alert, so a failed delete closes first.
         setDeleting(null);
         setMessage("We could not delete that drawing. Try again.");
      }
   };

   if (signin === "signed-out" || state.kind === "unauthenticated") return <SignInState path="/progress/drawings" holds="Your drawings stay private to you." />;
   if (state.kind === "loading" || signin === "checking") return <p role="status" className="py-12 text-center text-body text-muted-foreground">Loading your drawings…</p>;
   if (state.kind === "failed") {
      return (
         <div role="alert" className="grid justify-items-start gap-3 rounded-lg border border-border bg-surface p-4">
            <p className="m-0 text-body text-muted-foreground">We could not load your drawings.</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => setAttempt((value) => value + 1)}>
               Try again
            </Button>
         </div>
      );
   }
   if (!rows.length) {
      return (
         <div className="rounded-lg border border-border bg-background px-5 py-8 text-center">
            <h2 className="m-0 text-subsection">No drawings yet</h2>
            <p className="mx-auto mt-2 max-w-prose text-body leading-relaxed text-muted-foreground">Open a diagram in a Problem or a Lesson and press Start under “Draw this from memory”.</p>
         </div>
      );
   }
   return (
      <div className="grid gap-4" data-memory-drawings-list="">
         <ul className="m-0 grid list-none gap-2 p-0">
            {rows.map((row) => {
               const title = titles[row.content_id] ?? "A diagram";
               const terminal = row.status !== "active";
               return (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background px-4 py-3">
                     <div className="min-w-0">
                        <h2 className="m-0 truncate text-base font-semibold">{title}</h2>
                        <p className="mt-1 text-sm text-muted-foreground">
                           {statusWords(row.status)}, last saved {when(row.updated_at)}
                        </p>
                     </div>
                     <div className="flex items-center gap-2">
                        <Button asChild variant="outline" className="min-h-11">
                           <Link prefetch={false} href={`/progress/drawings/${encodeURIComponent(row.id)}`}>{terminal ? "Compare" : "Continue"}</Link>
                        </Button>
                        <Button type="button" variant="ghost" className="min-h-11 text-destructive" aria-label={`Delete: ${title}, ${statusWords(row.status)}`} onClick={() => setDeleting(row.id)}>
                           Delete
                        </Button>
                     </div>
                  </li>
               );
            })}
         </ul>
         <p className="m-0 text-sm text-muted-foreground">You can keep 100 drawings, and up to 20 not finished.</p>
         {message ? (
            <p role="alert" className="m-0 rounded-lg bg-surface px-3 py-2 text-sm text-foreground">
               {message}
            </p>
         ) : null}
         <ConfirmDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)} title="Delete this drawing?" confirm="Delete" cancel="Keep it" busy={busy} destructive onConfirm={() => deleting && void remove(deleting)}>
            <p className="m-0">This removes the saved drawing. It cannot be brought back.</p>
         </ConfirmDialog>
      </div>
   );
}
