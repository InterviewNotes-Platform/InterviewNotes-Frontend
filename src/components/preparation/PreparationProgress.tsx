"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationUnavailable } from "./PreparationUnavailable";
import type { EvidenceSummary, PrepProgress } from "@/lib/preparation/types";
import { EVIDENCE_STATE_TEXT } from "./copy";

/**
 * The preparation progress screen (specs#494 §9): deterministic evidence summaries, never a score of the
 * person. The two-observation minimum is the whole honesty story — below it the row says not enough evidence,
 * which means unknown, never mastery and never failure. Skill labels and topic keys are separate evidence
 * families and are never merged; self-reported rows say so; external execution is never run by the server.
 */

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; progress: PrepProgress };

const CATEGORY_TEXT: Record<string, string> = {
   system_design: "System design",
   ml_system_design: "ML system design",
   low_level_design: "Low-level design",
   coding: "Coding",
   behavioral: "Behavioral",
};

const MISSING_INPUT_TEXT: Record<string, string> = {
   profile_target_role: "your target role",
   profile_interview_date: "your interview date",
   profile_available_minutes: "your daily minutes budget",
   technical_seniority_preference: "your seniority preference",
   behavioral_target_level_preference: "your target level",
};

function EvidenceLine({ evidence }: { evidence: EvidenceSummary }) {
   return (
      <span className="text-supporting text-muted-foreground">
         {EVIDENCE_STATE_TEXT[evidence.state]}
         {evidence.observation_count > 0 ? ` · ${evidence.observation_count} observations` : ""}
         {evidence.inputs.some((input) => input.self_reported) ? " · includes self-reported" : ""}
      </span>
   );
}

export function PreparationProgress({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const [state, setState] = useState<State>({ kind: "loading" });
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      if (!repository) return;
      let current = true;
      repository.readProgress().then(
         (progress) => current && setState({ kind: "ready", progress }),
         () => current && setState({ kind: "failed" })
      );
      return () => {
         current = false;
      };
   }, [repository, attempt]);

   if (!repository) return <PreparationUnavailable />;

   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/prep" prefetch={false} className="underline-offset-4 hover:underline">
                        Preparation
                     </Link>
                  </p>
                  <h1 className="m-0 mt-2.5 text-title text-balance">Progress, as evidence.</h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     What your last 90 days of work shows, counted plainly. Missing evidence means unknown — never that you are doing well or badly.
                  </p>
               </header>
               {state.kind === "loading" ? (
                  <p role="status" className="text-body text-muted-foreground">
                     Reading your progress…
                  </p>
               ) : null}
               {state.kind === "failed" ? (
                  <div role="status" className="text-body text-muted-foreground">
                     <p>Your progress could not be read just now.</p>
                     <button type="button" onClick={() => {
                           setState({ kind: "loading" });
                           setAttempt((n) => n + 1);
                        }} className="mt-2 underline underline-offset-4 hover:text-foreground">
                        Try again
                     </button>
                  </div>
               ) : null}
               {state.kind === "ready" ? (
                  <>
                     {state.progress.missing_inputs.length > 0 ? (
                        <section aria-labelledby="missing-inputs" className="rounded-lg border border-border bg-card p-5">
                           <h2 id="missing-inputs" className="m-0 text-lg font-semibold text-foreground">
                              What would sharpen this picture
                           </h2>
                           <p className="mt-2 mb-0 text-sm text-muted-foreground">
                              Progress reads do not yet know {state.progress.missing_inputs.map((input) => MISSING_INPUT_TEXT[input] ?? input).join(", ")}.
                           </p>
                        </section>
                     ) : null}
                     <section aria-labelledby="categories" className="mt-10">
                        <h2 id="categories" className="m-0 text-lg font-semibold text-foreground">
                           By category
                        </h2>
                        <ul className="mt-4 list-none p-0">
                           {state.progress.categories.map((row) => (
                              <li key={row.category} className="border-t border-border py-4 first:border-t-0 first:pt-0">
                                 <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                    <p className="m-0 text-body font-medium text-foreground">{CATEGORY_TEXT[row.category] ?? row.category}</p>
                                    <EvidenceLine evidence={row.evidence} />
                                 </div>
                                 <p className="mt-1.5 mb-0 text-supporting text-muted-foreground">
                                    {[
                                       row.activity.catalog_item_completions > 0 ? `${row.activity.catalog_item_completions} items completed` : null,
                                       row.activity.submitted_practice_attempts > 0 ? `${row.activity.submitted_practice_attempts} practice attempts` : null,
                                       row.activity.completed_behavioral_sessions > 0 ? `${row.activity.completed_behavioral_sessions} behavioral sessions` : null,
                                       row.activity.external_submissions > 0 ? `${row.activity.external_submissions} external submissions` : null,
                                       row.mock_sessions.completed > 0 ? `${row.mock_sessions.completed} mock interviews completed` : null,
                                    ]
                                       .filter(Boolean)
                                       .join(" · ") || "No activity in this window yet"}
                                 </p>
                              </li>
                           ))}
                        </ul>
                     </section>
                     {state.progress.skill_labels.length > 0 ? (
                        <section aria-labelledby="skill-labels" className="mt-10">
                           <h2 id="skill-labels" className="m-0 text-lg font-semibold text-foreground">
                              By evaluation skill
                           </h2>
                           <ul className="mt-4 list-none space-y-3 p-0">
                              {state.progress.skill_labels.map((row) => (
                                 <li key={row.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                    <span className="text-body text-foreground">{row.label.replace(/_/g, " ")}</span>
                                    <EvidenceLine evidence={row} />
                                 </li>
                              ))}
                           </ul>
                        </section>
                     ) : null}
                     {state.progress.topic_keys.length > 0 ? (
                        <section aria-labelledby="topic-keys" className="mt-10">
                           <h2 id="topic-keys" className="m-0 text-lg font-semibold text-foreground">
                              By your own topic notes
                           </h2>
                           <p className="mt-1 mb-0 text-supporting text-muted-foreground">Topics you entered yourself — separate from evaluation skills, never merged.</p>
                           <ul className="mt-4 list-none space-y-3 p-0">
                              {state.progress.topic_keys.map((row) => (
                                 <li key={row.topic_key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                    <span className="text-body text-foreground">{row.topic_key}</span>
                                    <EvidenceLine evidence={row} />
                                 </li>
                              ))}
                           </ul>
                        </section>
                     ) : null}
                  </>
               ) : null}
            </div>
         </PageContainer>
      </div>
   );
}
