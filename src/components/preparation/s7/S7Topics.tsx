"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, ArrowRight, FileText, Sparkles, UserRound } from "lucide-react";
import { preparationRepository } from "@/lib/preparation/client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { EvidenceInput, NextProblems, PrepProgress, SkillLabelRow, TopicKeyRow } from "@/lib/preparation/types";
import { PreparationUnavailable } from "@/components/preparation/PreparationUnavailable";
import { Button } from "@/components/ui/button";
import { SectionFailed, usePreparationRead, useSignin } from "@/components/preparation/reads";
import { candidateContentId, CandidateMeta, hasVisibleReasons, noReasonFallback, weakSkillLabels } from "./candidate";
import { SkillLeaf } from "./Leaf";
import { SkillPlate } from "./SkillPlate";
import { StartPracticeControl } from "./StartPracticeControl";
import { S7_HANDOFF_KEY, S7_HEADING_STYLE, SKILL_STATE_TEXT, hueStyle, skillDisplayLabel } from "./presentation";
import { cn } from "@/lib/utils";

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

type TopicView = { kind: "overview" } | { kind: "skill"; key: string } | { kind: "own"; key: string };

/**
 * The S7 topic overview and one-topic views in Progress. They are one client-side island deliberately:
 * specs#596 creates no durable deep links, so private machine labels and owner-entered topic keys never enter
 * a URL, server log, shared snapshot or indexable metadata. The existing Progress evidence display remains untouched.
 */
export function S7Topics({ repository: injected }: { repository?: PreparationRepository }) {
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   if (!repository) return <PreparationUnavailable />;
   if (signin === "checking") {
      return (
         <p role="status" className="mt-8 text-sm text-muted-foreground">
            Checking your sign-in…
         </p>
      );
   }
   if (signin !== "signed-in") return null;
   return <S7TopicReads repository={repository} />;
}

function S7TopicReads({ repository }: { repository: PreparationRepository }) {
   const [progressAttempt, retryProgress] = useRetry();
   const [nextAttempt, retryNext] = useRetry();
   const progress = usePreparationRead(repository, (repo) => repo.readProgress(), progressAttempt);
   const next = usePreparationRead(repository, (repo) => repo.readNextProblems({ limit: 3 }), nextAttempt);
   const [view, setView] = useState<TopicView | null>(null);
   // Read once when this client island mounts. Server rendering never reaches it (sign-in is still being checked),
   // so the private machine label cannot enter shared HTML. The key is removed by the effect below without becoming state.
   const [handoff] = useState(() => window.sessionStorage.getItem(S7_HANDOFF_KEY));
   const overviewHeading = useRef<HTMLHeadingElement>(null);
   const detailHeading = useRef<HTMLHeadingElement>(null);
   const hadDetail = useRef(false);

   useEffect(() => {
      if (handoff) window.sessionStorage.removeItem(S7_HANDOFF_KEY);
   }, [handoff]);

   const handedView: TopicView | null = handoff && progress.kind === "ready" && progress.value.skill_labels.some((row) => row.label === handoff) ? { kind: "skill", key: handoff } : null;
   const shownView: TopicView = view ?? handedView ?? { kind: "overview" };
   const shownKind = shownView.kind;
   const handoffDestination = view === null && handedView !== null;
   const handoffScrolled = useRef(false);

   useEffect(() => {
      if (shownKind === "overview") {
         if (hadDetail.current) overviewHeading.current?.focus({ preventScroll: true });
         hadDetail.current = false;
      } else {
         hadDetail.current = true;
         const firstHandoff = handoffDestination && !handoffScrolled.current;
         window.setTimeout(() => {
            if (firstHandoff) {
               handoffScrolled.current = true;
               detailHeading.current?.closest("[data-s7-topics]")?.scrollIntoView({ block: "start" });
            }
            detailHeading.current?.focus({ preventScroll: true });
         }, 0);
      }
   }, [shownKind, handoffDestination]);

   const openSkill = (key: string) => setView({ kind: "skill", key });
   const openOwn = (key: string) => setView({ kind: "own", key });
   const back = () => setView({ kind: "overview" });

   return (
      <section aria-labelledby={shownView.kind === "overview" ? "s7-topics-heading" : undefined} className="mt-12 border-t border-border/60 pt-10" data-s7-topics>
         {shownView.kind === "overview" ? (
            <TopicOverview
               headingRef={overviewHeading}
               progress={progress}
               next={next}
               retryProgress={retryProgress}
               retryNext={retryNext}
               onOpenSkill={openSkill}
               onOpenOwn={openOwn}
            />
         ) : null}
         {shownView.kind === "skill" && progress.kind === "ready" ? <SkillTopic headingRef={detailHeading} repository={repository} progress={progress.value} skillKey={shownView.key} onBack={back} /> : null}
         {shownView.kind === "own" && progress.kind === "ready" ? <OwnTopic headingRef={detailHeading} progress={progress.value} topicKey={shownView.key} onBack={back} /> : null}
      </section>
   );
}

