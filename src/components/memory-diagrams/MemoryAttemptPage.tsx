"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/practice-workspace/ConfirmDialog";
import { architectureView } from "@/components/learning/architectureView";
import { useLeaveGuard } from "@/components/prepare/editor/useLeaveGuard";
import { SignInState, useSignin } from "@/components/preparation/reads";
import { createMemoryDiagramClient, memoryDiagramClient, newIdempotencyKey, type MemoryDiagramClient } from "@/lib/memory-diagrams/client";
import { createMemoryDiagramEngine } from "@/lib/memory-diagrams/graphResource";
import { memoryDiagramTitle } from "@/lib/memory-diagrams/titles";
import { hasMemoryStudyOnce, markMemoryStudyOnce, takeMemoryStudyOnce } from "@/lib/memory-diagrams/studyMarkers";
import { useSessionGeneration } from "@/hooks/use-session-owner";
import type { MemoryDiagramAttemptDetail, MemoryDiagramComparison, MemoryDiagramReference } from "@/lib/memory-diagrams/types";
import type { DiagramEngine, Refusal } from "@/lib/practice-graph/diagramSave";
import { diffDiagram } from "@/lib/practice-graph/diagramSave";
import { draftFromServer } from "@/lib/practice-graph/model";
import { MemoryBoard } from "./MemoryBoard";
import { MemoryComparison } from "./MemoryComparison";
import { MemoryStudy } from "./MemoryStudy";
import { StaticLearnerGraph } from "./StaticLearnerGraph";

interface Props {
   attemptId: string;
   apiUrl?: string;
   fetch?: typeof fetch;
   getAccessToken?: () => Promise<string | null>;
}

type Read<T> = { kind: "loading" } | { kind: "failed" } | { kind: "unauthenticated" } | { kind: "gone" } | { kind: "ready"; value: T };

function Failure({ retry, children }: { retry: () => void; children: React.ReactNode }) {
   return (
      <div role="alert" className="grid justify-items-start gap-3 rounded-lg border border-border bg-surface p-4">
         <p className="m-0 text-body text-muted-foreground">{children}</p>
         <Button type="button" variant="outline" className="min-h-11" onClick={retry}>
            Try again
         </Button>
      </div>
   );
}

function statusWords(status: MemoryDiagramAttemptDetail["status"]): string {
   return status === "active" ? "Not finished" : status === "completed" ? "Finished" : "Gave up";
}



function saveWords(snapshot: { phase: string; dirty: boolean } | null): string | null {
   if (!snapshot) return null;
   if (snapshot.phase === "saving") return "Saving…";
   if (snapshot.phase === "saved") return "Saved";
   if (snapshot.phase === "offline" || snapshot.phase === "conflict" || snapshot.phase === "invalid" || snapshot.phase === "signin" || snapshot.phase === "gone") return "Not saved";
   if (snapshot.phase === "terminal" && snapshot.dirty) return "Not saved";
   if (snapshot.dirty) return "Saving soon";
   return null;
}

/** One private memory-diagram attempt. Active attempts never show the pinned reference after the first study sitting;
    terminal attempts read only their own saved terminal graph plus the comparison route. */
export function MemoryAttemptPage(props: Props) {
   const generation = useSessionGeneration();
   // Private drawing state belongs to exactly one session identity. A sign-out or account switch starts
   // from nothing for the next identity instead of reusing the prior account's in-flight rows or draft.
   return <MemoryAttemptPageSession key={generation} {...props} />;
}

