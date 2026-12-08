"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FRAMEWORK_LABELS } from "@/lib/behavioral-v2/competencies";
import { isGrounded, isStale, pendingClaims, prepFacts, readiness, type Coverage } from "@/lib/behavioral-v2/derive";
import { FRAMEWORKS, type Competency, type Framework, type Graph } from "@/lib/behavioral-v2/types";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import { cn } from "@/lib/utils";
import { RoleFitPanel } from "./RoleFitPanel";
import { PANEL } from "./ui";

const COVERAGE: Record<Coverage, { label: string; detail: string }> = {
   covered: { label: "Covered", detail: "two or more grounded stories" },
   thin: { label: "Thin", detail: "one grounded story" },
   gap: { label: "Gap", detail: "no grounded story yet" },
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

         <section aria-labelledby="bv2-coverage" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
               <h3 id="bv2-coverage" className="text-h4 font-semibold">
                  Coverage: {FRAMEWORK_LABELS[framework]}
               </h3>
               <p className="text-muted-foreground text-sm">
                  {result.covered} covered · {result.thin} thin · {result.gap} gaps
               </p>
            </div>
            <p className="text-muted-foreground text-sm">Counts confirmed, grounded stories with accepted mappings. It measures your preparation, not you.</p>
            <ul className="divide-y divide-border rounded-xl border border-border">
               {result.rows.map(({ competency, coverage, stories }) => (
                  <li key={competency.id} className="flex flex-wrap items-center gap-3 p-3">
                     <span
                        aria-hidden="true"
                        className={cn(
                           "size-2.5 shrink-0 rounded-full border",
                           coverage === "covered" && "border-primary bg-primary",
                           coverage === "thin" && "border-primary bg-primary/40",
                           coverage === "gap" && "border-muted-foreground border-dashed",
                        )}
                     />
                     <span className="min-w-0 flex-1">
                        <span className="block font-medium">{competency.label}</span>
                        <span className="text-muted-foreground text-xs">{stories.map((s) => s.title).join(" · ") || COVERAGE[coverage].detail}</span>
                     </span>
                     <Badge variant={coverage === "covered" ? "default" : "outline"} title={COVERAGE[coverage].detail}>
                        {COVERAGE[coverage].label}
                     </Badge>
                     {coverage !== "covered" ? (
                        <Button size="sm" variant="ghost" onClick={() => onFindStories(competency)} aria-label={`Find stories for ${competency.label}`}>
                           Find stories
                        </Button>
                     ) : null}
                  </li>
               ))}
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
