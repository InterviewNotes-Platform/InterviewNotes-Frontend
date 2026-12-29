"use client";

import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CaptureAssist } from "./AiAssist";
import { captureSuggestions, MAX_CAPTURE, splitSegments } from "@/lib/behavioral-v2/capture";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import { claimsOf, deletionImpact, isGrounded, storiesOfExperience, timeline } from "@/lib/behavioral-v2/derive";
import { CLAIM_KINDS, EXPERIENCE_KINDS, IMPORT_SOURCES, type ClaimKind, type Experience, type ExperienceKind, type Graph, type ImportSource } from "@/lib/behavioral-v2/types";
import { FactRow } from "./FactRow";
import { consentOutcomeMessage, useBehavioralConsent } from "./BehavioralConsentContext";
import { PremiumBadge, PricingLink } from "./PremiumGate";
import type { GraphActions } from "./useBehavioralGraph";
import { CLAIM_KIND_LABEL, EXPERIENCE_KIND_LABEL, FOCUS_VISIBLE_RING, PANEL, SELECT, focusSoon, monthLabel } from "./ui";

type Props = {
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
   /** Level 2 résumé/profile-text import capability; default off. */
   importEnabled?: boolean;
   startExperience?: boolean;
   focusExperienceId: string | null;
   onOpenStory: (storyId: string) => void;
   onStartStory: (experienceId: string) => void;
};


/** Career Timeline: the long-lived memory. Experiences newest first; each holds its facts, its stories and its capture. */
export function TimelineView({ graph, client, actions, importEnabled = false, startExperience = false, focusExperienceId, onOpenStory, onStartStory }: Props) {
   const experiences = timeline(graph);
   const addExperienceButton = useRef<HTMLButtonElement>(null);
   return (
      <div className="space-y-6">
         <ExperienceForm client={client} actions={actions} initiallyOpen={startExperience} launcherRef={addExperienceButton} />
         {experiences.length === 0 ? (
            <p className={PANEL}>No experiences yet. Add a role or project above; facts and stories hang off it.</p>
         ) : (
            <ol className="space-y-4" aria-label="Career timeline, newest first">
               {experiences.map((experience, index) => (
                  <ExperienceCard
                     key={`${experience.id}-${experience.version}`}
                     experience={experience}
                     graph={graph}
                     client={client}
                     actions={actions}
                     focused={focusExperienceId === experience.id}
                     importEnabled={importEnabled}
                     deleteFocus={() => {
                        const neighbor = experiences[index + 1] ?? experiences[index - 1];
                        return (neighbor ? document.getElementById(`exp-${neighbor.id}-card`) : null) ?? document.getElementById("bv2-add-experience-form") ?? addExperienceButton.current;
                     }}
                     onOpenStory={onOpenStory}
                     onStartStory={onStartStory}
                  />
               ))}
            </ol>
         )}
      </div>
   );
}