function TopicOverview({
   headingRef,
   progress,
   next,
   retryProgress,
   retryNext,
   onOpenSkill,
   onOpenOwn,
}: {
   headingRef: React.RefObject<HTMLHeadingElement | null>;
   progress: ReturnType<typeof usePreparationRead<PrepProgress>>;
   next: ReturnType<typeof usePreparationRead<NextProblems>>;
   retryProgress: () => void;
   retryNext: () => void;
   onOpenSkill: (key: string) => void;
   onOpenOwn: (key: string) => void;
}) {
   return (
      <>
         <Link href="/" prefetch={false} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
            <ArrowLeft aria-hidden="true" className="size-4" />
            Home
         </Link>
         <h2 style={S7_HEADING_STYLE} id="s7-topics-heading" ref={headingRef} tabIndex={-1} className="m-0 mt-2 scroll-mt-20 text-[32px]/[1.2] font-semibold tracking-[-0.015em] outline-none">
            Topics
         </h2>
         {progress.kind === "loading" ? (
            <p role="status" className="mt-4 text-body text-muted-foreground">
               Reading your topics…
            </p>
         ) : null}
         {progress.kind === "failed" ? <SectionFailed label="Your topics" onRetry={retryProgress} /> : null}
         {progress.kind === "ready" ? (
            progress.value.skill_labels.length === 0 ? (
               <>
                  <EmptyTopics next={next} retryNext={retryNext} />
                  {progress.value.topic_keys.length > 0 ? (
                     <div className="mt-7">
                        <OwnNotes rows={progress.value.topic_keys} onOpenOwn={onOpenOwn} />
                     </div>
                  ) : null}
               </>
            ) : (
               <div className="mt-3.5 grid gap-8 lg:grid-cols-[minmax(0,1.05fr)_minmax(280px,0.8fr)] lg:items-start">
                  <SkillPlate entries={progress.value.skill_labels.map((row) => ({ label: row.label, state: row.state }))} onOpenSkill={onOpenSkill} />
                  <div className="grid gap-[26px]">
                     <OverviewNext next={next} retryNext={retryNext} />
                     {progress.value.topic_keys.length > 0 ? <OwnNotes rows={progress.value.topic_keys} onOpenOwn={onOpenOwn} /> : null}
                  </div>
               </div>
            )
         ) : (
            <div className="mt-5 max-w-md">
               <OverviewNext next={next} retryNext={retryNext} />
            </div>
         )}
      </>
   );
}

function firstStartable(next: NextProblems) {
   const first = next.items[0];
   return first ? { item: first, contentId: candidateContentId(first) } : null;
}

function OverviewNext({ next, retryNext }: { next: ReturnType<typeof usePreparationRead<NextProblems>>; retryNext: () => void }) {
   return (
      <section aria-labelledby="s7-overview-next" className="border-t-[3px] border-[#a0714a] pt-4 dark:border-[#b08865]">
         <h3 style={S7_HEADING_STYLE} id="s7-overview-next" className="m-0 text-[20px]/[1.3] font-semibold">
            Next up
         </h3>
         {next.kind === "loading" ? (
            <p role="status" className="mt-3 text-sm text-muted-foreground">
               Reading your next Problem…
            </p>
         ) : null}
         {next.kind === "failed" ? (
            <div className="mt-3">
               <p className="m-0 text-sm text-muted-foreground">Your next Problem could not be read right now.</p>
               <button type="button" onClick={retryNext} className="mt-2 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-micro hover:bg-muted">
                  Try again
               </button>
            </div>
         ) : null}
         {next.kind === "ready" ? <NextSummary next={next.value} compact /> : null}
      </section>
   );
}

