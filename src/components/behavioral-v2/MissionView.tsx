"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import { FRAMEWORK_LABELS } from "@/lib/behavioral-v2/competencies";
import {
   FRAMEWORKS,
   MISSION_STATUSES,
   type Competency,
   type Framework,
   type Graph,
   type Mission,
   type MissionDetail,
   type MissionStatus,
} from "@/lib/behavioral-v2/types";
import { failureText, PANEL, SELECT, dateLabel, focusSoon } from "./ui";
import type { GraphActions } from "./useBehavioralGraph";

type Props = {
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
   competencies: readonly Competency[];
   onOpenStory: (storyId: string) => void;
   onOpenStories: () => void;
};

const STATUS_LABEL: Record<MissionStatus, string> = { active: "Active", done: "Done", archived: "Archived" };
const ACTION_LABEL = { capture_story: "Capture a story", strengthen: "Strengthen this story", review_stale: "Review stale facts" } as const;

/** Company plans: a small list of targets, each with deterministic coverage, next steps and a printable prep sheet. */
export function MissionView({ graph, client, actions, competencies, onOpenStory, onOpenStories }: Props) {
   const [selectedId, setSelectedId] = useState<string | null>(null);
   const addMissionButton = useRef<HTMLButtonElement>(null);
   const selected = graph.missions.find((mission) => mission.id === selectedId) ?? null;
   const ordered = useMemo(
      () =>
         [...graph.missions].sort((a, b) => {
            const status = (a.status === "active" ? 0 : 1) - (b.status === "active" ? 0 : 1);
            return status || (a.interview_on ?? "9999-12-31").localeCompare(b.interview_on ?? "9999-12-31") || a.company.localeCompare(b.company) || a.role.localeCompare(b.role);
         }),
      [graph.missions],
   );

   return (
      <div className="space-y-6">
         {selected ? (
            <MissionDetailPanel
               mission={selected}
               graph={graph}
               client={client}
               actions={actions}
               competencies={competencies}
               onBack={() => setSelectedId(null)}
               deleteFocus={addMissionButton}
               onOpenStory={onOpenStory}
               onOpenStories={onOpenStories}
            />
         ) : (
            <>
               <MissionForm client={client} actions={actions} competencies={competencies} launcherRef={addMissionButton} onCreated={setSelectedId} />
               {ordered.length === 0 ? (
                  <div className={`${PANEL} space-y-2`}>
                     <h3 className="text-h4 font-semibold">No company plans yet</h3>
                     <p className="text-muted-foreground text-sm">
                        Add a company and role, choose the competencies you expect, and this page will turn the stories you already have into a coverage
                        checklist and prep sheet. It never scores you.
                     </p>
                  </div>
               ) : (
                  <ol className="space-y-3" aria-label="Company plans">
                     {ordered.map((mission) => (
                        <MissionRow key={`${mission.id}-${mission.version}`} mission={mission} competencies={competencies} onOpen={() => setSelectedId(mission.id)} />
                     ))}
                  </ol>
               )}
            </>
         )}
      </div>
   );
}

function readinessSummary(mission: Mission) {
   const count = (status: "covered" | "thin" | "gap") => mission.readiness.filter((row) => row.status === status).length;
   return `${count("covered")} covered · ${count("thin")} thin · ${count("gap")} gaps`;
}