function ExperienceForm({
   client,
   actions,
   existing,
   initiallyOpen = false,
   launcherRef,
   onDone,
}: {
   client: BehavioralClient;
   actions: GraphActions;
   existing?: Experience;
   initiallyOpen?: boolean;
   launcherRef?: { current: HTMLButtonElement | null };
   onDone?: () => void;
}) {
   const [open, setOpen] = useState(Boolean(existing) || initiallyOpen);
   const ownLauncher = useRef<HTMLButtonElement>(null);
   const launcher = launcherRef ?? ownLauncher;
   const titleInput = useRef<HTMLInputElement>(null);
   const [kind, setKind] = useState<ExperienceKind>(existing?.kind ?? "role");
   const [title, setTitle] = useState(existing?.title ?? "");
   const [organization, setOrganization] = useState(existing?.organization ?? "");
   const [started, setStarted] = useState(existing?.started_on ?? "");
   const [ended, setEnded] = useState(existing?.ended_on ?? "");
   const [summary, setSummary] = useState(existing?.summary ?? "");
   const [tried, setTried] = useState(false);
   const problems = {
      title: title.trim() ? undefined : "Enter a title.",
      started: /^\d{4}-\d{2}$/.test(started) ? undefined : "Enter the month it started.",
      ended: ended && started && ended < started ? "The end can't be before the start." : undefined,
   };

   useEffect(() => {
      if (open) focusSoon(() => titleInput.current);
   }, [open]);

   if (!open) {
      return (
         <Button ref={launcher} variant="outline" onClick={() => setOpen(true)}>
            Add an experience
         </Button>
      );
   }

   const submit = async () => {
      setTried(true);
      if (problems.title || problems.started || problems.ended) return;
      const body = { kind, title: title.trim(), organization: organization.trim(), started_on: started, ended_on: ended || null, summary: summary.trim() };
      const result = existing
         ? await actions.run(() => client.updateExperience(existing.id, { ...body, expected_version: existing.version }), "Experience updated.")
         : await actions.run(() => client.createExperience(body), "Experience added to your timeline.");
      if (result.status === "ok") {
         setOpen(Boolean(existing));
         if (!existing) {
            setTitle("");
            setOrganization("");
            setStarted("");
            setEnded("");
            setSummary("");
            setTried(false);
         }
         onDone?.();
      }
   };

   return (
      <form
         id={existing ? undefined : "bv2-add-experience-form"}
         tabIndex={existing ? undefined : -1}
         className={existing ? "space-y-4" : `${PANEL} space-y-4 ${FOCUS_VISIBLE_RING}`}
         aria-label={existing ? `Edit ${existing.title}` : "Add an experience"}
         onSubmit={(event) => {
            event.preventDefault();
            void submit();
         }}
      >
         {existing ? null : <h3 className="text-h4 font-semibold">Add an experience</h3>}
         <div className="grid gap-4 md:grid-cols-2">
            <Field label="Title" required error={tried ? problems.title : undefined}>
               <Input ref={titleInput} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Backend engineer, payments" />
            </Field>
            <Field label="Organization" description="Your words; we never fill this in.">
               <Input value={organization} maxLength={200} onChange={(e) => setOrganization(e.target.value)} />
            </Field>
            <Field label="Kind">
               <select className={SELECT} value={kind} onChange={(e) => setKind(e.target.value as ExperienceKind)}>
                  {EXPERIENCE_KINDS.map((k) => (
                     <option key={k} value={k}>
                        {EXPERIENCE_KIND_LABEL[k]}
                     </option>
                  ))}
               </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
               <Field label="Started" required error={tried ? problems.started : undefined}>
                  <Input type="month" value={started} onChange={(e) => setStarted(e.target.value)} />
               </Field>
               <Field label="Ended" description="Empty means ongoing." error={tried ? problems.ended : undefined}>
                  <Input type="month" value={ended} onChange={(e) => setEnded(e.target.value)} />
               </Field>
            </div>
         </div>
         <Field label="Summary" description="Optional context. Facts go below, one at a time.">
            <Textarea value={summary} maxLength={2000} onChange={(e) => setSummary(e.target.value)} className="min-h-16" />
         </Field>
         <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={actions.busy}>
               {existing ? "Save experience" : "Add to timeline"}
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

function ExperienceCard({
   experience,
   graph,
   client,
   actions,
   importEnabled = false,
   focused,
   deleteFocus,
   onOpenStory,
   onStartStory,
}: Omit<Props, "focusExperienceId"> & { experience: Experience; focused: boolean; deleteFocus: () => HTMLElement | null }) {
   const [editing, setEditing] = useState(false);
   const [confirmDelete, setConfirmDelete] = useState(false);
   const editButton = useRef<HTMLButtonElement>(null);
   const deleteButton = useRef<HTMLButtonElement>(null);
   const keepButton = useRef<HTMLButtonElement>(null);
   const claims = claimsOf(graph, experience.id);
   const open = claims.filter((c) => c.status !== "rejected");
   const rejected = claims.filter((c) => c.status === "rejected");
   const pending = claims.filter((c) => c.status === "suggested").length;
   const stories = storiesOfExperience(graph, experience.id);
   const impact = deletionImpact(graph, experience.id);
   const headingId = `exp-${experience.id}`;

   return (
      <li
         id={headingId + "-card"}
         tabIndex={-1}
         aria-labelledby={headingId}
         className={`${PANEL} space-y-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${focused ? "ring-[3px] ring-ring/50" : ""}`}
      >
         <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
               <p className="text-muted-foreground text-sm">
                  <time dateTime={experience.started_on}>{monthLabel(experience.started_on)}</time> –{" "}
                  {experience.ended_on ? <time dateTime={experience.ended_on}>{monthLabel(experience.ended_on)}</time> : "Present"}
                  {experience.organization ? ` · ${experience.organization}` : ""}
               </p>
               <h3 id={headingId} className="text-h4 font-semibold break-words">
                  {experience.title}
               </h3>
               {experience.summary ? <p className="text-muted-foreground mt-1 text-sm">{experience.summary}</p> : null}
            </div>
            <div className="flex flex-wrap gap-1.5">
               <Badge variant="secondary">{EXPERIENCE_KIND_LABEL[experience.kind]}</Badge>
               {pending ? <Badge variant="outline">{pending} to confirm</Badge> : null}
            </div>
         </div>

         {editing ? (
            <ExperienceForm
               client={client}
               actions={actions}
               existing={experience}
               onDone={() => {
                  setEditing(false);
                  focusSoon(() => editButton.current);
               }}
            />
         ) : null}

         <section aria-label={`Facts for ${experience.title}`} className="space-y-3">
            <h4 className="text-sm font-semibold">Facts</h4>
            {open.length ? (
               <ul className="space-y-2">
                  {open.map((claim) => (
                     <FactRow key={`${claim.id}-${claim.version}`} claim={claim} client={client} actions={actions} />
                  ))}
               </ul>
            ) : (
               <p className="text-muted-foreground text-sm">No facts yet. Add what you did and what changed because of it.</p>
            )}
            {rejected.length ? (
               <details className="text-sm">
                  <summary className="text-muted-foreground cursor-pointer">Marked not accurate ({rejected.length})</summary>
                  <ul className="mt-2 space-y-2">
                     {rejected.map((claim) => (
                        <FactRow key={`${claim.id}-${claim.version}`} claim={claim} client={client} actions={actions} />
                     ))}
                  </ul>
               </details>
            ) : null}
            <ClaimForm experience={experience} client={client} actions={actions} />
            <CaptureForm experience={experience} client={client} actions={actions} />
            {importEnabled ? <ImportForm experience={experience} client={client} actions={actions} /> : null}
         </section>

         <section aria-label={`Stories from ${experience.title}`} className="space-y-2">
            <h4 className="text-sm font-semibold">Stories</h4>
            {stories.length ? (
               <ul className="flex flex-wrap gap-2">
                  {stories.map((story) => (
                     <li key={story.id} className="min-w-0 max-w-full">
                        <Button size="sm" variant="outline" className="h-auto min-h-11 max-w-full flex-wrap justify-start py-2 text-left whitespace-normal" onClick={() => onOpenStory(story.id)}>
                           {story.title}
                           <span className="text-muted-foreground text-xs">{isGrounded(graph, story.id) ? "Grounded" : "Needs evidence"}</span>
                        </Button>
                     </li>
                  ))}
               </ul>
            ) : null}
            <Button size="sm" variant="link" className="px-0" onClick={() => onStartStory(experience.id)}>
               Start a story from this experience
            </Button>
         </section>

         <div className="flex flex-wrap gap-2 border-t border-border pt-3">
            {!editing ? (
               <Button ref={editButton} size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  Edit details
               </Button>
            ) : null}
            {confirmDelete ? (
               <div role="group" aria-label="Confirm delete" className="flex flex-wrap items-center gap-2">
                  <p className="text-sm">
                     Delete this experience and its {impact.claims} {impact.claims === 1 ? "fact" : "facts"}?{" "}
                     {impact.stories ? `${impact.stories} ${impact.stories === 1 ? "story keeps" : "stories keep"} their text but lose these links.` : ""}
                  </p>
                  <Button
                     size="sm"
                     variant="destructive"
                     disabled={actions.busy}
                     onClick={async () => {
                        const result = await actions.run(() => client.deleteExperience(experience.id), "Experience deleted.");
                        if (result.status === "ok") focusSoon(deleteFocus);
                     }}
                  >
                     Delete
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
               </div>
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
                  Delete experience
               </Button>
            )}
         </div>
      </li>
   );
}

function ClaimForm({ experience, client, actions }: { experience: Experience; client: BehavioralClient; actions: GraphActions }) {
   const [text, setText] = useState("");
   const [kind, setKind] = useState<ClaimKind>("action");
   const [confidential, setConfidential] = useState(false);
   return (
      <form
         aria-label={`Add a fact to ${experience.title}`}
         className="grid gap-3 rounded-lg bg-muted/40 p-3 md:grid-cols-[1fr_12rem]"
         onSubmit={async (event) => {
            event.preventDefault();
            if (!text.trim()) return;
            const result = await actions.run(
               () => client.addClaim(experience.id, { kind, text: text.trim(), sensitivity: confidential ? "confidential" : "normal" }),
               "Fact added and confirmed: you typed it.",
            );
            if (result.status === "ok") {
               setText("");
               setConfidential(false);
            }
         }}
      >
         <Field label="Add a fact" description="Facts you type yourself are saved as confirmed.">
            <Input value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="One thing you did or that changed" />
         </Field>
         <Field label="Kind">
            <select className={SELECT} value={kind} onChange={(e) => setKind(e.target.value as ClaimKind)}>
               {CLAIM_KINDS.map((k) => (
                  <option key={k} value={k}>
                     {CLAIM_KIND_LABEL[k]}
                  </option>
               ))}
            </select>
         </Field>
         <div className="flex flex-wrap items-center gap-4 md:col-span-2">
            <label className="flex min-h-11 items-center gap-2 text-sm">
               <input type="checkbox" className="size-4" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} />
               Confidential (kept out of prep and suggestions)
            </label>
            <Button type="submit" size="sm" disabled={actions.busy || !text.trim()}>
               Add fact
            </Button>
         </div>
      </form>
   );
}

function ImportForm({ experience, client, actions }: { experience: Experience; client: BehavioralClient; actions: GraphActions }) {
   const consent = useBehavioralConsent();
   const [source, setSource] = useState<ImportSource>("resume_text");
   const [pasted, setPasted] = useState("");
   const [missing, setMissing] = useState<string[]>([]);
   const [submitting, setSubmitting] = useState(false);
   const submittingRef = useRef(false);
   const submit = async () => {
      if (submittingRef.current || actions.busy || !pasted.trim()) return;
      submittingRef.current = true;
      setSubmitting(true);
      try {
         const outcome = await consent.ask();
         if (outcome !== "granted") {
            actions.announce("error", consentOutcomeMessage(outcome));
            return;
         }
         let result = await actions.run(() => client.createImport({ experience_id: experience.id, source, text: pasted.trim() }), "");
         if (result.status === "ai_error" && result.code === "ai_consent_required" && consent.active) {
            const again = await consent.ask();
            if (again !== "granted") {
               actions.announce("error", consentOutcomeMessage(again));
               return;
            }
            result = await actions.run(() => client.createImport({ experience_id: experience.id, source, text: pasted.trim() }), "");
         }
         if (result.status !== "ok") return;
         const count = result.data.claims.length;
         setMissing(result.data.missing);
         setPasted("");
         actions.announce(
            "status",
            count
               ? `${count} ${count === 1 ? "fact" : "facts"} added as unconfirmed from the imported text. Confirm each one above; the pasted text itself was not stored.`
               : "No facts were extracted. The pasted text itself was not stored.",
         );
      } finally {
         submittingRef.current = false;
         setSubmitting(false);
      }
   };
   return (
      <details className="rounded-lg border border-dashed border-border p-3">
         <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-medium">
            <span>Import résumé or profile text</span>
            <PremiumBadge />
         </summary>
         <form
            className="mt-3 space-y-3"
            aria-label={`Import text into ${experience.title}`}
            onSubmit={(event) => {
               event.preventDefault();
               void submit();
            }}
         >
            <p className="text-muted-foreground text-sm">
               Paste text you already have. It is processed once into facts to review. The full pasted text is not stored; extracted facts and their short excerpts stay unconfirmed until you decide. No upload, scraping or external collection. Requires Premium; <PricingLink />.
            </p>
            <div className="grid gap-3 md:grid-cols-[12rem_1fr]">
               <Field label="Text source">
                  <select className={SELECT} value={source} onChange={(event) => setSource(event.target.value as ImportSource)}>
                     {IMPORT_SOURCES.map((value) => (
                        <option key={value} value={value}>
                           {value === "resume_text" ? "Résumé text" : "Profile text"}
                        </option>
                     ))}
                  </select>
               </Field>
               <Field label="Pasted résumé or profile text" description="Up to 20,000 characters. Do not paste passwords, secrets or someone else's private data.">
                  <Textarea value={pasted} maxLength={20_000} onChange={(event) => setPasted(event.target.value)} className="min-h-28" />
               </Field>
            </div>
            <Button size="sm" variant="outline" disabled={actions.busy || submitting || !pasted.trim()}>
               Extract facts to review
            </Button>
            {missing.length ? (
               <div role="group" className="rounded-lg bg-muted/40 p-3" aria-label="Extraction gaps">
                  <p className="text-sm font-medium">Add what the text does not say</p>
                  <ul className="text-muted-foreground mt-1 list-disc pl-5 text-sm">
                     {missing.map((item) => (
                        <li key={item}>{item}</li>
                     ))}
                  </ul>
               </div>
            ) : null}
         </form>
      </details>
   );
}

function CaptureForm({ experience, client, actions }: { experience: Experience; client: BehavioralClient; actions: GraphActions }) {
   const [notes, setNotes] = useState("");
   const [confidential, setConfidential] = useState(false);
   const notesInput = useRef<HTMLTextAreaElement>(null);
   const suggest = async () => {
      const suggestions = captureSuggestions(notes, confidential);
      if (!suggestions.length) {
         actions.announce("error", "No sentences long enough to suggest. Write a full sentence per fact.");
         return;
      }
      let added = 0;
      let failed = false;
      for (const body of suggestions) {
         const result = await actions.run(() => client.addClaim(experience.id, body), "");
         if (result.status !== "ok") {
            failed = true;
            break;
         }
         added += 1;
      }
      // Leave whatever was not saved in the box, so nothing is lost and a retry does not duplicate saved facts.
      const saved = suggestions.slice(0, added).map((s) => s.text);
      const left = splitSegments(notes).filter((s) => {
         const i = saved.indexOf(s);
         if (i < 0) return true;
         saved.splice(i, 1);
         return false;
      });
      setNotes(left.join("\n"));
      if (failed) return;
      const rest = left.length ? ` ${left.length} ${left.length === 1 ? "piece was" : "pieces were"} not added and ${left.length === 1 ? "is" : "are"} still in the box (up to ${MAX_CAPTURE} facts at a time, 8 or more characters each).` : "";
      actions.announce("status", `${added} ${added === 1 ? "fact" : "facts"} added as unconfirmed. Confirm each one above.${rest}`);
   };
   return (
      <details className="rounded-lg border border-dashed border-border p-3">
         <summary className="cursor-pointer text-sm font-medium">Paste notes and split them into facts</summary>
         <div className="mt-3 space-y-3">
            <Field
               label="Your notes"
               description="Split into facts keeps each sentence you wrote as a fact to confirm, with no AI. Suggest facts with AI sends these notes with the experience title and organization, and saves nothing until you choose. Nothing counts until you confirm it."
            >
               <Textarea ref={notesInput} value={notes} maxLength={6000} onChange={(e) => setNotes(e.target.value)} />
            </Field>
            <label className="flex min-h-11 items-center gap-2 text-sm">
               <input type="checkbox" className="size-4" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} />
               These notes are confidential
            </label>
            <Button size="sm" variant="outline" disabled={actions.busy || !notes.trim()} onClick={() => void suggest()}>
               Split into facts
            </Button>
            <CaptureAssist experience={experience} client={client} actions={actions} notes={notes} confidential={confidential} fallbackFocus={notesInput} />
         </div>
      </details>
   );
}
