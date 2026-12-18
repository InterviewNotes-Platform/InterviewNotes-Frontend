"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import { nextRecallSchedule } from "@/lib/behavioral-v2/recallSchedule";
import type { Graph, RecallOut, RecallOutcome, RehearsalStatus } from "@/lib/behavioral-v2/types";
import { cn } from "@/lib/utils";
import { PremiumBadge, PremiumLockedPanel, PricingLink } from "./PremiumGate";
import { dateLabel, failureText, FOCUS_VISIBLE_RING, PANEL, SELECT, focusSoon } from "./ui";
import type { GraphActions } from "./useBehavioralGraph";

type Props = {
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
};

const OUTCOMES: { outcome: RecallOutcome; label: string }[] = [
   { outcome: "again", label: "Again" },
   { outcome: "hard", label: "Hard" },
   { outcome: "good", label: "Good" },
   { outcome: "easy", label: "Easy" },
];

const STATUS_LABEL: Record<RehearsalStatus, string> = {
   draft: "Draft",
   in_progress: "In progress",
   ready: "Ready",
};

const utcToday = () => new Date().toISOString().slice(0, 10);

function dueLabel(dueOn: string, today: string) {
   if (dueOn < today) return `Overdue · ${dateLabel(dueOn)}`;
   if (dueOn === today) return "Due today";
   return `Due ${dateLabel(dueOn)}`;
}

