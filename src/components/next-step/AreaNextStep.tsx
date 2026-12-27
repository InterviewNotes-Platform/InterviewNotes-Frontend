"use client";

import { useMemo } from "react";
import { NextStepCard, QuietGroup, QuietRow, type CardState } from "./NextStepCard";
import { useLearnerReads } from "./useLearnerReads";
import { resolveLearn, resolvePractice, resolveProgress } from "@/lib/next-step/resolve";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";
import type { SearchIndex } from "@/lib/search/searchIndex";

/*
 * The area pages' opening composition (owner-approved Design A, 2026-12-27): ONE big card — the single next step —
 * then at most FIVE quiet rows in short groups. A group with no rows is left out. Longer lists open on their own
 * page through a See all row.
 */

/* ————— LEARN ————— */

export function LearnNextStep() {
   const state = useLearnerReads();
   const card: CardState = state.status === "loading" ? { status: "loading" } : { status: "ready", model: resolveLearn(state.index, state.reads), onRetry: state.retry };

   const rows = useMemo(() => (state.status === "ready" ? learnRows(state.index, state.reads) : null), [state]);
   return (
      <>
         <NextStepCard state={card} areaLabel="Your next step in Learn" />
         {rows}
      </>
   );
}

function learnRows(index: SearchIndex | null, reads: Parameters<typeof resolveLearn>[1]) {
   if (!index || !reads.signedIn || !reads.itemStates) {
      // Signed out or unread: the one row everybody gets — the discovery page itself.
      return (
         <QuietGroup label="Learn">
            <QuietRow title="All Tracks" detail="Every published Track, in order." action={{ label: "See all", href: "/tracks#all-tracks" }} />
         </QuietGroup>
      );
   }
   const { recentIds, completedIds } = reads.itemStates;
   // One row per started Track, most recently read first, at most three so the five-row budget holds with the rest.
   const startedTracks: { slug: string; title: string }[] = [];
   for (const id of recentIds) {
      const row = index.items.find((item) => item.content_id === id);
      const placement = row?.placements[0];
      if (!placement) continue;
      if (!startedTracks.some((track) => track.slug === placement.track_slug)) startedTracks.push({ slug: placement.track_slug, title: placement.track_title });
      if (startedTracks.length >= 3) break;
   }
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

   // The five-row budget is exact (owner layout rule 2026-12-27): the fixed rows — cards due, the Module's
   // Problem, All Tracks — hold their places and the started-Track rows fill what remains.
   const trackBudget = Math.max(0, 5 - (reads.cardsDue ? 1 : 0) - (moduleProblem ? 1 : 0) - 1);
   const inProgress = inProgressAll.slice(0, trackBudget);

   return (
      <>
         {reads.cardsDue ? (
            <QuietGroup label="Keep it">
               <QuietRow title={`${reads.cardsDue} card${reads.cardsDue === 1 ? "" : "s"} due`} detail="The cards keep what you read." action={{ label: "Review", href: "/progress" }} />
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
                  <QuietRow key={track.slug} title={track.title} detail="Started." action={{ label: "Open", href: `/tracks/${track.slug}` }} />
               ))}
            </QuietGroup>
         ) : null}
         <QuietGroup label="Learn">
            <QuietRow title="All Tracks" detail="Every published Track, in order." action={{ label: "See all", href: "/tracks#all-tracks" }} />
         </QuietGroup>
      </>
   );
}

/* ————— PRACTICE ————— */

export function PracticeNextStep() {
   const state = useLearnerReads();
   const card: CardState = state.status === "loading" ? { status: "loading" } : { status: "ready", model: resolvePractice(state.index, state.reads), onRetry: state.retry };

   const rows = useMemo(() => (state.status === "ready" ? practiceRows(state.index, state.reads) : null), [state]);
   return (
      <>
         <NextStepCard state={card} areaLabel="Your next step in Practice" />
         {rows}
      </>
   );
}

function practiceRows(index: SearchIndex | null, reads: Parameters<typeof resolvePractice>[1]) {
   // Up to 3 started Problems, most recently saved first — fewer when the fixed rows would otherwise push the
   // page past the five-row budget (owner layout rule 2026-12-27).
   const fixedRows = 1 + (preparationExperienceEnabled() ? 2 : 0);
   const startedBudget = Math.max(0, Math.min(3, 5 - fixedRows));
   const started = (reads.openAttempts ?? []).slice(0, startedBudget).map((attempt) => {
      const row = index?.items.find((item) => item.content_id === attempt.contentId);
      return { title: row?.title ?? "A Problem", attemptHref: attempt.attemptHref };
   });
   return (
      <>
         {started.length ? (
            <QuietGroup label="Started">
               {started.map((row) => (
                  <QuietRow key={row.attemptHref} title={row.title} detail="An open attempt." action={{ label: "Continue", href: row.attemptHref }} />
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
   const card: CardState =
      state.status === "loading"
         ? { status: "loading" }
         : { status: "ready", model: resolveProgress(state.reads, resolveLearn(state.index, state.reads)), onRetry: state.retry };

   const rows = useMemo(() => (state.status === "ready" ? progressRows(state.reads) : null), [state]);
   return (
      <>
         <NextStepCard state={card} areaLabel="Your next step in Progress" />
         {rows}
      </>
   );
}

function progressRows(reads: Parameters<typeof resolveProgress>[0]) {
   if (!reads.signedIn) return null;
   // Rows lead only to pages that exist (owner rule): the interview journal and the category page have no
   // surface yet, so their rows are left out until they do.
   const dueCount = reads.cardsDue ?? 0;
   return (
      <>
         {dueCount > 0 || reads.progressDue ? (
            <QuietGroup label="Due">
               <QuietRow
                  title={dueCount > 0 ? `${dueCount} card${dueCount === 1 ? "" : "s"} and mistakes due` : "Mistakes due"}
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
