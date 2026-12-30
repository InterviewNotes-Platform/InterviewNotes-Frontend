"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft } from "lucide-react";
import { DiagramEditorLoader } from "@/components/practice-graph/DiagramEditorLoader";
import { Button } from "@/components/ui/button";
import { useLeaveGuard } from "@/components/prepare/editor/useLeaveGuard";
import { SaveStatus } from "@/components/ui/save-status";
import { SkipToInput } from "@/components/layout/SkipLink";
import { suppressTabBar } from "@/lib/tabBarSuppression";
import type { MlSubsection } from "@/lib/practice-workspace/stages";
import { STAGE_COPY, isKnownPosition } from "@/lib/practice-workspace/stages";
import type { AttemptDetailOut, AttemptStatus, Position, StageStatus } from "@/lib/practice-workspace/types";
import { AiPracticePanel } from "./AiPracticePanel";
import { BriefDialog } from "./BriefDialog";
import { FinishDialog } from "./FinishDialog";
import { StageEditor } from "./StageEditor";
import { StageGuide } from "./StageGuide";
import { StageNav } from "./StageNav";
import { useAttemptWorkspace, type DiagramState } from "./useAttemptWorkspace";
import { useFinish } from "./useFinish";
import { useStageGuide } from "./useStageGuide";

interface Props {
   detail: AttemptDetailOut;
   /** The Problem's authored ML sub-sections, when the caller knows them; see `stageFields`. The frozen attempt detail does not carry them. */
   mlSubsections?: readonly MlSubsection[];
   /** The attempt ended here (submit, reveal, abandon): read it again and show its canonical state. */
   onEnded?: () => void;
   /** Read the attempt again from the server (after a submit conflict, the learner's choice). */
   onReload?: () => void;
}

const ENDED: Partial<Record<AttemptStatus, string>> = {
   submitted: "This attempt was submitted. Your work is shown here as you left it and can no longer be changed.",
   evaluating: "This attempt was submitted. Your work is shown here as you left it and can no longer be changed.",
   evaluated: "This attempt was submitted. Your work is shown here as you left it and can no longer be changed.",
   evaluation_failed: "This attempt was submitted. Your work is shown here as you left it and can no longer be changed.",
   ended_by_reveal: "You revealed the reference, so this attempt has ended. Your work is shown here as you left it and can no longer be changed.",
   abandoned: "This attempt was abandoned. Your work is shown here as you left it and can no longer be changed.",
};

/** The Problem's own reader page, from its content ID (`problem.<slug>`); null for anything else, so no link is invented. */
const readerHref = (contentId: string) => (/^problem\.[a-z0-9][a-z0-9._-]*$/.test(contentId) ? `/problems/${contentId.slice("problem.".length)}` : null);

/** The stage to open when the learner returns: the first one not done or skipped, else the last. Read from the saved state the server returned. */
function resumeStage(positions: readonly Position[], statuses: ReadonlyMap<Position, StageStatus>): Position {
   return positions.find((position) => {
      const status = statuses.get(position);
      return status !== "done" && status !== "skipped";
   }) ?? positions[positions.length - 1];
}

/** The one diagram of the attempt, wherever it is shown: loading, a retry when it could not be read, or the editor. */
function DiagramArea({ diagram, readOnly, variant, overlay }: { diagram: DiagramState; readOnly: boolean; variant: "design" | "split"; overlay?: ReactNode }) {
   if (diagram.kind === "loading") {
      return (
         <p role="status" className="py-12 text-center text-body text-muted-foreground">
            Loading your diagram…
         </p>
      );
   }
   if (diagram.kind === "failed") {
      return (
         <div role="alert" className="grid justify-items-center gap-3 rounded-lg bg-surface px-6 py-10 text-center">
            <p className="m-0 text-body text-muted-foreground">We could not load your diagram. Your written work is not affected.</p>
            <Button type="button" className="min-h-11" onClick={diagram.retry}>
               Try again
            </Button>
         </div>
      );
   }
   return <DiagramEditorLoader engine={diagram.engine} refusal={diagram.refusal} readOnly={readOnly} variant={variant} canvasOverlay={overlay} />;
}

/**
 * The active practice workspace (Editorial Canvas): stage navigation, the attempt's one diagram as the primary surface, a collapsible
 * written-notes sheet, a quiet guide, the Problem brief, pull-open AI and one honest save status. State is in memory only; the server
 * holds the attempt.
 */
const NOOP = () => undefined;