function MissionRow({ mission, competencies, onOpen }: { mission: Mission; competencies: readonly Competency[]; onOpen: () => void }) {
   const labels = mission.competency_ids.map((id) => competencyLabel(competencies, mission.framework, id)).slice(0, 3);
   return (
      <li>
         <button
            type="button"
            onClick={onOpen}
            className="hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-xl border border-border bg-card p-4 text-left transition-colors focus-visible:ring-[3px] focus-visible:outline-none md:p-5"
         >
            <span className="flex flex-wrap items-start justify-between gap-3">
               <span className="min-w-0 space-y-1">
                  <span className="flex flex-wrap items-center gap-2">
                     <span className="text-h4 font-semibold break-words">{mission.company}</span>
                     <Badge variant={mission.status === "active" ? "secondary" : "outline"}>{STATUS_LABEL[mission.status]}</Badge>
                  </span>
                  <span className="text-muted-foreground block text-sm break-words">{mission.role}</span>
               </span>
               <span className="text-muted-foreground block text-right text-sm">
                  <span className="block">{dateLabel(mission.interview_on)}</span>
                  <span className="block">{FRAMEWORK_LABELS[mission.framework]}</span>
               </span>
            </span>
            <span className="mt-4 grid gap-2 text-sm md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-center">
               <span className="block font-medium">{readinessSummary(mission)}</span>
               <span className="text-muted-foreground block truncate" title={labels.join(", ")}>
                  {labels.join(", ")}
                  {mission.competency_ids.length > 3 ? ` +${mission.competency_ids.length - 3} more` : ""}
               </span>
               <span className="text-sm font-medium text-primary md:justify-self-end">Open plan →</span>
            </span>
         </button>
      </li>
   );
}

function competencyLabel(competencies: readonly Competency[], framework: Framework, id: string) {
   return competencies.find((c) => c.framework === framework && c.id === id)?.label ?? id;
}

