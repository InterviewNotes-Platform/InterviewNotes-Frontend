"use client";

import { useRef, useState } from "react";
import { StoryFields } from "@/components/prepare/stories/StoryFields";
import { changesOf, createBodyOf, draftOf, emptyDraft, problemsOf, type StoryDraft } from "@/components/prepare/stories/storyDraft";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { suggestMappings } from "@/lib/behavioral-v2/capture";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import { FRAMEWORK_LABELS } from "@/lib/behavioral-v2/competencies";
import {
   experiencesOfStory,
   groundingGaps,
   isGrounded,
   isStale,
   linkedClaims,
   mappingKey,
   mappingsOf,
   questionsOf,
   timeline,
} from "@/lib/behavioral-v2/derive";
import { FRAMEWORKS, type Competency, type Framework, type Graph, type MappingCreate, type QuestionOption } from "@/lib/behavioral-v2/types";
import type { FieldIssue, Story } from "@/lib/prep/types";
import { cn } from "@/lib/utils";
import { AiError, aiContextOf, Missing, StoryDraftAssist, useMappingAssist } from "./AiAssist";
import { FactRow } from "./FactRow";
import type { GraphActions } from "./useBehavioralGraph";
import { FOCUS_VISIBLE_RING, PANEL, SELECT, focusSoon } from "./ui";

type Props = {
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
   competencies: readonly Competency[];
   questions: readonly QuestionOption[];
   questionsReadable: boolean;
   /** The offline mapping helper runs only over the fake adapter until the AI gate is approved. */
   selectedId: string | null;
   onSelect: (storyId: string | null) => void;
   draftExperienceId: string | null;
   filter: Competency | null;
   onClearFilter: () => void;
   onOpenExperience: (experienceId: string) => void;
};