export function AttemptWorkspace({ detail, mlSubsections: given, onEnded = NOOP, onReload = NOOP }: Props) {
   // The workspace during an attempt is the tab bar's third exception: the attempt keeps the whole screen.
   useEffect(() => suppressTabBar("practice-attempt"), []);

   // A-02: the attempt detail names the authored ML sub-sections; a caller's list (tests) still wins.
   const mlSubsections = given ?? detail.challenge?.stages.find((stage) => stage.position === "ml_reasoning")?.subsections;
   const workspace = useAttemptWorkspace(detail);
   const { engines, snapshots, positions, status, summary, pending, settle, end, diagram } = workspace;
   const finish = useFinish(detail.id, workspace, onEnded);
   // While an ending is in flight or its outcome is unknown, nothing may change what a retry would mean.
   const readOnly = status !== "active" || finish.locked;
   // Editorial Canvas: the board stays visible as the primary work surface; the written sheet and AI are collapsible companions.
   const [notesOpen, setNotesOpen] = useState(true);
   // The skip link opens the sheet synchronously so the stage's written field exists to focus (flushSync:
   // the focus lookup in the same click task must see the open panel).
   const openNotesForSkip = useCallback(() => {
      flushSync(() => setNotesOpen(true));
   }, []);
   const [aiOpen, setAiOpen] = useState(false);
   const guide = useStageGuide(detail, end);
   // Where the learner resumes is decided once, from the saved state they returned to; marking a stage done must not move them off it.
   const [current, setCurrent] = useState<Position | null>(() => {
      const known = detail.spine.filter(isKnownPosition).filter((position) => detail.stage_work.some((stage) => stage.position === position));
      return known.length > 0 ? resumeStage(known, new Map(detail.stage_work.map((stage) => [stage.position, stage.status] as const))) : null;
   });
   const heading = useRef<HTMLHeadingElement>(null);
   const moved = useRef(false);

   // Warn before the tab closes with work the server does not hold. No request is made on unload: nothing there can be relied on.
   useEffect(() => {
      if (!pending) return;
      const warn = (event: BeforeUnloadEvent) => event.preventDefault();
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
   }, [pending]);
   const { leaving } = useLeaveGuard({ active: pending, settle });

   const statuses = new Map<Position, StageStatus>();
   if (snapshots) for (const [position, snap] of snapshots) statuses.set(position, snap.draft.status);
   const active = current;

   const go = useCallback((position: Position) => {
      moved.current = true;
      setCurrent(position);
   }, []);
   useEffect(() => {
      if (moved.current) heading.current?.focus();
   }, [current]);

   if (!engines || !snapshots || active === null) {
      return (
         <p role="status" className="py-12 text-center text-body text-muted-foreground">
            Loading your attempt…
         </p>
      );
   }

   const index = positions.indexOf(active);
   const engine = engines.get(active)!;
   const ended = ENDED[status] ?? null;
   const frame = snapshots.get("frame");
   const ownQuestions = (frame?.saved.fields.clarifying_questions ?? "").trim() !== "";
   const back = readerHref(detail.content_id);

   return (
      <div data-practice-workspace="" className="mx-auto w-full max-w-[96rem] px-4 pb-10 md:px-6 lg:px-8 lg:pb-14">
         <SkipToInput target="practice-notes-panel" label="Skip to writing" prepare={openNotesForSkip} />
         <main className="grid min-w-0 gap-4">
            <header className="sticky top-0 z-30 -mx-4 grid grid-cols-[minmax(0,1fr)] gap-3 border-b border-border bg-background px-4 py-3 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8">
               <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
                  <div className="flex min-w-0 items-center gap-3">
                     {back ? (
                        // §7: the workspace keeps no full trail — the way back is the Problem itself, titled.
                        <Link href={back} prefetch={false} className="inline-flex min-h-11 min-w-0 items-center gap-1 truncate text-supporting text-muted-foreground transition-micro hover:text-foreground">
                           <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
                           <span className="truncate">{detail.challenge?.title ?? "The Problem"}</span>
                        </Link>
                     ) : (
                        <p className="m-0 truncate font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-body font-semibold" title={detail.challenge?.title}>
                           {detail.challenge?.title ?? "Practice attempt"}
                        </p>
                     )}
                     <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-supporting text-muted-foreground">{detail.mode === "ai" ? "AI-guided" : "Self-guided"}</span>
                  </div>
                  <div className="flex items-center gap-3">
                     <SaveStatus status={summary.state} message={summary.message} />
                     <BriefDialog challenge={detail.challenge} />
                     {status === "active" ? <FinishDialog attemptId={detail.id} mode={detail.mode} pending={pending} positions={positions} statuses={statuses} diagram={diagram} finish={finish} onReload={onReload} /> : null}
                  </div>
               </div>
               <StageNav positions={positions} current={active} statuses={statuses} troubled={summary.troubled} onSelect={go} />
            </header>

            {leaving ? (
               <p role="status" className="m-0 mt-3 text-supporting text-muted-foreground">
                  Saving before you leave…
               </p>
            ) : null}

            {ended ? (
               <p role="note" className="mt-6 mb-0 rounded-lg border border-border bg-surface p-4 text-body">
                  {ended}
               </p>
            ) : null}

            <section aria-label="Whiteboard workspace" className="grid min-w-0 gap-3">
               <div className="min-w-0">
                  <p className="m-0 text-supporting font-semibold tracking-wide text-primary uppercase">
                     <span>
                        Stage {index + 1} of {positions.length}
                     </span>
                     <span className="text-muted-foreground"> · Editorial canvas</span>
                  </p>
                  <h1 ref={heading} tabIndex={-1} className="m-0 mt-1 font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-title outline-none">
                     {STAGE_COPY[active].label}
                  </h1>
                  <p className="m-0 mt-2 max-w-3xl text-body text-pretty text-muted-foreground">
                     {STAGE_COPY[active].intent} {active === "design" ? "Draw it on the canvas, or build it in the Outline; the written notes stay in the sheet below." : "Use the board as your working model while you write this stage."}
                  </p>
               </div>
               <div className="min-w-0">
                  <DiagramArea
                     diagram={diagram}
                     readOnly={readOnly}
                     variant="design"
                     overlay={
                        detail.mode === "ai" ? (
                           <div className={`absolute left-3 top-3 z-40 flex max-h-[calc(100%_-_1.5rem)] flex-col ${aiOpen ? "w-[min(26rem,calc(100%_-_1.5rem))]" : "w-fit"}`}>
                              <Button type="button" variant="outline" className="min-h-11 shrink-0 bg-background/95 shadow-lg" aria-expanded={aiOpen} aria-controls="ai-critique-panel" onClick={() => setAiOpen((open) => !open)}>
                                 {aiOpen ? "Hide AI" : "Check board (AI)"}
                              </Button>
                              <div id="ai-critique-panel" hidden={!aiOpen} className="mt-2 flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-background shadow-xl">
                                 <div className="shrink-0 border-b border-border px-3 py-2">
                                    <p className="m-0 text-supporting font-semibold text-muted-foreground">AI critique · pull only</p>
                                 </div>
                                 <div className="min-h-0 flex-1 overflow-y-auto">
                                    <AiPracticePanel attemptId={detail.id} position={active} readOnly={readOnly} />
                                 </div>
                              </div>
                           </div>
                        ) : undefined
                     }
                  />
               </div>
            </section>

            <section id="practice-design-notes" aria-label="Written stage notes" className="z-20 mt-2">
               <div className="mx-auto max-w-[96rem] overflow-hidden rounded-lg border border-border bg-background">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2">
                     <Button type="button" variant="outline" className="min-h-11" aria-expanded={notesOpen} aria-controls="practice-notes-panel" onClick={() => setNotesOpen((open) => !open)}>
                        {notesOpen ? "Hide notes sheet" : "Open notes sheet"}
                     </Button>
                     <p className="m-0 text-supporting text-muted-foreground">{STAGE_COPY[active].label} writing and guidance</p>
                  </div>
                  <div id="practice-notes-panel" hidden={!notesOpen} className="border-t border-border px-4 py-5">
                     <div className="grid gap-10 lg:grid-cols-[minmax(0,44rem)_minmax(16rem,20rem)] lg:justify-center lg:gap-14">
                        <StageEditor
                           key={active}
                           asNotes
                           attemptId={detail.id}
                           position={active}
                           index={index}
                           total={positions.length}
                           engine={engine}
                           readOnly={readOnly}
                           mlSubsections={mlSubsections}
                           previous={index > 0 ? positions[index - 1] : null}
                           next={index < positions.length - 1 ? positions[index + 1] : null}
                           onGo={go}
                        />
                        <div className="min-w-0 lg:border-l lg:border-border lg:pl-8">
                           <p className="m-0 mb-4 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">{STAGE_COPY[active].label}</p>
                           <StageGuide position={active} challenge={detail.challenge} guide={guide} readOnly={readOnly} ownQuestionsSaved={ownQuestions} />
                        </div>
                     </div>
                  </div>
               </div>
            </section>
         </main>
      </div>
   );
}