export function NextSummary({ next, compact = false }: { next: NextProblems; compact?: boolean }) {
   const first = firstStartable(next);
   if (!first) {
      return (
         <div className="mt-3">
            <p className="m-0 text-sm text-muted-foreground">Nothing is suggested now. You can still pick any Problem.</p>
            <Link href="/problems" prefetch={false} className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
               Browse practice
               <ArrowRight aria-hidden="true" className="size-4" />
            </Link>
         </div>
      );
   }
   const { item, contentId } = first;
   return (
      <div className="mt-3">
         <p className={cn("m-0 font-semibold text-foreground", compact ? "text-base" : "text-lg")}>{item.title}</p>
         <CandidateMeta item={item} className="mt-1" />
         {!hasVisibleReasons(item) ? <p className="m-0 mt-2 text-sm text-muted-foreground">{noReasonFallback(next.has_practice_attempt)}</p> : null}
         {contentId ? (
            <div className="mt-3">
               <StartPracticeControl contentId={contentId} title={item.title} prominence="primary" />
            </div>
         ) : null}
      </div>
   );
}

function EmptyTopics({ next, retryNext }: { next: ReturnType<typeof usePreparationRead<NextProblems>>; retryNext: () => void }) {
   const first = next.kind === "ready" ? firstStartable(next.value) : null;
   return (
      <div className="mt-5 grid justify-items-center rounded-2xl border border-border/70 bg-card px-6 py-9 text-center">
         <span aria-hidden="true" className="block w-28">
            <SkillLeaf label={null} state="not_enough_evidence" compact />
         </span>
         <h3 style={S7_HEADING_STYLE} className="m-0 mt-3 text-[23px]/[1.3] font-semibold">No topics yet</h3>
         <p className="m-0 mt-2 max-w-[42ch] text-sm text-muted-foreground">They appear after you practise.</p>
         {next.kind === "failed" ? (
            <div className="mt-4">
               <p className="m-0 text-sm text-muted-foreground">Your next Problem could not be read right now.</p>
               <button type="button" onClick={retryNext} className="mt-2 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-micro hover:bg-muted">
                  Try again
               </button>
            </div>
         ) : first?.contentId ? (
            <div className="mt-4">
               <StartPracticeControl contentId={first.contentId} title={first.item.title} prominence="primary" />
            </div>
         ) : next.kind === "ready" ? (
            <Link href="/problems" prefetch={false} className="mt-4 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-micro hover:bg-muted">
               Browse practice
            </Link>
         ) : null}
      </div>
   );
}

function OwnNotes({ rows, onOpenOwn }: { rows: TopicKeyRow[]; onOpenOwn: (key: string) => void }) {
   return (
      <section aria-labelledby="s7-own-notes">
         <h3 style={S7_HEADING_STYLE} id="s7-own-notes" className="m-0 text-[20px]/[1.3] font-semibold">
            From your own notes
         </h3>
         <ul className="m-0 mt-3 flex list-none flex-wrap gap-2.5 p-0">
            {rows.map((row) => (
               <li key={row.topic_key}>
                  <button type="button" onClick={() => onOpenOwn(row.topic_key)} className="flex min-h-13 items-center gap-2.5 rounded-md border border-dashed border-input bg-card px-3 py-2 text-left transition-micro hover:border-primary hover:bg-muted/50">
                     <FileText aria-hidden="true" className="size-5 text-muted-foreground" />
                     <span>
                        <span style={S7_HEADING_STYLE} className="block text-[17px] font-semibold text-foreground">{row.topic_key}</span>
                        <span className="block text-sm text-muted-foreground">{SKILL_STATE_TEXT[row.state]}</span>
                     </span>
                  </button>
               </li>
            ))}
         </ul>
      </section>
   );
}

function inputRow(inputs: EvidenceInput[], kind: "final_evaluation" | "practice_self_review"): EvidenceInput | null {
   return inputs.find((input) => input.kind === kind) ?? null;
}

