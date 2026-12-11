"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FRAMEWORK_LABELS } from "@/lib/behavioral-v2/competencies";
import { groundingGaps, isGrounded, isStale, pendingClaims, prepFacts, readiness, type Coverage } from "@/lib/behavioral-v2/derive";
import { FRAMEWORKS, type Competency, type Framework, type Graph } from "@/lib/behavioral-v2/types";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import { cn } from "@/lib/utils";
import { RoleFitPanel } from "./RoleFitPanel";
import { PANEL } from "./ui";

const COVERAGE: Record<Coverage, { label: string; detail: string }> = {
   covered: { label: "Covered", detail: "Two or more counting stories" },
   thin: { label: "Thin", detail: "One counting story" },
   gap: { label: "Gap", detail: "No counting story" },
};

type Props = {
   graph: Graph;
   client: BehavioralClient;
   competencies: readonly Competency[];
   framework: Framework;
   jdFitEnabled?: boolean;
   onFramework: (framework: Framework) => void;
   onFindStories: (competency: Competency) => void;
   onReviewFacts: () => void;
   onOpenStory: (storyId: string) => void;
};

/** Interview Mission: what to do next for the chosen framework, read from the same graph. Never a score of the person. */
export function ReadinessView({ graph, client, competencies, framework, jdFitEnabled = false, onFramework, onFindStories, onReviewFacts, onOpenStory }: Props) {
   const [includeConfidential, setIncludeConfidential] = useState(false);
   const result = readiness(graph, competencies, framework);
   const pending = pendingClaims(graph).length;
   const stale = graph.stories.filter((s) => isStale(graph, s.id));
   const ungrounded = graph.stories.filter((s) => !isGrounded(graph, s.id));
   const suggested = graph.mappings.filter((m) => !m.accepted).length;
   const covered = result.rows.filter((r) => r.coverage !== "gap");

   return (
      <div className="space-y-6">
         <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Preparing for</legend>
            <div className="flex flex-wrap gap-2">
               {FRAMEWORKS.map((f) => (
                  <label
                     key={f}
                     className="flex min-h-11 cursor-pointer items-center rounded-lg border border-border px-4 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50"
                  >
                     <input type="radio" name="bv2-framework" className="sr-only" value={f} checked={framework === f} onChange={() => onFramework(f)} />
                     {FRAMEWORK_LABELS[f]}
                  </label>
               ))}
            </div>
         </fieldset>

         <section aria-labelledby="bv2-coverage" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
               <h3 id="bv2-coverage" className="text-h4 font-semibold">Coverage: {FRAMEWORK_LABELS[framework]}</h3>
               <p className="font-mono text-xs text-muted-foreground">{result.covered} covered · {result.thin} thin · {result.gap} gaps</p>
            </div>
            <p id="bv2-grid-guide" className="text-muted-foreground text-sm">
               A story counts when its mapping is accepted, its confirmed evidence includes a result or metric, and its fact versions are up to date. Scroll across to compare stories. This measures evidence coverage, not your ability.
            </p>
            {result.rows.length ? (
               <div role="region" aria-label="Scrollable evidence matrix" tabIndex={0} className="overflow-x-auto rounded-lg border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <table aria-describedby="bv2-grid-guide" className="w-full border-collapse text-left text-sm">
                     <caption className="sr-only">Competencies by story for {FRAMEWORK_LABELS[framework]}</caption>
                     <thead className="bg-muted">
                        <tr>
                           <th scope="col" className="sticky left-0 min-w-36 bg-muted px-3 py-3">Competency</th>
                           {graph.stories.map((story) => <th key={story.id} scope="col" className="min-w-44 border-l border-border px-3 py-3 align-top wrap-anywhere">{story.title}</th>)}
                        </tr>
                     </thead>
                     <tbody>
                        {result.rows.map(({ competency, coverage, stories }) => (
                           <tr key={competency.id} className="border-t border-border align-top">
                              <th scope="row" className="sticky left-0 bg-card px-3 py-3 font-normal">
                                 <p className="font-semibold">{competency.label}</p>
                                 <p className={cn("mt-1 text-xs font-medium", coverage === "covered" ? "text-[var(--primary-text)]" : "text-muted-foreground")}>{COVERAGE[coverage].label} · {COVERAGE[coverage].detail}</p>
                                 {coverage !== "covered" ? <Button size="sm" variant="link" className="h-auto min-h-9 px-0" onClick={() => onFindStories(competency)} aria-label={`Find stories for ${competency.label}`}>Find stories</Button> : null}
                              </th>
                              {graph.stories.map((story) => {
                                 const counted = stories.some((item) => item.id === story.id);
                                 const mapping = graph.mappings.find((item) => item.story_id === story.id && item.framework === framework && item.competency_id === competency.id);
                                 const gaps = mapping && !counted ? groundingGaps(graph, story.id) : [];
                                 const staleFact = mapping && !counted && isStale(graph, story.id);
                                 return (
                                    <td key={story.id} className={cn("border-l border-border px-3 py-3", counted && "bg-primary/5")}>
                                       {counted ? (
                                          <><p className="font-medium text-[var(--primary-text)]">Counts</p><p className="text-xs text-muted-foreground">Grounded · mapping accepted</p></>
                                       ) : mapping ? (
                                          <>
                                             <p className="font-medium">Doesn’t count</p>
                                             <ul className="space-y-1 text-xs text-muted-foreground">
                                                {!mapping.accepted ? <li>Accept the suggested mapping.</li> : null}
                                                {staleFact ? <li>Review the corrected fact versions.</li> : null}
                                                {gaps.map((gap) => <li key={gap}>{gap}</li>)}
                                                {mapping.accepted && !staleFact && !gaps.length ? <li>The service hasn’t counted this story.</li> : null}
                                             </ul>
                                          </>
                                       ) : <p className="text-xs text-muted-foreground">Not mapped</p>}
                                       {counted || mapping ? <Button size="sm" variant="link" className="h-auto min-h-9 px-0" onClick={() => onOpenStory(story.id)} aria-label={`Review ${story.title} for ${competency.label}`}>Open evidence</Button> : null}
                                    </td>
                                 );
                              })}
                           </tr>
                        ))}
                     </tbody>
                  </table>
               </div>
            ) : <p className={PANEL}>No competencies are available for this framework.</p>}
            {!graph.stories.length ? <p className="text-sm text-muted-foreground">No stories yet. Choose “Find stories” on a competency to start mapping one.</p> : null}
         </section>

         <section aria-labelledby="bv2-next" className={`${PANEL} space-y-3`}>
            <h3 id="bv2-next" className="text-h4 font-semibold">
               Next steps
            </h3>
            <ul className="space-y-2 text-sm">
               {pending ? (
                  <li className="flex flex-wrap items-center justify-between gap-2">
                     <span>
                        {pending} {pending === 1 ? "fact waits" : "facts wait"} for your confirmation. Unconfirmed facts never count.
                     </span>
                     <Button size="sm" variant="outline" onClick={onReviewFacts}>
                        Review facts
                     </Button>
                  </li>
               ) : null}
               {stale.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                     <span>“{s.title}” uses a fact you corrected.</span>
                     <Button size="sm" variant="outline" onClick={() => onOpenStory(s.id)}>
                        Review story
                     </Button>
                  </li>
               ))}
               {ungrounded.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2">
                     <span>“{s.title}” needs confirmed evidence with a result.</span>
                     <Button size="sm" variant="outline" onClick={() => onOpenStory(s.id)}>
                        Add evidence
                     </Button>
                  </li>
               ))}
               {suggested ? <li>{suggested} suggested {suggested === 1 ? "mapping waits" : "mappings wait"} for you on the story map.</li> : null}
               {!pending && !stale.length && !ungrounded.length && !suggested ? <li>Nothing waiting. Close a gap below.</li> : null}
            </ul>
         </section>

         {jdFitEnabled ? <RoleFitPanel graph={graph} client={client} competencies={competencies} onFindStories={onFindStories} onOpenStory={onOpenStory} /> : null}

         <section aria-labelledby="bv2-sheet" className={`${PANEL} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
               <h3 id="bv2-sheet" className="text-h4 font-semibold">
                  Prep sheet
               </h3>
               <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input type="checkbox" className="size-4" checked={includeConfidential} onChange={(e) => setIncludeConfidential(e.target.checked)} />
                  Include confidential facts
               </label>
            </div>
            {covered.length ? (
               <ul className="space-y-4">
                  {covered.map(({ competency, stories }) => (
                     <li key={competency.id}>
                        <h4 className="text-sm font-semibold">{competency.label}</h4>
                        <ul className="mt-1 space-y-2">
                           {stories.map((s) => {
                              const { shown, hidden } = prepFacts(graph, s.id, includeConfidential);
                              return (
                                 <li key={s.id} className="text-sm">
                                    <span className="font-medium">{s.title}</span>
                                    <ul className="text-muted-foreground list-disc pl-5">
                                       {shown.map((c) => (
                                          <li key={c.id}>
                                             {c.text}
                                             {c.sensitivity === "confidential" ? " (confidential)" : ""}
                                          </li>
                                       ))}
                                    </ul>
                                    {hidden ? (
                                       <p className="text-muted-foreground text-xs">
                                          {hidden} confidential {hidden === 1 ? "fact" : "facts"} hidden
                                       </p>
                                    ) : null}
                                 </li>
                              );
                           })}
                        </ul>
                     </li>
                  ))}
               </ul>
            ) : (
               <p className="text-muted-foreground text-sm">Your prep sheet fills in as competencies get grounded stories.</p>
            )}
         </section>
      </div>
   );
}