function MemoryAttemptPageSession({ attemptId, apiUrl, fetch: injectedFetch, getAccessToken }: Props) {
   const router = useRouter();
   const signin = useSignin();
   const client: MemoryDiagramClient | null = useMemo(() => {
      if (apiUrl && getAccessToken) return createMemoryDiagramClient({ baseUrl: apiUrl, getAccessToken, fetch: injectedFetch });
      return memoryDiagramClient();
   }, [apiUrl, getAccessToken, injectedFetch]);
   const baseUrl = apiUrl ?? process.env.NEXT_PUBLIC_API_URL?.trim() ?? "";
   const [detail, setDetail] = useState<Read<MemoryDiagramAttemptDetail>>({ kind: "loading" });
   const [detailTry, setDetailTry] = useState(0);
   const [reference, setReference] = useState<Read<MemoryDiagramReference>>({ kind: "loading" });
   const [referenceTry, setReferenceTry] = useState(0);
   const [comparison, setComparison] = useState<Read<MemoryDiagramComparison>>({ kind: "loading" });
   const [comparisonTry, setComparisonTry] = useState(0);
   const [title, setTitle] = useState("A diagram");
   const [engine, setEngine] = useState<DiagramEngine | null>(null);
   const [refusal, setRefusal] = useState<Refusal | null>(null);
   const [study] = useState(() => hasMemoryStudyOnce(attemptId));
   const [studying, setStudying] = useState(study);
   const [confirming, setConfirming] = useState<"finish" | "giveup" | null>(null);
   const [deleting, setDeleting] = useState(false);
   const [busy, setBusy] = useState(false);
   const [message, setMessage] = useState<string | null>(null);
   const terminalKnown = useRef(false);
   const engineRef = useRef<DiagramEngine | null>(null);

   // Reading the one-shot marker is pure; consuming it is an effect. That keeps the immediate
   // post-Start sitting intact under React StrictMode while a later reopen still has no peek.
   useEffect(() => {
      if (study) takeMemoryStudyOnce(attemptId);
   }, [study, attemptId]);

   useEffect(() => {
      if (!client || signin !== "signed-in") return;
      let live = true;
      void client.getAttempt(attemptId).then((result) => {
         if (!live) return;
         if (result.status === "ok") setDetail({ kind: "ready", value: result.data });
         else if (result.status === "unauthenticated") setDetail({ kind: "unauthenticated" });
         else if (result.status === "notFound" || result.status === "disabled") setDetail({ kind: "gone" });
         else setDetail({ kind: "failed" });
      });
      return () => {
         live = false;
      };
   }, [client, signin, attemptId, detailTry]);

   const detailValue = detail.kind === "ready" ? detail.value : null;
   useEffect(() => {
      if (!detailValue || !baseUrl) return;
      let live = true;
      void memoryDiagramTitle(baseUrl, detailValue.content_id, injectedFetch ?? fetch).then((value) => {
         if (live) setTitle(value);
      });
      return () => {
         live = false;
      };
   }, [detailValue, baseUrl, injectedFetch]);

   // The initial study sitting reads the pinned reference only. An active attempt without the one-shot marker never does:
   // it goes straight to the learner drawing, with no peek or study-again state.
   useEffect(() => {
      if (!client || !detailValue || detailValue.status !== "active" || !studying) return;
      let live = true;
      void client.getReference(attemptId).then((result) => {
         if (!live) return;
         if (result.status === "ok") setReference({ kind: "ready", value: result.data });
         else if (result.status === "unauthenticated") setReference({ kind: "unauthenticated" });
         else if (result.status === "notFound" || result.status === "disabled") setReference({ kind: "gone" });
         else setReference({ kind: "failed" });
      });
      return () => {
         live = false;
      };
   }, [client, detailValue, studying, attemptId, referenceTry]);

   useEffect(() => {
      if (!client || !detailValue || detailValue.status === "active") return;
      let live = true;
      void client.getComparison(attemptId).then((result) => {
         if (!live) return;
         if (result.status === "ok") setComparison({ kind: "ready", value: result.data });
         else if (result.status === "unauthenticated") setComparison({ kind: "unauthenticated" });
         else if (result.status === "notFound" || result.status === "disabled") setComparison({ kind: "gone" });
         else setComparison({ kind: "failed" });
      });
      return () => {
         live = false;
      };
   }, [client, detailValue, attemptId, comparisonTry]);

   // One engine for the server-saved active graph. It is never seeded with sample or reference content.
   useEffect(() => {
      if (!client || !detailValue || detailValue.status !== "active") return;
      let current = true;
      void Promise.resolve().then(() => {
         if (!current) return;
         const created = createMemoryDiagramEngine(client, attemptId, detailValue, (next) => current && setRefusal(next), () => {
            terminalKnown.current = true;
            void client.getAttempt(attemptId).then((result) => {
               // A terminal answer cannot save later edits. When this sitting still holds rejected work, keep that
               // visible in the halted editor instead of replacing it with the comparison and discarding it silently.
               if (current && result.status === "ok" && result.data.status !== "active" && !created.hasPendingWork) setDetail({ kind: "ready", value: result.data });
            });
         });
         engineRef.current = created;
         if (terminalKnown.current) created.halt();
         setEngine(created);
      });
      return () => {
         current = false;
         const created = engineRef.current;
         engineRef.current = null;
         if (created) created.dispose();
      };
   }, [client, detailValue, attemptId]);

   const tick = useRef(0);
   const subscribe = useCallback(
      (notify: () => void) => {
         if (!engine) return () => undefined;
         return engine.subscribe(() => {
            tick.current += 1;
            notify();
         });
      },
      [engine],
   );
   useSyncExternalStore(subscribe, () => tick.current, () => 0);
   const snapshot = engine?.getSnapshot() ?? null;
   const pending = Boolean(engine?.hasPendingWork);
   const settle = useCallback(async () => {
      if (!engine) return true;
      await engine.settle();
      const current = engine.getSnapshot();
      return diffDiagram(current.draft, current.saved) === null && current.phase !== "conflict" && current.phase !== "invalid" && current.phase !== "offline" && current.phase !== "saving";
   }, [engine]);
   useLeaveGuard({ active: Boolean(engine && detailValue?.status === "active" && pending), settle });
   // In-app exits can try to save first; a reload or tab close cannot. Warn there while the server lacks the drawing.
   useEffect(() => {
      if (!engine || detailValue?.status !== "active" || !pending) return;
      const warn = (event: BeforeUnloadEvent) => event.preventDefault();
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
   }, [engine, detailValue?.status, pending]);

   const endAttempt = async (kind: "finish" | "giveup") => {
      if (!client || !detailValue || !engine) return;
      setBusy(true);
      setMessage(null);
      const clean = await settle();
      if (!clean) {
         setBusy(false);
         setConfirming(null);
         setMessage("Save or resolve the unsaved changes first. Nothing was finished or given up.");
         return;
      }
      const saved = engine.getSnapshot().saved;
      const result = kind === "finish" ? await client.completeAttempt(attemptId, { version: saved.version }) : await client.abandonAttempt(attemptId, { version: saved.version });
      setBusy(false);
      if (result.status === "ok") {
         terminalKnown.current = true;
         engine.halt();
         setConfirming(null);
         // The terminal fallback must still be the learner's server-saved graph, including edits autosaved
         // after the first active-detail read. Completion metadata itself does not repeat that graph.
         setDetail({ kind: "ready", value: { ...detailValue, graph: saved.graph, layout: saved.layout, tombstones: saved.tombstones, status: result.data.status, version: result.data.version, updated_at: result.data.updated_at, completed_at: result.data.completed_at, abandoned_at: result.data.abandoned_at, newer_content_available: result.data.newer_content_available, graph_hash: result.data.graph_hash, topology_hash: result.data.topology_hash } });
         return;
      }
      if (result.status === "failed" && result.code === "version_conflict") setMessage("This drawing changed somewhere else. Resolve the save conflict before ending it.");
      else if (result.status === "failed" && result.code === "invalid_transition") {
         terminalKnown.current = true;
         engine.halt();
         const reread = await client.getAttempt(attemptId);
         if (reread.status === "ok" && reread.data.status !== "active") {
            setConfirming(null);
            setDetail({ kind: "ready", value: reread.data });
         } else setMessage("This drawing has already ended. Reload it to see its comparison.");
      } else setMessage("We could not end the drawing. Try again.");
   };

   const studyAgain = async () => {
      if (!client || !detailValue) return;
      setBusy(true);
      setMessage(null);
      const result = await client.createAttempt({ content_id: detailValue.content_id, interaction_id: detailValue.interaction_id }, newIdempotencyKey());
      setBusy(false);
      if (result.status === "ok") {
         markMemoryStudyOnce(result.data.id);
         router.push(`/progress/drawings/${encodeURIComponent(result.data.id)}`);
         return;
      }
      if (result.status === "failed" && result.code === "memory_diagram_active_exists" && result.attemptId) {
         router.push(`/progress/drawings/${encodeURIComponent(result.attemptId)}`);
         return;
      }
      setMessage("We could not start another drawing now. Your finished drawing is still here.");
   };

   const deleteAttempt = async () => {
      if (!client) return;
      setBusy(true);
      setMessage(null);
      const result = await client.deleteAttempt(attemptId);
      setBusy(false);
      if (result.status === "ok") {
         router.push("/progress/drawings");
         return;
      }
      setDeleting(false);
      setMessage("We could not delete this drawing. It is still here.");
   };

   if (signin === "signed-out" || detail.kind === "unauthenticated") return <SignInState path={`/progress/drawings/${encodeURIComponent(attemptId)}`} holds="Your drawing stays private to you." />;
   if (!client || detail.kind === "gone") {
      return (
         <div className="grid gap-3">
            <h1 className="m-0 text-title">A drawing</h1>
            <p className="text-body text-muted-foreground">This drawing is not available.</p>
            <Button asChild variant="outline" className="min-h-11 justify-self-start">
               <Link prefetch={false} href="/progress/drawings">Your drawings</Link>
            </Button>
         </div>
      );
   }
   if (detail.kind === "loading" || signin === "checking") return <p role="status" className="py-12 text-center text-body text-muted-foreground">Loading your drawing…</p>;
   if (detail.kind === "failed") return <Failure retry={() => setDetailTry((value) => value + 1)}>We could not load your drawing. Nothing is invented here.</Failure>;
   const attempt = detail.value;

   if (attempt.status === "active" && studying) {
      if (reference.kind === "loading") return <p role="status" className="py-12 text-center text-body text-muted-foreground">Loading the diagram you pinned…</p>;
      if (reference.kind === "failed") return <Failure retry={() => setReferenceTry((value) => value + 1)}>We could not load the diagram you studied. Your drawing is safe.</Failure>;
      if (reference.kind === "gone" || reference.kind === "unauthenticated") return <Failure retry={() => setReferenceTry((value) => value + 1)}>The diagram you studied is not available to you now. Your drawing is still here.</Failure>;
      const pinned = reference.value;
      const view = architectureView(pinned.reference_interaction);
      if (pinned.reference_state !== "available" || !view?.scene) {
         return (
            <div className="grid gap-4">
               <h1 className="m-0 text-title">Draw from memory</h1>
               <Failure retry={() => setReferenceTry((value) => value + 1)}>The diagram you studied is not available to you now. Your drawing is still here.</Failure>
               <Button asChild variant="outline" className="min-h-11 justify-self-start">
                  <Link prefetch={false} href="/progress/drawings">Your drawings</Link>
               </Button>
            </div>
         );
      }
      return (
         <div className="grid gap-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
               <div>
                  <p className="m-0 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Draw from memory</p>
                  <h1 className="m-0 text-title">{view.title}</h1>
               </div>
               <Button asChild variant="outline" className="min-h-11">
                  <Link prefetch={false} href="/progress/drawings">Your drawings</Link>
               </Button>
            </div>
            {pinned.newer_content_available ? <p className="m-0 rounded-lg bg-surface px-3 py-2 text-sm text-foreground">There is a newer version of this page. Here you see the one you studied.</p> : null}
            <MemoryStudy view={view} onHide={() => setStudying(false)} />
         </div>
      );
   }

   if (attempt.status === "active") {
      return (
         <div className="grid gap-4">
            <div className="flex flex-wrap items-end justify-between gap-2">
               <div>
                  <p className="m-0 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Draw from memory · {statusWords(attempt.status)}</p>
                  <h1 className="m-0 text-title">{title}</h1>
                  <p className="mt-1 text-sm text-muted-foreground">Only your own saved drawing is here. There is no peek at the diagram you studied.</p>
                  {saveWords(snapshot) ? <p role="status" className="mt-1 text-sm text-muted-foreground">{saveWords(snapshot)}</p> : null}
               </div>
               <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy || !engine} onClick={() => setConfirming("finish")}>
                     Finish
                  </Button>
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy || !engine} onClick={() => setConfirming("giveup")}>
                     Give up and compare
                  </Button>
                  <Button asChild variant="ghost" className="min-h-11">
                     <Link prefetch={false} href="/progress/drawings">Your drawings</Link>
                  </Button>
               </div>
            </div>
            <ConfirmDialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)} title={confirming === "giveup" ? "Give up and compare?" : "Finish this drawing?"} confirm={confirming === "giveup" ? "Give up" : "Finish"} cancel="Keep drawing" busy={busy} destructive onConfirm={() => confirming && void endAttempt(confirming)}>
               <p className="m-0">{"You can't change it after that. You can still download your data or delete this drawing."}</p>
            </ConfirmDialog>
            {message ? (
               <p role="alert" className="m-0 rounded-lg bg-surface px-3 py-2 text-sm text-foreground">
                  {message}
               </p>
            ) : null}
            {engine ? <MemoryBoard diagram={{ kind: "ready", engine, refusal }} readOnly={false} /> : <p role="status" className="py-12 text-center text-body text-muted-foreground">Loading your drawing…</p>}
            <p className="sr-only" data-save-phase={snapshot?.phase ?? "loading"} />
         </div>
      );
   }

   // Terminal: comparison is the primary route. A retryable comparison failure falls back to the attempt detail's
   // terminal learner graph; if that detail also failed, the earlier ordinary page failure has already been shown.
   const learnerDraft = draftFromServer(attempt.graph, attempt.layout);
   const learnerOnly = (text: string, retry?: () => void) => (
      <div className="grid gap-4">
         <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
               <p className="m-0 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Draw from memory · {statusWords(attempt.status)}</p>
               <h1 className="m-0 text-title">{title}</h1>
            </div>
            <Button asChild variant="outline" className="min-h-11">
               <Link prefetch={false} href="/progress/drawings">Your drawings</Link>
            </Button>
         </div>
         <p role="note" className="m-0 rounded-lg bg-surface px-3 py-2 text-sm text-foreground">
            {text}
         </p>
         {retry ? (
            <Button type="button" variant="outline" className="min-h-11 justify-self-start" onClick={retry}>
               Try again
            </Button>
         ) : null}
         <StaticLearnerGraph draft={learnerDraft} ariaLabel={`Your saved drawing of ${title}`} />
         <p className="m-0 text-sm text-muted-foreground">You can look, but not change it.</p>
      </div>
   );

   if (comparison.kind === "loading") return <p role="status" className="py-12 text-center text-body text-muted-foreground">Loading the comparison…</p>;
   if (comparison.kind === "failed") return learnerOnly("We could not load the diagram you studied. Your drawing is safe.", () => setComparisonTry((value) => value + 1));
   if (comparison.kind === "gone" || comparison.kind === "unauthenticated") return learnerOnly("We could not load the diagram you studied. Your drawing is safe.", () => setComparisonTry((value) => value + 1));
   const result = comparison.value;
   if (result.reference_state !== "available" || !architectureView(result.reference_interaction)?.scene) return learnerOnly("The diagram you studied is not available to you now. Your drawing is still here.");
   return (
      <div className="grid gap-4">
         <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
               <p className="m-0 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Draw from memory · {statusWords(attempt.status)}</p>
               <h1 className="m-0 text-title">{title}</h1>
            </div>
            <div className="flex flex-wrap gap-2">
               <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => void studyAgain()}>
                  Study and draw again
               </Button>
               <Button asChild variant="outline" className="min-h-11">
                  <Link prefetch={false} href="/progress/drawings">Your drawings</Link>
               </Button>
               <Button type="button" variant="ghost" className="min-h-11 text-destructive" disabled={busy} onClick={() => setDeleting(true)}>
                  Delete
               </Button>
            </div>
         </div>
         {message ? (
            <p role="alert" className="m-0 rounded-lg bg-surface px-3 py-2 text-sm text-foreground">
               {message}
            </p>
         ) : null}
         <MemoryComparison comparison={result} title={title} />
         <p className="m-0 text-sm text-muted-foreground">You can look, but not change it.</p>
         <ConfirmDialog open={deleting} onOpenChange={(open) => !open && setDeleting(false)} title="Delete this drawing?" confirm="Delete" cancel="Keep it" busy={busy} destructive onConfirm={() => void deleteAttempt()}>
            <p className="m-0">This removes the saved drawing. It cannot be brought back.</p>
         </ConfirmDialog>
      </div>
   );
}