function EvidenceSourceRow({ input, label, icon: Icon }: { input: EvidenceInput | null; label: string; icon: typeof Sparkles }) {
   // A missing input row means that input family was not observed at all. It is not negative evidence, so it
   // neither draws flags nor claims "Nothing flagged"; only an observed input with zero negative signs may say that.
   const count = input?.negative_count ?? null;
   return (
      <div className="grid min-h-11 grid-cols-[110px_auto_1fr] items-center gap-3 border-t border-border/70 py-2 first:border-t-0">
         <b className="text-[15px] font-semibold text-foreground">{label}</b>
         <span aria-hidden="true" className="flex gap-1.5 text-(--s7-ink) dark:text-(--s7-dark-ink)">
            {count !== null && count > 0 ? Array.from({ length: count }, (_, index) => <Icon key={index} className="size-4" />) : <span className="text-muted-foreground">–</span>}
         </span>
         <span className="text-right text-sm text-muted-foreground">{count === null ? <span className="sr-only">Not observed</span> : count > 0 ? `Flagged in ${count} ${count === 1 ? "practice" : "practices"}` : "Nothing flagged"}</span>
      </div>
   );
}

function SkillTopic({ headingRef, repository, progress, skillKey, onBack }: { headingRef: React.RefObject<HTMLHeadingElement | null>; repository: PreparationRepository; progress: PrepProgress; skillKey: string; onBack: () => void }) {
   const row = progress.skill_labels.find((candidate) => candidate.label === skillKey) ?? null;
   if (!row) {
      return (
         <MissingTopic headingRef={headingRef} onBack={onBack} label={skillKey} />
      );
   }
   return <SkillTopicBody headingRef={headingRef} repository={repository} progressDate={progress.date} row={row} onBack={onBack} />;
}

function MissingTopic({ headingRef, onBack, label }: { headingRef: React.RefObject<HTMLHeadingElement | null>; onBack: () => void; label: string }) {
   return (
      <>
         <BackButton onBack={onBack} />
         <h2 style={S7_HEADING_STYLE} ref={headingRef} tabIndex={-1} className="m-0 mt-2 text-[32px]/[1.2] font-semibold tracking-[-0.015em] outline-none">
            {skillDisplayLabel(label)}
         </h2>
         <p className="mt-4 text-body text-muted-foreground">This topic is not in the current progress read.</p>
      </>
   );
}

function BackButton({ onBack }: { onBack: () => void }) {
   return (
      <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
         <ArrowLeft aria-hidden="true" className="size-4" />
         Topics
      </button>
   );
}

function SkillTopicBody({ headingRef, repository, progressDate, row, onBack }: { headingRef: React.RefObject<HTMLHeadingElement | null>; repository: PreparationRepository; progressDate: string; row: SkillLabelRow; onBack: () => void }) {
   const [attempt, setAttempt] = useState(0);
   const next = usePreparationRead(repository, (repo) => repo.readNextProblems({ limit: 10 }), attempt);
   const title = skillDisplayLabel(row.label);
   const stateText = SKILL_STATE_TEXT[row.state];
   return (
      <>
         <BackButton onBack={onBack} />
         <div className="mt-3.5 grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1fr)] lg:items-start">
            <div className="rounded-xl border border-border/70 bg-card p-5">
               <div className="mx-auto max-w-80">
                  <SkillLeaf label={row.label} state={row.state} compact fine />
               </div>
            </div>
            <div style={hueStyle(row.label) as CSSProperties}>
               <h2 style={S7_HEADING_STYLE} ref={headingRef} tabIndex={-1} className="m-0 scroll-mt-20 text-[32px]/[1.2] font-semibold tracking-[-0.015em] outline-none">
                  {title}
               </h2>
               <p className={cn("m-0 mt-1 text-sm text-muted-foreground", row.state === "weak" && "font-semibold text-(--s7-ink) dark:text-(--s7-dark-ink)")}>{stateText}</p>
               <section aria-labelledby="s7-skill-evidence" className="mt-5" data-s7-skill-evidence>
                  <h3 style={S7_HEADING_STYLE} id="s7-skill-evidence" className="m-0 text-[20px]/[1.3] font-semibold">
                     {row.state === "weak" ? "Where it showed" : "So far"}
                  </h3>
                  <div className="mt-2">
                     <EvidenceSourceRow input={inputRow(row.inputs, "final_evaluation")} label="AI review" icon={Sparkles} />
                     <EvidenceSourceRow input={inputRow(row.inputs, "practice_self_review")} label="You marked" icon={UserRound} />
                  </div>
                  <p className="m-0 mt-2 text-sm text-muted-foreground">Last 90 days</p>
               </section>
            </div>
         </div>
         <PracticeForSkill skillKey={row.label} progressDate={progressDate} next={next} retry={() => setAttempt((value) => value + 1)} />
      </>
   );
}