/** Story Graph: P7 stories with the facts behind them and the competencies and questions they answer. */
export function StoryMapView(props: Props) {
   const { graph, selectedId, onSelect, filter, onClearFilter, draftExperienceId } = props;
   const [creating, setCreating] = useState(draftExperienceId !== null);
   const [drafting, setDrafting] = useState(false);
   const storiesHeading = useRef<HTMLHeadingElement>(null);
   const draftButton = useRef<HTMLButtonElement>(null);
   const newStoryButton = useRef<HTMLButtonElement>(null);
   const clearFilter = () => {
      onClearFilter();
      focusSoon(storiesHeading.current);
   };
   const stories = filter
      ? graph.stories.filter((s) => mappingsOf(graph, s.id).some((m) => m.framework === filter.framework && m.competency_id === filter.id))
      : graph.stories;
   const selected = graph.stories.find((s) => s.id === selectedId) ?? null;

   return (
      <div className="grid gap-6 lg:grid-cols-[minmax(16rem,22rem)_1fr]">
         <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
               <h3 ref={storiesHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>Stories</h3>
               <div className="flex flex-wrap gap-2">
                  <Button ref={draftButton} size="sm" variant="outline" onClick={() => setDrafting(true)}>
                     Draft with AI
                  </Button>
                  <Button ref={newStoryButton} size="sm" variant="outline" onClick={() => setCreating(true)}>
                     New story
                  </Button>
               </div>
            </div>
            {filter ? (
               <p className="flex flex-wrap items-center gap-2 text-sm">
                  Mapped to <strong>{filter.label}</strong>
                  <Button size="sm" variant="link" className="px-0" onClick={clearFilter}>
                     Show all
                  </Button>
               </p>
            ) : null}
            {stories.length ? (
               <ul className="space-y-2" aria-label="Stories">
                  {stories.map((story) => {
                     const grounded = isGrounded(graph, story.id);
                     const stale = isStale(graph, story.id);
                     return (
                        <li key={story.id}>
                           <button
                              type="button"
                              aria-current={story.id === selectedId ? "true" : undefined}
                              onClick={() => onSelect(story.id)}
                              className={cn(
                                 "w-full rounded-lg border p-3 text-left transition-micro hover:border-primary focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none",
                                 story.id === selectedId ? "border-[var(--primary-text)] bg-muted/50" : "border-border",
                              )}
                           >
                              <span className="block font-medium break-words">{story.title}</span>
                              <span className="mt-1 flex flex-wrap gap-1.5">
                                 <Badge variant={grounded ? "default" : "outline"}>{grounded ? "Grounded" : "Needs evidence"}</Badge>
                                 {stale ? <Badge variant="outline">Fact changed · review</Badge> : null}
                                 <span className="text-muted-foreground text-xs">
                                    {mappingsOf(graph, story.id).filter((m) => m.accepted).length} mapped · {questionsOf(graph, story.id).length} questions
                                 </span>
                              </span>
                           </button>
                        </li>
                     );
                  })}
               </ul>
            ) : (
               <p className="text-muted-foreground text-sm">{filter ? "No story is mapped here yet." : "No stories yet. Start one from an experience or with New story."}</p>
            )}
         </div>
         <div className="min-w-0 space-y-6">
            {drafting ? (
               <StoryDraftAssist
                  graph={graph}
                  client={props.client}
                  actions={props.actions}
                  onCancel={() => {
                     setDrafting(false);
                     focusSoon(draftButton.current);
                  }}
                  onCreated={(id) => {
                     setDrafting(false);
                     onSelect(id);
                  }}
               />
            ) : null}
            {creating ? (
               <NewStory
                  {...props}
                  onCancel={() => {
                     setCreating(false);
                     focusSoon(newStoryButton.current);
                  }}
                  onCreated={(id) => {
                     setCreating(false);
                     onSelect(id);
                  }}
               />
            ) : null}
            {selected ? (
               <div hidden={drafting}>
                  <StoryDetail key={`${selected.id}-${selected.version}`} story={selected} {...props} deleteFocus={storiesHeading} />
               </div>
            ) : creating || drafting ? null : (
               <p className={PANEL}>Choose a story to see its evidence and mappings.</p>
            )}
         </div>
      </div>
   );
}

function NewStory({ graph, client, actions, draftExperienceId, onCancel, onCreated }: Props & { onCancel: () => void; onCreated: (id: string) => void }) {
   const [draft, setDraft] = useState<StoryDraft>(emptyDraft);
   const [experienceId, setExperienceId] = useState(draftExperienceId ?? "");
   const [tried, setTried] = useState(false);
   const [issues, setIssues] = useState<FieldIssue[]>([]);
   const problems = tried ? problemsOf(draft) : {};
   return (
      <form
         aria-label="New story"
         className={`${PANEL} space-y-5`}
         onSubmit={async (event) => {
            event.preventDefault();
            setTried(true);
            if (Object.keys(problemsOf(draft)).length) return;
            const result = await actions.run(() => client.createStory(createBodyOf(draft)), "Story created.");
            if (result.status === "invalid") setIssues(result.fields);
            if (result.status !== "ok") return;
            if (experienceId) await actions.run(() => client.setStoryGraph(result.data.id, { experience_ids: [experienceId], claim_ids: [] }), "Story created from the experience.");
            onCreated(result.data.id);
         }}
      >
         <h3 className="text-h4 font-semibold">New story</h3>
         <Field label="From experience" description="Optional. You choose which facts back it next.">
            <select className={SELECT} value={experienceId} onChange={(e) => setExperienceId(e.target.value)}>
               <option value="">None yet</option>
               {timeline(graph).map((x) => (
                  <option key={x.id} value={x.id}>
                     {x.title}
                  </option>
               ))}
            </select>
         </Field>
         <StoryFields draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} problems={problems} issues={issues} disabled={actions.busy} />
         <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={actions.busy}>
               Create story
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel}>
               Cancel
            </Button>
         </div>
      </form>
   );
}

