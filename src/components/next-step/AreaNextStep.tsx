"use client";

import { useMemo } from "react";
import { NextStepCard, QuietGroup, QuietRow, type CardState } from "./NextStepCard";
import { useLearnerReads } from "./useLearnerReads";
import { usePremiumEntitlement } from "@/components/layout/usePremiumEntitlement";
import { relativeSaved, resolveLearn, resolvePractice, resolveProgress, type LearnerReads } from "@/lib/next-step/resolve";
import { useAutoRetry, useAutoRetryState } from "./useAutoRetry";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";
import type { SearchIndex } from "@/lib/search/searchIndex";

/** Premium resolves at render time (integrator review, small): it decides nothing the reads ask for, so it is
    applied here rather than re-running every read when it lands. */
function usePremiumReads(reads: LearnerReads): LearnerReads {
   const premium = usePremiumEntitlement();
   return useMemo(() => ({ ...reads, premium: premium === "premium" }), [reads, premium]);
}

/*
 * The area pages' opening composition (owner-approved Design A, 2026-12-27): ONE big card — the single next step —
 * then at most FIVE quiet rows in short groups. A group with no rows is left out. Longer lists open on their own
 * page through a See all row.
 */

const EMPTY_READS: LearnerReads = {
   signedIn: false,
   itemStates: { kind: "notServed" },
   attempts: { kind: "notServed" },
   premium: false,
   practiceOn: false,
   preparationOn: false,
   mistakesDue: { kind: "notServed" },
   todayItems: { kind: "notServed" },
};

/* ————— LEARN ————— */

function autoPhase(card: CardState): "failed" | "ok" | "other" {
   if (card.status === "loading") return "other";
   return card.model.retry ? "failed" : "ok";
}

export function LearnNextStep() {
   const state = useLearnerReads();
   const reads = usePremiumReads(state.status === "ready" ? state.reads : EMPTY_READS);
   const base: CardState = state.status === "loading" ? { status: "loading" } : { status: "ready", model: resolveLearn(state.index, reads), onRetry: state.retry };
   const autoLine = useAutoRetry(autoPhase(base), base.status === "ready" ? base.onRetry : undefined);
   const card: CardState = base.status === "ready" ? { ...base, autoRetryLine: autoLine } : base;

   const rows = useMemo(() => learnRows(state.status === "ready" ? state.index : null, state.status === "ready" ? reads : null), [state, reads]);
   return (
      <>
         <NextStepCard state={card} areaLabel="Your next step in Learn" />
         {rows}
      </>
   );
}