/** Recall flashcards over existing stories. Scheduling state is explicit; prompts are derived and review outcomes are not stored. */
export function RecallView({ graph, client, actions }: Props) {
   const [rows, setRows] = useState<RecallOut[] | null>(null);
   const [locked, setLocked] = useState(false);
   const [loadError, setLoadError] = useState<string | null>(null);
   const [choice, setChoice] = useState("");
   const [selectedId, setSelectedId] = useState<string | null>(null);
   const [revealed, setRevealed] = useState(false);
   const [confirming, setConfirming] = useState<"card" | "rehearsal" | null>(null);
   const removeCardButton = useRef<HTMLButtonElement>(null);
   const resetRehearsalButton = useRef<HTMLButtonElement>(null);
   const cancelConfirmButton = useRef<HTMLButtonElement>(null);
   const recallHeading = useRef<HTMLHeadingElement>(null);

   const reload = async () => {
      const result = await client.listRecallCards();
      if (result.status === "ok") {
         setRows(result.data);
         setLocked(false);
         setLoadError(null);
      } else if (result.status === "entitlement") {
         setRows(null);
         setLocked(true);
         setLoadError(null);
      } else {
         setLocked(false);
         setLoadError(failureText(result));
      }
      return result;
   };

   useEffect(() => {
      let live = true;
      void client.listRecallCards().then((result) => {
         if (!live) return;
         if (result.status === "ok") {
            setRows(result.data);
            setLocked(false);
            setLoadError(null);
         } else if (result.status === "entitlement") {
            setRows(null);
            setLocked(true);
            setLoadError(null);
         } else {
            setLocked(false);
            setLoadError(failureText(result));
         }
      });
      return () => {
         live = false;
      };
   }, [client]);

   const today = utcToday();
   const scheduled = useMemo(() => new Set((rows ?? []).map((row) => row.card.story_id)), [rows]);
   const available = graph.stories.filter((story) => !scheduled.has(story.id));
   const current = rows?.find((row) => row.card.story_id === selectedId) ?? rows?.find((row) => row.card.due_on <= today) ?? rows?.[0] ?? null;
   const currentStory = current ? graph.stories.find((story) => story.id === current.card.story_id) : null;
   const position = current && rows ? rows.findIndex((row) => row.card.story_id === current.card.story_id) + 1 : 0;

   const chooseRow = (storyId: string) => {
      setSelectedId(storyId);
      setRevealed(false);
      setConfirming(null);
   };

   const createCard = async () => {
      if (!choice) return;
      const result = await actions.run(() => client.createRecallCard(choice), "Recall card created. The first review is due today.");
      if (result.status === "ok") {
         setChoice("");
         setSelectedId(result.data.card.story_id);
         setRevealed(false);
         await reload();
      }
   };

   const review = async (outcome: RecallOutcome) => {
      if (!current) return;
      const result = await actions.run(() => client.reviewRecallCard(current.card.story_id, { outcome, expected_version: current.card.version }), "Review saved. Only the next schedule was kept.");
      if (result.status === "conflict") await reload();
      if (result.status !== "ok") return;
      await reload();
      setSelectedId(null);
      setRevealed(false);
      setConfirming(null);
   };

   const updateStatus = async (status: RehearsalStatus) => {
      const rehearsal = current?.rehearsal;
      if (!current || !rehearsal) return;
      const result = await actions.run(
         () => client.updateRehearsal(current.card.story_id, { status, expected_version: rehearsal.version }),
         "Story rehearsal state saved.",
      );
      if (result.status === "conflict") await reload();
      if (result.status !== "ok") return;
      setRows((existing) => existing?.map((row) => (row.card.story_id === current.card.story_id ? { ...row, rehearsal: result.data } : row)) ?? null);
   };

   const remove = async (what: "card" | "rehearsal") => {
      if (!current) return;
      const storyId = current.card.story_id;
      const result = await actions.run(
         () => (what === "card" ? client.deleteRecallCard(storyId) : client.deleteRehearsal(storyId)),
         what === "card" ? "Recall card removed. The story was not deleted." : "Rehearsal state reset. The recall card was not deleted.",
      );
      if (result.status === "ok") {
         setConfirming(null);
         setRevealed(false);
         await reload();
         focusSoon(() => recallHeading.current);
      }
   };

   if (locked) {
      return (
         <PremiumLockedPanel
            title="Recall practice"
            description="Spaced-repetition flashcards and story rehearsal require Premium. Your timeline, story map, readiness, company plans, and export/delete remain available on Free."
         />
      );
   }
   if (loadError) return <p role="alert">{loadError}</p>;
   if (!rows) return <p role="status">Loading recall cards…</p>;

   return (
      <div className="space-y-6">
         <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-recall-add">
            <div className="space-y-1">
               <div className="flex flex-wrap items-center gap-2">
                  <h3 id="bv2-recall-add" ref={recallHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>
                     Recall practice
                  </h3>
                  <PremiumBadge />
               </div>
               <p className="text-muted-foreground max-w-2xl text-sm">
                  Prompts come from the questions already linked to each story. Your grading choice only moves the next review date; the choice itself is never stored. Requires Premium; <PricingLink />.
               </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
               <Field label="Story" description={available.length ? "A story can have one recall card." : "Every story already has a recall card."}>
                  <select className={SELECT} value={choice} onChange={(event) => setChoice(event.target.value)} disabled={!available.length || actions.busy}>
                     <option value="">Choose a story</option>
                     {available.map((story) => (
                        <option key={story.id} value={story.id}>
                           {story.title}
                        </option>
                     ))}
                  </select>
               </Field>
               <Button type="button" disabled={!choice || actions.busy} onClick={() => void createCard()}>
                  Add recall card
               </Button>
            </div>
         </section>

         {!rows.length ? (
            <div className={`${PANEL} space-y-2`}>
               <h3 className="text-h4 font-semibold">No recall cards yet</h3>
               <p className="text-muted-foreground text-sm">Add a story above. Reviewing it builds rehearsal count and a transparent next-review schedule.</p>
            </div>
         ) : (
            <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
               <aside className="space-y-3" aria-label="Recall queue">
                  <div className="flex items-baseline justify-between gap-2">
                     <h3 className="text-sm font-semibold">Queue</h3>
                     <span className="text-muted-foreground text-xs">{rows.filter((row) => row.card.due_on <= today).length} due</span>
                  </div>
                  <ol className="space-y-2">
                     {rows.map((row) => (
                        <li key={row.card.id}>
                           <button
                              type="button"
                              onClick={() => chooseRow(row.card.story_id)}
                              aria-current={current?.card.id === row.card.id}
                              className={cn(
                                 "w-full rounded-xl border p-3 text-left transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                                 current?.card.id === row.card.id ? "border-primary bg-primary/5" : "border-border bg-card hover:bg-accent/50",
                              )}
                           >
                              <span className="block truncate text-sm font-medium">{row.story.title}</span>
                              <span className="text-muted-foreground mt-1 block text-xs">
                                 {dueLabel(row.card.due_on, today)} · every {row.card.interval_days} {row.card.interval_days === 1 ? "day" : "days"}
                              </span>
                           </button>
                        </li>
                     ))}
                  </ol>
               </aside>

               {current ? (
                  <section className={`${PANEL} space-y-5`} aria-labelledby="bv2-recall-card">
                     <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                           <p className="text-muted-foreground text-xs">
                              Card {position} of {rows.length}
                           </p>
                           <h3 id="bv2-recall-card" className="text-h4 font-semibold">
                              {current.story.title}
                           </h3>
                        </div>
                        <Badge variant={current.card.due_on <= today ? "default" : "outline"}>{dueLabel(current.card.due_on, today)}</Badge>
                     </div>

                     <div className="rounded-xl border border-border bg-muted/30 p-4 md:p-6">
                        <p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">Prompt</p>
                        <ul className="mt-3 space-y-3">
                           {current.prompts.map((prompt, index) => (
                              <li key={prompt.kind === "question" ? `${prompt.content_id}/${prompt.question_id}` : `story-${index}`} className="text-lg font-medium">
                                 {prompt.text}
                              </li>
                           ))}
                        </ul>
                     </div>

                     {revealed && currentStory ? (
                        <div className="space-y-3 rounded-xl border border-border p-4">
                           <p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">Your story</p>
                           {Object.entries(currentStory.fields).length ? (
                              <dl className="space-y-3">
                                 {Object.entries(currentStory.fields).map(([field, value]) => (
                                    <div key={field}>
                                       <dt className="text-sm font-semibold capitalize">{field.replaceAll("_", " ")}</dt>
                                       <dd className="text-muted-foreground mt-1 whitespace-pre-wrap text-sm">{value}</dd>
                                    </div>
                                 ))}
                              </dl>
                           ) : null}
                           {currentStory.notes ? <p className="whitespace-pre-wrap text-sm">{currentStory.notes}</p> : null}
                           {!Object.keys(currentStory.fields).length && !currentStory.notes ? <p className="text-muted-foreground text-sm">This story has no written answer yet.</p> : null}
                        </div>
                     ) : null}

                     {!revealed ? (
                        <Button type="button" className="w-full sm:w-auto" onClick={() => setRevealed(true)}>
                           Show story
                        </Button>
                     ) : (
                        <div className="space-y-3">
                           <p className="text-sm font-medium">How well did you recall it?</p>
                           <div className="grid gap-2 sm:grid-cols-4">
                              {OUTCOMES.map(({ outcome, label }) => {
                                 const [interval] = nextRecallSchedule(current.card.interval_days, current.card.ease, outcome);
                                 return (
                                    <Button key={outcome} type="button" variant={outcome === "good" ? "default" : "outline"} disabled={actions.busy} aria-label={`${label}: next review in ${interval} ${interval === 1 ? "day" : "days"}`} onClick={() => void review(outcome)}>
                                       <span>{label}</span>
                                       <span className="text-xs">
                                          in {interval} {interval === 1 ? "day" : "days"}
                                       </span>
                                    </Button>
                                 );
                              })}
                           </div>
                        </div>
                     )}

                     <div className="grid gap-4 border-t border-border pt-4 md:grid-cols-2">
                        <div className="space-y-1 text-sm">
                           <p>
                              <span className="font-medium">Schedule:</span> every {current.card.interval_days} {current.card.interval_days === 1 ? "day" : "days"} · ease {current.card.ease.toFixed(2)}
                           </p>
                           <p className="text-muted-foreground">
                              {current.rehearsal ? `${current.rehearsal.rehearsal_count} ${current.rehearsal.rehearsal_count === 1 ? "review" : "reviews"} completed` : "No rehearsal state"}
                           </p>
                        </div>
                        {current.rehearsal ? (
                           <Field label="Story state" description="Your own workflow state, separate from the schedule. Saved when changed.">
                              <select className={SELECT} value={current.rehearsal.status} disabled={actions.busy} onChange={(event) => void updateStatus(event.target.value as RehearsalStatus)}>
                                 {Object.entries(STATUS_LABEL).map(([value, label]) => (
                                    <option key={value} value={value}>
                                       {label}
                                    </option>
                                 ))}
                              </select>
                           </Field>
                        ) : (
                           <p className="text-muted-foreground self-end text-sm">A review will recreate rehearsal state.</p>
                        )}
                     </div>

                     <div className="border-t border-border pt-4">
                        {confirming ? (
                           <div className="flex flex-wrap items-center gap-2">
                              <p className="w-full text-sm">
                                 {confirming === "card" ? "Remove this recall card? The story and rehearsal state are kept." : "Reset rehearsal state? The recall card and story are kept."}
                              </p>
                              <Button type="button" size="sm" variant="destructive" disabled={actions.busy} onClick={() => void remove(confirming)}>
                                 {confirming === "card" ? "Remove card" : "Reset rehearsal"}
                              </Button>
                              <Button
                                 ref={cancelConfirmButton}
                                 type="button"
                                 size="sm"
                                 variant="outline"
                                 disabled={actions.busy}
                                 onClick={() => {
                                    const target = confirming === "card" ? removeCardButton : resetRehearsalButton;
                                    setConfirming(null);
                                    focusSoon(() => target.current);
                                 }}
                              >
                                 Cancel
                              </Button>
                           </div>
                        ) : (
                           <div className="flex flex-wrap gap-2">
                              <Button
                                 ref={removeCardButton}
                                 type="button"
                                 size="sm"
                                 variant="outline"
                                 disabled={actions.busy}
                                 onClick={() => {
                                    setConfirming("card");
                                    focusSoon(() => cancelConfirmButton.current);
                                 }}
                              >
                                 Remove from recall…
                              </Button>
                              {current.rehearsal ? (
                                 <Button
                                    ref={resetRehearsalButton}
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={actions.busy}
                                    onClick={() => {
                                       setConfirming("rehearsal");
                                       focusSoon(() => cancelConfirmButton.current);
                                    }}
                                 >
                                    Reset rehearsal…
                                 </Button>
                              ) : null}
                           </div>
                        )}
                     </div>
                  </section>
               ) : null}
            </div>
         )}
      </div>
   );
}