function MissionForm({
   client,
   actions,
   competencies,
   existing,
   launcherRef,
   onCreated,
   onDone,
}: {
   client: BehavioralClient;
   actions: GraphActions;
   competencies: readonly Competency[];
   existing?: Mission;
   launcherRef?: { current: HTMLButtonElement | null };
   onCreated?: (id: string) => void;
   onDone?: () => void;
}) {
   const [open, setOpen] = useState(Boolean(existing));
   const ownLauncher = useRef<HTMLButtonElement>(null);
   const launcher = launcherRef ?? ownLauncher;
   const companyInput = useRef<HTMLInputElement>(null);
   const [company, setCompany] = useState(existing?.company ?? "");
   const [role, setRole] = useState(existing?.role ?? "");
   const [interviewOn, setInterviewOn] = useState(existing?.interview_on ?? "");
   const [framework, setFramework] = useState<Framework>(existing?.framework ?? "general");
   const [selected, setSelected] = useState<string[]>(existing?.competency_ids ?? []);
   const [status, setStatus] = useState<MissionStatus>(existing?.status ?? "active");
   const [version, setVersion] = useState(existing?.version ?? 1);
   const [conflicted, setConflicted] = useState(false);
   const [tried, setTried] = useState(false);
   const frameworkCompetencies = competencies.filter((c) => c.framework === framework);
   const selectedValid = selected.filter((id) => frameworkCompetencies.some((c) => c.id === id));
   const problems = {
      company: company.trim() ? undefined : "Enter the company.",
      role: role.trim() ? undefined : "Enter the role.",
      competencies: selectedValid.length ? undefined : "Choose at least one competency.",
   };

   useEffect(() => {
      if (open) focusSoon(() => companyInput.current);
   }, [open]);

   if (!open) {
      return (
         <Button ref={launcher} variant="outline" onClick={() => setOpen(true)}>
            Add a company plan
         </Button>
      );
   }

   const chooseFramework = (next: Framework) => {
      setFramework(next);
      const valid = new Set(competencies.filter((c) => c.framework === next).map((c) => c.id));
      setSelected((ids) => ids.filter((id) => valid.has(id)));
   };

   const submit = async () => {
      setTried(true);
      if (problems.company || problems.role || problems.competencies) return;
      const base = {
         company: company.trim(),
         role: role.trim(),
         interview_on: interviewOn || null,
         framework,
         competency_ids: selectedValid,
      };
      const result = existing
         ? await actions.run(() => client.updateMission(existing.id, { ...base, status, expected_version: version }), "Company plan updated.")
         : await actions.run(() => client.createMission(base), "Company plan added.");
      if (result.status === "conflict" && existing) {
         setConflicted(true);
      }
      if (result.status === "ok") {
         setTried(false);
         if (existing) onDone?.();
         else {
            setOpen(false);
            setCompany("");
            setRole("");
            setInterviewOn("");
            setSelected([]);
            if ("data" in result) onCreated?.(result.data.id);
         }
      }
   };

   return (
      <form
         className={existing ? "space-y-4" : `${PANEL} space-y-4`}
         aria-label={existing ? `Edit ${existing.company}` : "Add a company plan"}
         onSubmit={(event) => {
            event.preventDefault();
            void submit();
         }}
      >
         {existing ? null : (
            <div className="space-y-1">
               <h3 className="text-h4 font-semibold">Add a company plan</h3>
               <p className="text-muted-foreground text-sm">Use your own target company and role. Nothing is scraped or inferred.</p>
            </div>
         )}
         {conflicted && existing ? (
            <div role="alert" className="space-y-3 rounded-lg border border-destructive/40 p-3 text-sm">
               <p>Another change to this company plan was saved while you were editing. Your edits were not saved.</p>
               <p className="text-muted-foreground">Choose whether to discard them for the latest saved values, or keep them and deliberately replace the latest version.</p>
               <div className="flex flex-wrap gap-2">
                  <Button
                     type="button"
                     size="sm"
                     variant="outline"
                     onClick={() => {
                        setCompany(existing.company);
                        setRole(existing.role);
                        setInterviewOn(existing.interview_on ?? "");
                        setFramework(existing.framework);
                        setSelected(existing.competency_ids);
                        setStatus(existing.status);
                        setVersion(existing.version);
                        setConflicted(false);
                     }}
                  >
                     Discard my edits
                  </Button>
                  <Button
                     type="button"
                     size="sm"
                     variant="outline"
                     onClick={() => {
                        setVersion(existing.version);
                        setConflicted(false);
                     }}
                  >
                     Keep my edits and use the latest version
                  </Button>
               </div>
            </div>
         ) : null}
         <div className="grid gap-4 md:grid-cols-2">
            <Field label="Company" required error={tried ? problems.company : undefined}>
               <Input ref={companyInput} value={company} maxLength={200} onChange={(e) => setCompany(e.target.value)} placeholder="e.g. Acme" />
            </Field>
            <Field label="Role" required error={tried ? problems.role : undefined}>
               <Input value={role} maxLength={200} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Senior backend engineer" />
            </Field>
            <Field label="Interview date" description="Optional. Used only to plan; no countdown score.">
               <Input type="date" value={interviewOn} onChange={(e) => setInterviewOn(e.target.value)} />
            </Field>
            <Field label="Framework">
               <select className={SELECT} value={framework} onChange={(e) => chooseFramework(e.target.value as Framework)}>
                  {FRAMEWORKS.map((f) => (
                     <option key={f} value={f}>
                        {FRAMEWORK_LABELS[f]}
                     </option>
                  ))}
               </select>
            </Field>
            {existing ? (
               <Field label="Status">
                  <select className={SELECT} value={status} onChange={(e) => setStatus(e.target.value as MissionStatus)}>
                     {MISSION_STATUSES.map((s) => (
                        <option key={s} value={s}>
                           {STATUS_LABEL[s]}
                        </option>
                     ))}
                  </select>
               </Field>
            ) : null}
         </div>
         <fieldset className="space-y-2" aria-describedby={tried && problems.competencies ? "mission-competencies-error" : undefined}>
            <legend className="text-sm font-medium">
               Competencies <span className="sr-only">required</span>
               <span aria-hidden="true" className="text-destructive ml-0.5">
                  *
               </span>
            </legend>
            <p className="text-muted-foreground text-sm">Choose the competencies this loop is likely to test. Readiness counts grounded, current stories only.</p>
            <div className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
               {frameworkCompetencies.map((competency) => (
                  <label key={competency.id} className="flex min-h-9 items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-accent/60">
                     <input
                        type="checkbox"
                        className="size-4 accent-current"
                        checked={selectedValid.includes(competency.id)}
                        onChange={(e) => setSelected((ids) => (e.target.checked ? [...ids, competency.id] : ids.filter((id) => id !== competency.id)))}
                     />
                     <span>{competency.label}</span>
                  </label>
               ))}
            </div>
            {tried && problems.competencies ? (
               <p id="mission-competencies-error" className="text-destructive text-sm">
                  {problems.competencies}
               </p>
            ) : null}
         </fieldset>
         <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={actions.busy}>
               {existing ? "Save company plan" : "Add company plan"}
            </Button>
            <Button
               type="button"
               variant="ghost"
               onClick={() => {
                  setOpen(false);
                  if (!existing) focusSoon(() => launcher.current);
                  onDone?.();
               }}
            >
               Cancel
            </Button>
         </div>
      </form>
   );
}