function learnRows(index: SearchIndex | null, reads: Parameters<typeof resolveLearn>[1] | null) {
   // The discovery row is static — it never depends on a read — so it renders in the server HTML exactly where
   // it stands after loading, and the reads-dependent groups join before it without moving or duplicating it.
   const discovery = (
      <QuietGroup label="Learn">
         <QuietRow title="All Tracks" detail="Every published Track, in order." action={{ label: "See all", href: "/tracks/all" }} />
      </QuietGroup>
   );
   if (!reads || !index || !reads.signedIn || reads.itemStates.kind !== "answered") {
      return discovery;
   }
   const { recentIds, completedIds } = reads.itemStates.data;
   // One row per started Track, most recently read first, at most three so the five-row budget holds with the rest.
   const startedTracks: { slug: string; title: string }[] = [];
   for (const id of recentIds) {
      const row = index.items.find((item) => item.content_id === id);
      const placement = row?.placements[0];
      if (!placement) continue;
      if (!startedTracks.some((track) => track.slug === placement.track_slug)) startedTracks.push({ slug: placement.track_slug, title: placement.track_title });
   }
   // The finished ones are dropped BEFORE the budget is taken (Devin Review 0007): three finished Tracks must
   // never fill the slots and hide the Track still in progress.
   const inProgressAll = startedTracks.filter(({ slug }) => {
      const track = index.tracks.find((candidate) => candidate.slug === slug);
      return track?.modules.some((module) => module.items.some((id) => !completedIds.has(id)));
   });

   // The Module's Problem: the practice problem of the module the most recently read lesson sits in.
   let moduleProblem: { title: string; href: string } | null = null;
   for (const id of recentIds) {
      const row = index.items.find((item) => item.content_id === id);
      if (row?.type !== "lesson") continue;
      const track = index.tracks.find((candidate) => candidate.slug === row.placements[0]?.track_slug);
      const mod = track?.modules.find((candidate) => candidate.items.includes(id));
      const problemId = mod?.items.find((itemId) => index.items.find((item) => item.content_id === itemId)?.type === "problem");
      const problem = problemId ? index.items.find((item) => item.content_id === problemId) : undefined;
      if (problem) moduleProblem = { title: problem.title, href: problem.href };
      break;
   }

   // The five-row budget is exact (owner layout rule 2026-12-27): the fixed rows — mistakes due, the Module's
   // Problem, All Tracks — hold their places and the started-Track rows fill what remains.
   const mistakes = reads.preparationOn && reads.mistakesDue.kind === "answered" ? reads.mistakesDue.data.count : 0;
   const trackBudget = Math.max(0, 5 - (mistakes ? 1 : 0) - (moduleProblem ? 1 : 0) - 1);
   const countOf = (slug: string) => {
      const track = index?.tracks.find((candidate) => candidate.slug === slug);
      if (!track) return "Started.";
      const ids = track.modules.flatMap((module) => module.items);
      const read = ids.filter((id) => completedIds.has(id)).length;
      return `Started · ${read} of ${ids.length} read`;
   };
   const inProgress = inProgressAll.slice(0, trackBudget).map((track) => ({ ...track, readOfTotal: countOf(track.slug) }));

   return (
      <>
         {mistakes ? (
            <QuietGroup label="Also today">
               <QuietRow title={`${mistakes} mistake${mistakes === 1 ? "" : "s"} to revise`} detail="Spaced revision keeps what you practiced." action={{ label: "Review", href: "/progress/mistakes" }} />
            </QuietGroup>
         ) : null}
         {moduleProblem ? (
            <QuietGroup label="Practice the module">
               <QuietRow title={moduleProblem.title} detail="The Module's Problem." action={{ label: "Open", href: moduleProblem.href }} />
            </QuietGroup>
         ) : null}
         {inProgress.length ? (
            <QuietGroup label="Your Tracks">
               {inProgress.map((track) => (
                  <QuietRow key={track.slug} title={track.title} detail={track.readOfTotal} action={{ label: "Open", href: `/tracks/${track.slug}` }} trackSlug={track.slug} />
               ))}
            </QuietGroup>
         ) : null}
         {discovery}
      </>
   );
}

/* ————— PRACTICE ————— */

export function PracticeNextStep() {
   const state = useLearnerReads();
   const reads = usePremiumReads(state.status === "ready" ? state.reads : EMPTY_READS);
   const base: CardState = state.status === "loading" ? { status: "loading" } : { status: "ready", model: resolvePractice(state.index, reads), onRetry: state.retry };
   const autoLine = useAutoRetry(autoPhase(base), base.status === "ready" ? base.onRetry : undefined);
   const card: CardState = base.status === "ready" ? { ...base, autoRetryLine: autoLine } : base;

   // Pure derivation, cheap enough to compute in render — the memo's dependencies would change every render anyway.
   const rows = practiceRows(state.status === "ready" ? state.index : null, state.status === "ready" ? reads : null, card.status === "ready" ? card.model.primary.href : null);
   return (
      <>
         <NextStepCard state={card} areaLabel="Your next step in Practice" />
         {rows}
      </>
   );
}