function PracticeForSkill({ skillKey, progressDate, next, retry }: { skillKey: string; progressDate: string; next: ReturnType<typeof usePreparationRead<NextProblems>>; retry: () => void }) {
   return (
      <section aria-labelledby="s7-practise-it" className="mt-[22px]" data-s7-practise-it>
         {next.kind === "loading" ? (
            <p role="status" className="text-body text-muted-foreground">
               Reading practice suggestions…
            </p>
         ) : null}
         {next.kind === "failed" ? <SectionFailed label="Practice suggestions" onRetry={retry} /> : null}
         {next.kind === "ready" && next.value.date !== progressDate ? (
            <div>
               <p className="m-0 text-sm text-muted-foreground">Practice suggestions are for a different date than this progress read.</p>
               <button type="button" onClick={retry} className="mt-2 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-micro hover:bg-muted">
                  Try again
               </button>
            </div>
         ) : null}
         {next.kind === "ready" && next.value.date === progressDate ? <PracticeForSkillReady skillKey={skillKey} next={next.value} /> : null}
      </section>
   );
}

function PracticeForSkillReady({ skillKey, next }: { skillKey: string; next: NextProblems }) {
   const matches = next.items.filter((item) => weakSkillLabels(item).includes(skillKey));
   if (matches.length === 0) {
      return (
         <>
            <h3 style={S7_HEADING_STYLE} id="s7-practise-it" className="m-0 text-[20px]/[1.3] font-semibold">
               No Problem to suggest yet
            </h3>
            <p className="m-0 mt-2 max-w-2xl text-sm text-muted-foreground">Suggestions here come only from your own next-Problems list; the catalogue may still have useful practice.</p>
            <Link href="/problems" prefetch={false} className="mt-3 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-micro hover:bg-muted">
               Browse practice
            </Link>
         </>
      );
   }
   return (
      <>
         <h3 style={S7_HEADING_STYLE} id="s7-practise-it" className="m-0 text-[20px]/[1.3] font-semibold">
            Practise it
         </h3>
         <p className="m-0 mt-1 max-w-2xl text-sm text-muted-foreground">This list is filtered from your own next Problems, not a complete catalogue search.</p>
         <ul className="m-0 mt-3 list-none border-y border-border/70 p-0">
            {matches.map((item, index) => {
               const contentId = candidateContentId(item);
               return (
                  <li key={item.rank} className="flex flex-wrap items-center gap-3 border-t border-border/70 py-3 first:border-t-0">
                     <span className="min-w-0 flex-1">
                        <b className="block font-semibold text-foreground">{item.title}</b>
                        <CandidateMeta item={item} className="mt-1" />
                     </span>
                     {contentId ? <StartPracticeControl contentId={contentId} title={item.title} prominence={index === 0 ? "primary" : "secondary"} /> : null}
                  </li>
               );
            })}
         </ul>
      </>
   );
}

function OwnTopic({ headingRef, progress, topicKey, onBack }: { headingRef: React.RefObject<HTMLHeadingElement | null>; progress: PrepProgress; topicKey: string; onBack: () => void }) {
   const row = progress.topic_keys.find((candidate) => candidate.topic_key === topicKey) ?? null;
   if (!row) return <MissingTopic headingRef={headingRef} onBack={onBack} label={topicKey} />;
   return (
      <>
         <BackButton onBack={onBack} />
         <div className="mt-4 max-w-xl rounded-2xl border border-dashed border-input bg-card p-6">
            <p className="m-0 flex items-center gap-2 text-sm text-muted-foreground">
               <FileText aria-hidden="true" className="size-5" />
               Your own note
            </p>
            <h2 style={S7_HEADING_STYLE} ref={headingRef} tabIndex={-1} className="m-0 mt-2 scroll-mt-20 text-[32px]/[1.2] font-semibold tracking-[-0.015em] outline-none">
               {row.topic_key}
            </h2>
            <p className="m-0 mt-1 text-sm text-muted-foreground">{SKILL_STATE_TEXT[row.state]}</p>
            <p className="m-0 mt-4 text-body text-muted-foreground">Mistakes for this note are in your mistake notebook.</p>
            <Button asChild className="mt-4 min-h-11 rounded-full px-4 hover:bg-primary">
               <Link href="/progress/mistakes" prefetch={false}>See your mistakes</Link>
            </Button>
         </div>
      </>
   );
}
