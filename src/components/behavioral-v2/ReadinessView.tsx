"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FRAMEWORK_LABELS } from "@/lib/behavioral-v2/competencies";
import { groundingGaps, isGrounded, isStale, linkedClaims, pendingClaims, prepFacts, readiness, type Coverage } from "@/lib/behavioral-v2/derive";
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

function cellStatus({ counted, mapped, accepted, stale, grounded }: { counted: boolean; mapped: boolean; accepted: boolean; stale: boolean; grounded: boolean }) {
   if (counted) return { symbol: "✓", label: "Counts", reason: "Accepted & current" };
   if (!mapped) return { symbol: "–", label: "Not mapped", reason: "No mapping" };
   return { symbol: "○", label: "Doesn’t count", reason: stale ? "Needs review" : !accepted ? "Mapping pending" : !grounded ? "Evidence needed" : "Not counted yet" };
}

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
   const [selection, setSelection] = useState<{ framework: Framework; competencyId: string; storyId: string } | null>(null);
   const detailRef = useRef<HTMLElement>(null);
   const selectedCellRef = useRef<HTMLButtonElement>(null);
   const result = readiness(graph, competencies, framework);
   const pending = pendingClaims(graph).length;
   const stale = graph.stories.filter((s) => isStale(graph, s.id));
   const ungrounded = graph.stories.filter((s) => !isGrounded(graph, s.id));
   const suggested = graph.mappings.filter((m) => !m.accepted).length;
   const covered = result.rows.filter((r) => r.coverage !== "gap");
   const columns = graph.stories.map((story) => {
      const facts = linkedClaims(graph, story.id);
      return { story, facts, stale: isStale(graph, story.id), grounded: isGrounded(graph, story.id), confidential: facts.some(({ claim }) => claim.sensitivity === "confidential") };
   });
   const selectedRow = selection?.framework === framework ? result.rows.find(({ competency }) => competency.id === selection.competencyId) : undefined;
   const selectedColumn = selectedRow ? columns.find(({ story }) => story.id === selection?.storyId) : undefined;
   const mappingFor = (storyId: string, competencyId: string) => graph.mappings.find((mapping) => mapping.story_id === storyId && mapping.framework === framework && mapping.competency_id === competencyId);
   const selectedMapping = selectedRow && selectedColumn ? mappingFor(selectedColumn.story.id, selectedRow.competency.id) : undefined;
   const selectedCounts = selectedRow?.stories.some((story) => story.id === selectedColumn?.story.id);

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
               <div className="grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(14rem,1fr)] xl:grid-cols-[minmax(0,3fr)_minmax(15rem,1fr)]">
               <div role="region" aria-label="Scrollable evidence matrix" tabIndex={0} className="min-w-0 overflow-x-auto rounded-lg border border-border bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                  <table aria-describedby="bv2-grid-guide" className="w-full border-separate border-spacing-0 text-left text-sm">
                     <caption className="sr-only">Competencies by story for {FRAMEWORK_LABELS[framework]}</caption>
                     <thead className="bg-muted">
                        <tr>
                           <th scope="col" className="sticky left-0 z-20 min-w-32 border-r border-border bg-muted px-3 py-2">Competency</th>
                           {columns.map(({ story, stale, confidential }, index) => (
                              <th key={story.id} scope="col" className={cn("min-w-36 px-3 py-2 align-top wrap-anywhere", index > 0 && "border-l border-border")}>
                                 {story.title}
                                 {stale ? <span className="block text-xs font-normal text-muted-foreground">Needs review</span> : null}
                                 {confidential ? <span className="block text-xs font-normal text-muted-foreground">Confidential evidence</span> : null}
                              </th>
                           ))}
                        </tr>
                     </thead>
                     <tbody>
                        {result.rows.map(({ competency, coverage, stories }) => (
                           <tr key={competency.id} className="align-top">
                              <th scope="row" className="sticky left-0 z-10 border-t border-r border-border bg-card px-3 py-2 font-normal">
                                 <span className="block font-semibold">{competency.label}</span>
                                 <span className={cn("block text-xs font-medium", coverage === "covered" ? "text-[var(--primary-text)]" : "text-muted-foreground")}>{COVERAGE[coverage].label}<span className="sr-only">: {COVERAGE[coverage].detail}</span></span>
                                 {coverage !== "covered" ? <Button size="sm" variant="link" className="h-auto min-h-11 px-0" onClick={() => onFindStories(competency)} aria-label={`Find stories for ${competency.label}`}>Find stories</Button> : null}
                              </th>
                              {columns.map(({ story, stale, grounded }, index) => {
                                 const counted = stories.some((item) => item.id === story.id);
                                 const mapping = mappingFor(story.id, competency.id);
                                 const status = cellStatus({ counted, mapped: Boolean(mapping), accepted: mapping?.accepted ?? false, stale, grounded });
                                 const selected = selectedRow?.competency.id === competency.id && selectedColumn?.story.id === story.id;
                                 return (
                                    <td key={story.id} className={cn("border-t border-border p-1", index > 0 && "border-l", counted && "bg-primary/5")}>
                                       <button type="button" ref={selected ? selectedCellRef : undefined} aria-pressed={selected} aria-controls="bv2-cell-detail" aria-label={`Review ${story.title} for ${competency.label}: ${status.label}, ${status.reason}`} className={cn("min-h-11 w-full rounded px-2 py-1 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring hover:bg-primary/10", selected && "bg-primary/15")} onClick={() => {
                                          setSelection({ framework, competencyId: competency.id, storyId: story.id });
                                          requestAnimationFrame(() => detailRef.current?.focus());
                                       }}>
                                          <span className={cn("block font-medium", counted && "text-[var(--primary-text)]")}><span aria-hidden="true">{status.symbol} </span>{status.label}</span>
                                          <span className="block text-xs text-muted-foreground">{status.reason}</span>
                                       </button>
                                    </td>
                                 );
                              })}
                           </tr>
                        ))}
                     </tbody>
                  </table>
               </div>
               <section id="bv2-cell-detail" ref={detailRef} tabIndex={-1} aria-labelledby="bv2-cell-title" className={`${PANEL} min-w-0 space-y-2 focus:outline-2 focus:outline-offset-2 focus:outline-ring`}>
                  <h4 id="bv2-cell-title" className="font-semibold">Cell evidence</h4>
                  {selectedColumn && selectedRow ? (
                     <>
                        <p className="text-sm font-medium wrap-anywhere">{selectedColumn.story.title} · {selectedRow.competency.label}</p>
                        {selectedCounts ? <p className="text-sm">Counts: accepted mapping and current, confirmed evidence.</p> : (
                           <ul className="space-y-1 text-sm text-muted-foreground">
                              {!selectedMapping ? <li>Map this story to the competency on the story map.</li> : !selectedMapping.accepted ? <li>Accept the suggested mapping.</li> : null}
                              {selectedColumn.stale ? <li>Review the corrected fact versions.</li> : null}
                              {groundingGaps(graph, selectedColumn.story.id).map((gap) => <li key={gap}>{gap}</li>)}
                              {selectedMapping?.accepted && selectedColumn.grounded && !selectedColumn.stale ? <li>The service hasn’t counted this story.</li> : null}
                           </ul>
                        )}
                        <p className="text-xs text-muted-foreground">{selectedColumn.facts.length} pinned {selectedColumn.facts.length === 1 ? "fact" : "facts"}.{selectedColumn.confidential ? " Includes confidential evidence." : ""}</p>
                        <div className="flex flex-wrap gap-1">
                           <Button size="sm" variant="outline" className="min-h-11" onClick={() => onOpenStory(selectedColumn.story.id)}>Open story evidence</Button>
                           <Button size="sm" variant="ghost" className="min-h-11" onClick={() => selectedCellRef.current?.focus()}>Back to cell</Button>
                        </div>
                     </>
                  ) : <p className="text-sm text-muted-foreground">Select a cell to see what counts and what to do next.</p>}
               </section>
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