function StoryDetail({ story, graph, client, actions, competencies, questions, questionsReadable, onSelect, onOpenExperience, deleteFocus }: Props & { story: Story; deleteFocus: { current: HTMLElement | null } }) {
   const linked = linkedClaims(graph, story.id);
   const gaps = groundingGaps(graph, story.id);
   const experiences = experiencesOfStory(graph, story.id);
   const linkedIds = new Set(linked.map(({ claim }) => claim.id));
   const experienceIds = new Set(experiences.map((x) => x.id));
   // Any confirmed fact can be linked; linking one from another experience adds that experience to the story.
   const candidates = graph.claims.filter((c) => c.status === "confirmed" && !linkedIds.has(c.id));
   const [claimToLink, setClaimToLink] = useState("");
   const [confirmDelete, setConfirmDelete] = useState(false);
   const deleteButton = useRef<HTMLButtonElement>(null);
   const keepButton = useRef<HTMLButtonElement>(null);
   const storyHeading = useRef<HTMLHeadingElement>(null);
   const evidenceHeading = useRef<HTMLHeadingElement>(null);
   const heading = `story-${story.id}`;

   return (
      <article aria-labelledby={heading} className="space-y-6">
         <header className="space-y-1">
            <h3 id={heading} ref={storyHeading} tabIndex={-1} className={`rounded-sm text-h3 font-semibold break-words ${FOCUS_VISIBLE_RING}`}>
               {story.title}
            </h3>
            <p className="text-muted-foreground text-sm">
               {experiences.length ? (
                  <>
                     From{" "}
                     {experiences.map((x, i) => (
                        <span key={x.id}>
                           {i ? ", " : ""}
                           <button type="button" className="underline underline-offset-4 hover:text-foreground" onClick={() => onOpenExperience(x.id)}>
                              {x.title}
                           </button>
                           {linked.some(({ claim }) => claim.experience_id === x.id) ? null : (
                              <>
                                 {" "}
                                 <button
                                    type="button"
                                    className="text-xs underline underline-offset-4 hover:text-foreground"
                                    disabled={actions.busy}
                                    aria-label={`Detach experience: ${x.title}`}
                                    onClick={async () => {
                                       const result = await actions.run(
                                          () => client.setStoryGraph(story.id, { experience_ids: [...experienceIds].filter((e) => e !== x.id), claim_ids: [...linkedIds] }),
                                          "Experience detached from the story.",
                                       );
                                       if (result.status === "ok") focusSoon(() => storyHeading.current);
                                    }}
                                 >
                                    (detach)
                                 </button>
                              </>
                           )}
                        </span>
                     ))}
                  </>
               ) : (
                  "Not linked to an experience yet."
               )}
            </p>
         </header>

         <section aria-labelledby={`${heading}-evidence`} className={`${PANEL} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
               <h4 id={`${heading}-evidence`} ref={evidenceHeading} tabIndex={-1} className={`rounded-sm font-semibold ${FOCUS_VISIBLE_RING}`}>
                  Evidence
               </h4>
               <Badge variant={gaps.length || isStale(graph, story.id) ? "outline" : "default"}>{isStale(graph, story.id) ? "Needs review" : gaps.length ? "Needs evidence" : "Grounded"}</Badge>
            </div>
            {gaps.length ? (
               <ul className="text-muted-foreground list-disc pl-5 text-sm">
                  {gaps.map((g) => (
                     <li key={g}>{g}</li>
                  ))}
               </ul>
            ) : null}
            {linked.length ? (
               <ul className="space-y-2">
                  {linked.map(({ claim, pinned }) => (
                     <FactRow key={`${claim.id}-${claim.version}`} claim={claim} client={client} actions={actions} pinnedVersion={pinned} storyActions={
                        <div className="mt-2 flex flex-wrap gap-2 border-t border-border pt-2">
                           {claim.version > pinned ? (
                              <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => void actions.run(() => client.reviewStory(story.id), "Marked reviewed against the corrected facts.")}>
                                 Mark reviewed
                              </Button>
                           ) : null}
                           <Button size="sm" variant="ghost" disabled={actions.busy} onClick={async () => {
                              const result = await actions.run(() => client.setStoryGraph(story.id, { experience_ids: [...experienceIds], claim_ids: [...linkedIds].filter((x) => x !== claim.id) }), "Fact unlinked from the story.");
                              if (result.status === "ok") focusSoon(() => evidenceHeading.current);
                           }} aria-label={`Unlink: ${claim.text}`}>
                              Unlink
                           </Button>
                           <Button size="sm" variant="ghost" onClick={() => onOpenExperience(claim.experience_id)}>Open experience</Button>
                        </div>
                     } />
                  ))}
               </ul>
            ) : null}
            <form
               className="flex flex-wrap items-end gap-2"
               onSubmit={(event) => {
                  event.preventDefault();
                  const claim = graph.claims.find((c) => c.id === claimToLink);
                  if (claim) void actions.run(() => client.setStoryGraph(story.id, { experience_ids: [...new Set([...experienceIds, claim.experience_id])], claim_ids: [...linkedIds, claim.id] }), "Fact linked.").then(() => setClaimToLink(""));
               }}
            >
               <Field label="Link a fact" className="min-w-0 flex-1" description={candidates.length ? "Only confirmed facts can be linked." : "No other confirmed facts to link. Add or confirm facts on the timeline."}>
                  <select className={SELECT} value={claimToLink} onChange={(e) => setClaimToLink(e.target.value)} disabled={!candidates.length}>
                     <option value="">Choose a fact</option>
                     {candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                           {c.sensitivity === "confidential" ? "(confidential) " : ""}
                           {c.text}
                        </option>
                     ))}
                  </select>
               </Field>
               <Button type="submit" size="sm" disabled={actions.busy || !claimToLink}>
                  Link fact
               </Button>
            </form>
         </section>

         <Mappings story={story} graph={graph} client={client} actions={actions} competencies={competencies} />
         <Questions story={story} graph={graph} client={client} actions={actions} competencies={competencies} questions={questions} questionsReadable={questionsReadable} />

         <StoryEditor story={story} client={client} actions={actions} />

         <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
            {confirmDelete ? (
               <>
                  <p className="text-sm">Delete this story? Its facts stay on your timeline.</p>
                  <Button
                     size="sm"
                     variant="destructive"
                     disabled={actions.busy}
                     onClick={async () => {
                        const r = await actions.run(() => client.deleteStory(story.id), "Story deleted.");
                        if (r.status === "ok") {
                           onSelect(null);
                           focusSoon(() => deleteFocus.current);
                        }
                     }}
                  >
                     Delete story
                  </Button>
                  <Button
                     ref={keepButton}
                     size="sm"
                     variant="ghost"
                     onClick={() => {
                        setConfirmDelete(false);
                        focusSoon(() => deleteButton.current);
                     }}
                  >
                     Keep
                  </Button>
               </>
            ) : (
               <Button
                  ref={deleteButton}
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                     setConfirmDelete(true);
                     focusSoon(() => keepButton.current);
                  }}
               >
                  Delete story
               </Button>
            )}
         </div>
      </article>
   );
}

function StoryEditor({ story, client, actions }: { story: Story; client: BehavioralClient; actions: GraphActions }) {
   const [draft, setDraft] = useState<StoryDraft>(() => draftOf(story));
   const [tried, setTried] = useState(false);
   const [issues, setIssues] = useState<FieldIssue[]>([]);
   const changes = changesOf(draft, story);
   return (
      <details className={PANEL}>
         <summary className="cursor-pointer font-semibold">Write the story</summary>
         <form
            className="mt-4 space-y-5"
            onSubmit={async (event) => {
               event.preventDefault();
               setTried(true);
               if (Object.keys(problemsOf(draft)).length || !changes) return;
               const r = await actions.run(() => client.updateStory(story.id, { ...changes, version: story.version }), "Story saved.");
               if (r.status === "invalid") setIssues(r.fields);
            }}
         >
            <StoryFields draft={draft} onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))} problems={tried ? problemsOf(draft) : {}} issues={issues} disabled={actions.busy} />
            <Button type="submit" disabled={actions.busy || !changes}>
               Save story
            </Button>
         </form>
      </details>
   );
}

function Mappings({ story, graph, client, actions, competencies }: Pick<Props, "graph" | "client" | "actions" | "competencies"> & { story: Story }) {
   const mappings = mappingsOf(graph, story.id);
   const label = (framework: Framework, id: string) => competencies.find((c) => c.framework === framework && c.id === id)?.label ?? id;
   const [framework, setFramework] = useState<Framework>("general");
   const [competencyId, setCompetencyId] = useState("");
   const [hints, setHints] = useState<MappingCreate[] | null>(null);
   const taken = new Set(mappings.map(mappingKey));
   const options = competencies.filter((c) => c.framework === framework && !taken.has(mappingKey({ framework, competency_id: c.id })));
   const openHints = (hints ?? []).filter((h) => !taken.has(mappingKey(h)));
   const heading = `map-${story.id}`;
   const headingRef = useRef<HTMLHeadingElement>(null);
   const assist = useMappingAssist(client, actions);
   const facts = aiContextOf(linkedClaims(graph, story.id).map((l) => l.claim));

   return (
      <section aria-labelledby={heading} className={`${PANEL} space-y-3`}>
         <h4 id={heading} ref={headingRef} tabIndex={-1} className={`rounded-sm font-semibold ${FOCUS_VISIBLE_RING}`}>
            Competencies
         </h4>
         <p className="text-muted-foreground text-sm">Only accepted mappings on grounded stories count toward readiness.</p>
         {mappings.length || openHints.length ? (
            <ul className="space-y-2">
               {mappings.map((m) => (
                  <li key={mappingKey(m)} className={cn("flex flex-wrap items-center gap-2 rounded-lg border p-2.5", m.accepted ? "border-border" : "border-dashed border-[var(--primary-text)]/50")}>
                     <span className="min-w-0 flex-1 text-sm">
                        <span className="font-medium">{label(m.framework, m.competency_id)}</span>{" "}
                        <span className="text-muted-foreground">· {FRAMEWORK_LABELS[m.framework]} · {m.strength}</span>
                        {!m.accepted && assist.rationale[mappingKey(m)] ? (
                           <span className="text-muted-foreground block text-xs break-words">Why: {assist.rationale[mappingKey(m)]}</span>
                        ) : null}
                     </span>
                     {m.accepted ? (
                        <Badge>Accepted</Badge>
                     ) : (
                        <>
                           <Badge variant="outline">Suggested</Badge>
                           <Button
                              size="sm"
                              disabled={actions.busy}
                              aria-label={`Accept mapping: ${label(m.framework, m.competency_id)}`}
                              onClick={() => void actions.run(() => client.acceptMapping(story.id, m.framework, m.competency_id), "Mapping accepted.")}
                           >
                              Accept
                           </Button>
                        </>
                     )}
                     <Button
                        size="sm"
                        variant="ghost"
                        disabled={actions.busy}
                        aria-label={`${m.accepted ? "Remove" : "Dismiss"} mapping: ${label(m.framework, m.competency_id)}`}
                        onClick={async () => {
                           const result = await actions.run(() => client.deleteMapping(story.id, m.framework, m.competency_id), m.accepted ? "Mapping removed." : "Suggestion dismissed.");
                           if (result.status === "ok") focusSoon(() => headingRef.current);
                        }}
                     >
                        {m.accepted ? "Remove" : "Dismiss"}
                     </Button>
                  </li>
               ))}
               {openHints.map((h) => (
                  <li key={`hint-${mappingKey(h)}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-[var(--primary-text)]/50 p-2.5">
                     <span className="min-w-0 flex-1 text-sm">
                        <span className="font-medium">{label(h.framework, h.competency_id)}</span>{" "}
                        <span className="text-muted-foreground">· {FRAMEWORK_LABELS[h.framework]} · hint, not saved</span>
                     </span>
                     <Button
                        size="sm"
                        disabled={actions.busy}
                        aria-label={`Accept mapping: ${label(h.framework, h.competency_id)}`}
                        onClick={() => void actions.run(() => client.addMapping(story.id, h), "Mapping accepted.")}
                     >
                        Accept
                     </Button>
                     <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Dismiss mapping: ${label(h.framework, h.competency_id)}`}
                        onClick={() => {
                           setHints((all) => (all ?? []).filter((x) => mappingKey(x) !== mappingKey(h)));
                           focusSoon(() => headingRef.current);
                        }}
                     >
                        Dismiss
                     </Button>
                  </li>
               ))}
            </ul>
         ) : null}
         <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
               <Button
                  size="sm"
                  variant="outline"
                  disabled={actions.busy || assist.pending || !facts.length}
                  aria-describedby={`${heading}-ai`}
                  onClick={() => void assist.suggest(story.id, story.title, facts, framework, taken)}
               >
                  {assist.pending ? "Suggesting…" : "Suggest mappings with AI"}
               </Button>
               <span id={`${heading}-ai`} className="text-muted-foreground text-xs">
                  {facts.length ? `For ${FRAMEWORK_LABELS[framework]}, the framework chosen below. Reads only this story's confirmed facts; suggestions are saved unaccepted.` : "Link a confirmed fact first; AI reads confirmed facts only."}
               </span>
            </div>
            <AiError message={assist.error} entitlement={assist.entitlementError} />
            <Missing heading="Missing for a mapping" items={assist.missing} />
         </div>
         <form
            className="grid gap-2 md:grid-cols-[12rem_1fr_auto] md:items-end"
            onSubmit={(event) => {
               event.preventDefault();
               if (!competencyId) return;
               void actions.run(() => client.addMapping(story.id, { framework, competency_id: competencyId, strength: "primary" }), "Mapping added.").then((r) => {
                  if (r.status === "ok") setCompetencyId("");
               });
            }}
         >
            <Field label="Framework">
               <select
                  className={SELECT}
                  value={framework}
                  onChange={(e) => {
                     setFramework(e.target.value as Framework);
                     setCompetencyId("");
                  }}
               >
                  {FRAMEWORKS.map((f) => (
                     <option key={f} value={f}>
                        {FRAMEWORK_LABELS[f]}
                     </option>
                  ))}
               </select>
            </Field>
            <Field label="Competency">
               <select className={SELECT} value={competencyId} onChange={(e) => setCompetencyId(e.target.value)}>
                  <option value="">Choose a competency</option>
                  {options.map((c) => (
                     <option key={c.id} value={c.id}>
                        {c.label}
                     </option>
                  ))}
               </select>
            </Field>
            <Button type="submit" size="sm" className="md:mb-0.5" disabled={actions.busy || !competencyId}>
               Map
            </Button>
         </form>
         <Button
            size="sm"
            variant="outline"
            disabled={actions.busy}
            onClick={() => {
               const found = suggestMappings(
                  linkedClaims(graph, story.id).map(({ claim }) => claim),
                  competencies,
                  taken,
               );
               setHints(found);
               actions.announce(
                  "status",
                  found.length ? `${found.length} keyword ${found.length === 1 ? "hint" : "hints"}, not saved. Accept the ones that fit.` : "No hints from this story's confirmed, non-confidential facts.",
               );
            }}
         >
            Hint from confirmed facts
         </Button>
      </section>
   );
}

function Questions({
   story,
   graph,
   client,
   actions,
   competencies,
   questions,
   questionsReadable,
}: Pick<Props, "graph" | "client" | "actions" | "competencies" | "questions" | "questionsReadable"> & { story: Story }) {
   const linked = questionsOf(graph, story.id);
   const mapped = new Set(mappingsOf(graph, story.id).filter((m) => m.accepted).map(mappingKey));
   const linkedKeys = new Set(linked.map((q) => `${q.content_id}#${q.question_id}`));
   const options = questions.filter((q) => mapped.has(`${q.framework}:${q.competency_id}`) && !linkedKeys.has(`${q.content_id}#${q.question_id}`));
   const [choice, setChoice] = useState("");
   const heading = `q-${story.id}`;
   const headingRef = useRef<HTMLHeadingElement>(null);
   const groupLabel = (q: QuestionOption) => competencies.find((c) => c.framework === q.framework && c.id === q.competency_id)?.label ?? q.competency_id;

   return (
      <section aria-labelledby={heading} className={`${PANEL} space-y-3`}>
         <h4 id={heading} ref={headingRef} tabIndex={-1} className={`rounded-sm font-semibold ${FOCUS_VISIBLE_RING}`}>
            Questions this story answers
         </h4>
         {linked.length ? (
            <ul className="space-y-2">
               {linked.map((q) => (
                  <li key={`${q.content_id}#${q.question_id}`} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2.5">
                     <span className="min-w-0 flex-1 text-sm">{q.question_snapshot}</span>
                     <Button
                        size="sm"
                        variant="ghost"
                        disabled={actions.busy}
                        aria-label={`Unlink question: ${q.question_snapshot}`}
                        onClick={async () => {
                           const result = await actions.run(() => client.deleteQuestion(story.id, q.content_id, q.question_id), "Question unlinked.");
                           if (result.status === "ok") focusSoon(() => headingRef.current);
                        }}
                     >
                        Unlink
                     </Button>
                  </li>
               ))}
            </ul>
         ) : null}
         <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
               event.preventDefault();
               const q = options.find((o) => `${o.content_id}#${o.question_id}` === choice);
               if (q) void actions.run(() => client.addQuestion(story.id, { content_id: q.content_id, question_id: q.question_id, question_snapshot: q.snapshot }), "Question linked.").then(() => setChoice(""));
            }}
         >
            <Field
               label="Link a question"
               className="min-w-0 flex-1"
               description={
                  options.length
                     ? "Questions from the competencies you accepted."
                     : !questionsReadable
                       ? "Catalog questions could not be loaded. Reload the page to try again."
                       : "Accept a competency mapping to see its questions."
               }
            >
               <select className={SELECT} value={choice} onChange={(e) => setChoice(e.target.value)} disabled={!options.length}>
                  <option value="">Choose a question</option>
                  {options.map((q) => (
                     <option key={`${q.content_id}#${q.question_id}`} value={`${q.content_id}#${q.question_id}`}>
                        {groupLabel(q)}: {q.snapshot}
                     </option>
                  ))}
               </select>
            </Field>
            <Button type="submit" size="sm" disabled={actions.busy || !choice}>
               Link question
            </Button>
         </form>
      </section>
   );
}