function practiceRows(index: SearchIndex | null, reads: Parameters<typeof resolvePractice>[1] | null, cardHref: string | null) {
   // Up to 3 started Problems, most recently saved first — fewer when the fixed rows would otherwise push the
   // page past the five-row budget (owner layout rule 2026-12-27). The card's own attempt is never repeated in
   // the rows (design re-review 8121976864/1); the small line is the card's stage line (integrator 8122440719).
   // The Practice group itself is static, so it is in the server HTML in the same place and look — only the
   // Started rows wait for the reads.
   const fixedRows = 1 + (preparationExperienceEnabled() ? 2 : 0);
   const startedBudget = Math.max(0, Math.min(3, 5 - fixedRows));
   const started = (reads?.attempts.kind === "answered" ? reads.attempts.data.open : [])
      .filter((attempt) => attempt.attemptHref !== cardHref)
      .slice(0, startedBudget)
      .map((attempt) => {
         const row = index?.items.find((item) => item.content_id === attempt.contentId);
         // The same stage line as the card (integrator 8122440719), never the summary: one line, one fact.
         return { title: row?.title ?? "A Problem", detail: `Stage ${Math.min(attempt.stagesDone + 1, attempt.stagesTotal)} of ${attempt.stagesTotal} · saved ${relativeSaved(attempt.updatedAt)}`, attemptHref: attempt.attemptHref };
      });
   return (
      <>
         {started.length ? (
            <QuietGroup label="Started">
               {started.map((row) => (
                  <QuietRow key={row.attemptHref} title={row.title} detail={row.detail ?? "An open attempt."} action={{ label: "Continue", href: row.attemptHref }} />
               ))}
            </QuietGroup>
         ) : null}
         <QuietGroup label="Practice">
            <QuietRow title="All Problems" detail="Every published Problem, filterable." action={{ label: "See all", href: "/problems" }} />
            {preparationExperienceEnabled() ? <QuietRow title="Mock interviews" detail="A whole interview, start to finish." action={{ label: "Open", href: "/practice/mocks" }} /> : null}
            {preparationExperienceEnabled() ? <QuietRow title="Coding roadmap" detail="Practice done elsewhere, counted here." action={{ label: "Open", href: "/practice/coding" }} /> : null}
         </QuietGroup>
      </>
   );
}

/* ————— PROGRESS ————— */

export function ProgressNextStep() {
   const state = useLearnerReads();
   const reads = usePremiumReads(state.status === "ready" ? state.reads : EMPTY_READS);
   const base: CardState =
      state.status === "loading"
         ? { status: "loading" }
         : { status: "ready", model: resolveProgress(reads, resolveLearn(state.index, reads), state.index), onRetry: state.retry };
   const auto = useAutoRetryState(autoPhase(base), base.status === "ready" ? base.onRetry : undefined);
   // A cold API first fails the catalog read. Progress waits through the automatic retries as loading, with the
   // countdown as its honest status, and only shows the Tracks failure when those retries are exhausted.
   const holdingColdStart = base.status === "ready" && state.status === "ready" && state.index === null && base.model.retry === true && auto.waiting;
   const card: CardState = holdingColdStart ? { status: "loading", waitingLine: auto.line } : base.status === "ready" ? { ...base, autoRetryLine: auto.line } : base;

   const rows = useMemo(() => (state.status === "ready" ? progressRows(reads) : null), [state, reads]);
   return (
      <>
         <NextStepCard state={card} areaLabel="Your next step in Progress" />
         {rows}
      </>
   );
}

function progressRows(reads: Parameters<typeof resolveProgress>[0]) {
   if (!reads.signedIn) return null;
   // Rows lead only to pages that exist (integrator review 8120633072/4): /progress/mistakes and the by-category
   // anchor exist only in the preparation content, so both rows are left out while the experience is off.
   if (!reads.preparationOn) return null;
   const mistakes = reads.mistakesDue.kind === "answered" ? reads.mistakesDue.data.count : 0;
   return (
      <>
         {mistakes > 0 ? (
            <QuietGroup label="Due">
               <QuietRow
                  title={`${mistakes} mistake${mistakes === 1 ? "" : "s"} to revise`}
                  detail="Spaced revision keeps what you practiced."
                  action={{ label: "Review", href: "/progress/mistakes" }}
               />
            </QuietGroup>
         ) : null}
         <QuietGroup label="Progress">
            <QuietRow title="By category" detail="What your work shows, counted plainly." action={{ label: "Open", href: "/progress#by-category" }} />
            <QuietRow title="Mistakes" detail="Your mistake notebook." action={{ label: "Open", href: "/progress/mistakes" }} />
         </QuietGroup>
      </>
   );
}