function MissionDetailPanel({
   mission,
   graph,
   client,
   actions,
   competencies,
   onBack,
   deleteFocus,
   onOpenStory,
   onOpenStories,
}: Props & { mission: Mission; onBack: () => void; deleteFocus: { current: HTMLElement | null } }) {
   const [includeConfidential, setIncludeConfidential] = useState(false);
   const [read, setRead] = useState<{ key: string; detail?: MissionDetail; error?: string } | null>(null);
   const [editing, setEditing] = useState(false);
   const [confirmDelete, setConfirmDelete] = useState(false);
   const editButton = useRef<HTMLButtonElement>(null);
   const deleteButton = useRef<HTMLButtonElement>(null);
   const keepButton = useRef<HTMLButtonElement>(null);

   const graphKey = useMemo(
      () => JSON.stringify([graph.claims, graph.stories, graph.story_claims, graph.mappings, graph.missions]),
      [graph.claims, graph.stories, graph.story_claims, graph.mappings, graph.missions],
   );
   const readKey = `${mission.id}:${includeConfidential}:${graphKey}`;
   useEffect(() => {
      let live = true;
      void client.getMissionDetail(mission.id, includeConfidential).then((result) => {
         if (!live) return;
         setRead(
            result.status === "ok"
               ? { key: readKey, detail: result.data }
               : { key: readKey, error: failureText(result) },
         );
      });
      return () => {
         live = false;
      };
   }, [client, mission.id, includeConfidential, readKey]);
   const current = read?.key === readKey ? read : null;
   const loading = !current;
   const detail = current?.detail ?? null;
   const error = current?.error ?? null;

   const remove = async () => {
      const result = await actions.run(() => client.deleteMission(mission.id), "Company plan deleted. Stories and facts stay in your workspace.");
      if (result.status === "ok") {
         onBack();
         focusSoon(() => deleteFocus.current);
      }
   };

   return (
      <div className="space-y-5">
         <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onBack}>
               ← All company plans
            </Button>
            <div className="ml-auto flex flex-wrap gap-2">
               <Button ref={editButton} type="button" variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
                  {editing ? "Close editor" : "Edit"}
               </Button>
               {confirmDelete ? (
                  <>
                     <span className="text-muted-foreground flex items-center text-sm">Delete only this plan; stories and facts stay.</span>
                     <Button type="button" variant="destructive" size="sm" disabled={actions.busy} onClick={() => void remove()}>
                        Confirm delete
                     </Button>
                     <Button
                        ref={keepButton}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                           setConfirmDelete(false);
                           focusSoon(() => deleteButton.current);
                        }}
                     >
                        Keep plan
                     </Button>
                  </>
               ) : (
                  <Button
                     ref={deleteButton}
                     type="button"
                     variant="outline"
                     size="sm"
                     onClick={() => {
                        setConfirmDelete(true);
                        focusSoon(() => keepButton.current);
                     }}
                  >
                     Delete
                  </Button>
               )}
            </div>
         </div>
         <header className={`${PANEL} space-y-3`}>
            <div className="flex flex-wrap items-center gap-2">
               <h2 className="text-h3 font-semibold break-words">{mission.company}</h2>
               <Badge variant={mission.status === "active" ? "secondary" : "outline"}>{STATUS_LABEL[mission.status]}</Badge>
            </div>
            <p className="text-lg break-words">{mission.role}</p>
            <dl className="text-muted-foreground grid gap-2 text-sm sm:grid-cols-3">
               <div>
                  <dt className="font-medium text-foreground">Interview</dt>
                  <dd>{dateLabel(mission.interview_on)}</dd>
               </div>
               <div>
                  <dt className="font-medium text-foreground">Framework</dt>
                  <dd>{FRAMEWORK_LABELS[mission.framework]}</dd>
               </div>
               <div>
                  <dt className="font-medium text-foreground">Coverage</dt>
                  <dd>{readinessSummary(mission)}</dd>
               </div>
            </dl>
         </header>
         {editing ? (
            <div className={PANEL}>
               <MissionForm
                  client={client}
                  actions={actions}
                  competencies={competencies}
                  existing={mission}
                  onDone={() => {
                     setEditing(false);
                     focusSoon(() => editButton.current);
                  }}
               />
            </div>
         ) : null}
         {loading ? <p className={PANEL}>Loading the readiness plan…</p> : null}
         {error ? (
            <p className={PANEL} role="alert">
               {error}
            </p>
         ) : null}
         {!loading && !error && detail ? (
            <>
               <section className={`${PANEL} space-y-4`} aria-labelledby="mission-readiness-heading">
                  <div className="space-y-1">
                     <h3 id="mission-readiness-heading" className="text-h4 font-semibold">
                        Readiness by competency
                     </h3>
                     <p className="text-muted-foreground text-sm">Coverage counts grounded, current stories with accepted mappings. It is a checklist, not a score of you.</p>
                  </div>
                  <ol className="divide-y divide-border rounded-lg border border-border">
                     {detail.mission.readiness.map((row) => (
                        <li key={row.competency_id} className="flex flex-wrap items-center gap-2 p-3">
                           <span className="min-w-0 flex-1 text-sm font-medium">{competencyLabel(competencies, mission.framework, row.competency_id)}</span>
                           <Badge variant={row.status === "covered" ? "secondary" : "outline"}>{row.status}</Badge>
                           <span className="text-muted-foreground text-sm">
                              {row.story_ids.length} {row.story_ids.length === 1 ? "story" : "stories"}
                           </span>
                        </li>
                     ))}
                  </ol>
               </section>
               <section className={`${PANEL} space-y-4`} aria-labelledby="mission-plan-heading">
                  <div className="space-y-1">
                     <h3 id="mission-plan-heading" className="text-h4 font-semibold">
                        Next steps
                     </h3>
                     <p className="text-muted-foreground text-sm">A deterministic order: fill gaps, strengthen thin coverage, then review stale facts.</p>
                  </div>
                  {detail.plan.length === 0 ? (
                     <p className="text-muted-foreground text-sm">No next step right now. Every chosen competency has at least two current, grounded stories.</p>
                  ) : (
                     <ol className="space-y-3">
                        {detail.plan.map((item, index) => (
                           <li key={`${item.competency_id}-${item.action}-${index}`} className="rounded-lg border border-border p-3">
                              <div className="flex flex-wrap items-center gap-2">
                                 <span className="text-sm font-medium">{ACTION_LABEL[item.action]}</span>
                                 <span className="text-muted-foreground text-sm">{competencyLabel(competencies, mission.framework, item.competency_id)}</span>
                              </div>
                              {item.action === "capture_story" ? (
                                 <div className="mt-3 flex flex-wrap items-center gap-2">
                                    <p className="text-muted-foreground w-full text-sm">Create or link a story from an experience in your timeline, then map it here.</p>
                                    <Button type="button" size="sm" variant="outline" onClick={onOpenStories}>
                                       Open story map
                                    </Button>
                                 </div>
                              ) : (
                                 <div className="mt-3 flex flex-wrap gap-2">
                                    {item.story_ids.map((storyId) => {
                                       const story = graph.stories.find((s) => s.id === storyId);
                                       return (
                                          <Button key={storyId} type="button" size="sm" variant="outline" className="h-auto min-h-8 max-w-full whitespace-normal py-1 text-left" onClick={() => onOpenStory(storyId)}>
                                             {story?.title ?? "Open story"}
                                          </Button>
                                       );
                                    })}
                                 </div>
                              )}
                           </li>
                        ))}
                     </ol>
                  )}
               </section>
               <section className={`${PANEL} space-y-4`} aria-labelledby="mission-sheet-heading">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                     <div className="space-y-1">
                        <h3 id="mission-sheet-heading" className="text-h4 font-semibold">
                           Mission-linked prep sheet
                        </h3>
                        <p className="text-muted-foreground text-sm">Confirmed facts grouped by competency and story. Review it before the interview.</p>
                     </div>
                     <label className="flex min-h-9 items-center gap-2 rounded-md border border-border px-3 text-sm">
                        <input type="checkbox" className="size-4 accent-current" checked={includeConfidential} onChange={(e) => setIncludeConfidential(e.target.checked)} />
                        Include confidential facts
                     </label>
                  </div>
                  {!includeConfidential && detail.prep_sheet.redacted_count > 0 ? (
                     <p className="text-muted-foreground rounded-lg border border-dashed border-border p-3 text-sm">
                        {detail.prep_sheet.redacted_count} confidential {detail.prep_sheet.redacted_count === 1 ? "fact is" : "facts are"} omitted. They are counted without exposing their
                        text.
                     </p>
                  ) : null}
                  <div className="space-y-4">
                     {detail.prep_sheet.competencies.map((competency) => (
                        <section key={competency.competency_id} className="space-y-3 rounded-lg border border-border p-3" aria-label={competencyLabel(competencies, mission.framework, competency.competency_id)}>
                           <div className="flex flex-wrap items-center gap-2">
                              <h4 className="font-medium">{competencyLabel(competencies, mission.framework, competency.competency_id)}</h4>
                              <Badge variant={competency.status === "covered" ? "secondary" : "outline"}>{competency.status}</Badge>
                           </div>
                           {competency.stories.length === 0 ? (
                              <p className="text-muted-foreground text-sm">No counting stories yet.</p>
                           ) : (
                              competency.stories.map((story) => (
                                 <article key={story.story_id} className="space-y-2 border-l-2 border-border pl-3">
                                    <div className="flex flex-wrap items-center gap-2">
                                       <h5 className="text-sm font-medium">{story.title}</h5>
                                       <Button type="button" size="sm" variant="ghost" onClick={() => onOpenStory(story.story_id)}>
                                          Open story
                                       </Button>
                                    </div>
                                    {story.facts.length === 0 ? (
                                       <p className="text-muted-foreground text-sm">No confirmed facts included.</p>
                                    ) : (
                                       <ul className="list-disc space-y-1 pl-5 text-sm">
                                          {story.facts.map((fact) => (
                                             <li key={fact.claim_id}>
                                                <span className="text-muted-foreground">{fact.kind}:</span> {fact.text}
                                             </li>
                                          ))}
                                       </ul>
                                    )}
                                 </article>
                              ))
                           )}
                        </section>
                     ))}
                  </div>
               </section>
            </>
         ) : null}
      </div>
   );
}
