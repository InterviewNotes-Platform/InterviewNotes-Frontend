"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { aiFailureMessage, type CaptureResult } from "@/lib/behavioral-v2/ai";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { CheckInState, Graph } from "@/lib/behavioral-v2/types";
import { CLAIM_KIND_LABEL, dateLabel, failureText, FOCUS_VISIBLE_RING, PANEL, SELECT, focusSoon } from "./ui";
import { consentOutcomeMessage, useBehavioralConsent } from "./BehavioralConsentContext";
import { PremiumBadge, PremiumLockedPanel, PricingLink } from "./PremiumGate";
import type { GraphActions } from "./useBehavioralGraph";

type Props = {
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
   answer: string;
   onAnswerChange: (answer: string) => void;
   targetChoice: string;
   onTargetChoice: (target: string) => void;
};

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const currentWeekday = () => (new Date().getUTCDay() + 6) % 7;
const isoDay = (value: string | null) => (value ? dateLabel(value.slice(0, 10)) : null);

/**
 * In-app weekly check-ins. There is no scheduler, email or push: the owner explicitly starts the prompt, writes an
 * answer in memory, asks for extraction, and chooses which extracted facts become suggested graph facts.
 */
export function CheckInView({ graph, client, actions, answer, onAnswerChange, targetChoice, onTargetChoice }: Props) {
   const consent = useBehavioralConsent();
   const [state, setState] = useState<CheckInState | null>(null);
   const [locked, setLocked] = useState(false);
   const [loadError, setLoadError] = useState<string | null>(null);
   const [weekdayDraft, setWeekdayDraft] = useState(currentWeekday());
   const [cadenceDraft, setCadenceDraft] = useState<"off" | "weekly">("weekly");
   const [capture, setCapture] = useState<{ targetId: string; result: CaptureResult } | null>(null);
   const [picked, setPicked] = useState<Set<number>>(new Set());
   const [aiPending, setAiPending] = useState(false);
   const [aiError, setAiError] = useState<{ message: string; entitlement?: boolean } | null>(null);
   const [confirmingReset, setConfirmingReset] = useState(false);
   const extractButton = useRef<HTMLButtonElement>(null);
   const answerInput = useRef<HTMLTextAreaElement>(null);
   const resetButton = useRef<HTMLButtonElement>(null);
   const cancelResetButton = useRef<HTMLButtonElement>(null);
   const checkinHeading = useRef<HTMLHeadingElement>(null);

   const applyState = useCallback((next: CheckInState) => {
      setState(next);
      setLocked(false);
      setLoadError(null);
      if (next.preference) {
         setCadenceDraft(next.preference.cadence as "off" | "weekly");
         setWeekdayDraft(next.preference.weekday);
      }
   }, []);

   const reload = async () => {
      const result = await client.getCheckIn();
      if (result.status === "ok") applyState(result.data);
      else if (result.status === "entitlement") {
         setState(null);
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
      void client.getCheckIn().then((result) => {
         if (!live) return;
         if (result.status === "ok") applyState(result.data);
         else if (result.status === "entitlement") {
            setState(null);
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
   }, [client, applyState]);

   const preference = state?.preference ?? null;
   const activeExperiences = graph.experiences.filter((experience) => experience.status === "active");
   const chosenTargetId = activeExperiences.some((experience) => experience.id === targetChoice) ? targetChoice : null;
   const promptTargetId = activeExperiences.some((experience) => experience.id === state?.prompt?.experience_id) ? state?.prompt?.experience_id ?? null : null;
   const targetId = chosenTargetId ?? promptTargetId ?? activeExperiences[0]?.id ?? "";
   const target = activeExperiences.find((experience) => experience.id === targetId) ?? null;
   const captureForTarget = capture && target && capture.targetId === target.id ? capture.result : null;
   const captureTargetChanged = capture !== null && captureForTarget === null;
   const scheduleUnchanged = preference ? preference.cadence === cadenceDraft && preference.weekday === weekdayDraft : true;

   const clearWriting = () => {
      onAnswerChange("");
      setCapture(null);
      setPicked(new Set());
      setAiError(null);
   };

   const chooseTarget = (value: string) => {
      onTargetChoice(value);
      setCapture(null);
      setPicked(new Set());
      setAiError(null);
   };

   const discardCapture = () => {
      setCapture(null);
      focusSoon(() => (extractButton.current?.disabled ? answerInput.current : extractButton.current));
   };

   const create = async () => {
      const result = await actions.run(() => client.createCheckIn({ weekday: weekdayDraft }), "Weekly check-in is on. Start it when you are ready.");
      if (result.status === "ok") await reload();
   };

   const saveSchedule = async () => {
      if (!preference) return;
      const result = await actions.run(
         () => client.updateCheckIn({ cadence: cadenceDraft, weekday: weekdayDraft, expected_version: preference.version }),
         cadenceDraft === "weekly" ? "Check-in schedule saved." : "Check-ins are off. No prompt or message will be scheduled.",
      );
      if (result.status === "conflict") await reload();
      if (result.status === "ok") await reload();
   };

   const activate = async () => {
      if (!preference) return;
      const result = await actions.run(() => client.activateCheckInPrompt(preference.version), "This week's check-in is open. Your answer stays in this page until you choose facts to keep.");
      if (result.status === "conflict") {
         await reload();
         return;
      }
      if (result.status !== "ok") return;
      onTargetChoice(result.data.prompt.experience_id ?? "");
      setState({ preference: result.data.preference, due: false, active: true, prompt: result.data.prompt });
      clearWriting();
   };

   const suppress = async (done: boolean) => {
      if (!preference) return;
      const result = await actions.run(
         () => client.skipCheckIn(preference.version),
         done ? "Done for this week. Only the facts you chose were kept." : "This week's check-in was skipped. Nothing written here was saved.",
      );
      if (result.status === "conflict") await reload();
      if (result.status !== "ok") return;
      clearWriting();
      await reload();
   };

   const reset = async () => {
      const result = await actions.run(() => client.deleteCheckIn(), "Check-in preference removed. Your experiences and facts were not deleted.");
      if (result.status === "ok") {
         setConfirmingReset(false);
         clearWriting();
         await reload();
         focusSoon(() => checkinHeading.current);
      }
   };

   const extract = async () => {
      if (!answer.trim()) return;
      setAiPending(true);
      setAiError(null);
      try {
         const outcome = await consent.ask();
         if (outcome !== "granted") {
            setAiError({ message: consentOutcomeMessage(outcome) });
            return;
         }
         let result = await client.ai.capture({ experience_title: target?.title ?? "Your work", organization: target?.organization || null, text: answer });
         if (result.status === "failed" && result.code === "ai_consent_required" && consent.active) {
            const again = await consent.ask();
            if (again !== "granted") {
               setAiError({ message: consentOutcomeMessage(again) });
               return;
            }
            result = await client.ai.capture({ experience_title: target?.title ?? "Your work", organization: target?.organization || null, text: answer });
         }
         if (result.status === "ok") {
            setCapture({ targetId: target?.id ?? "", result: result.data });
            setPicked(new Set());
         } else {
            setAiError({
               message: result.status === "unauthenticated" ? "Your session has ended. Sign in again, then try again. Nothing was saved." : aiFailureMessage(result.code, "capture", result.info),
               entitlement: result.status === "failed" && result.code === "ai_not_entitled",
            });
         }
      } finally {
         setAiPending(false);
      }
   };

   const claimKey = (experienceId: string, fact: CaptureResult["claims"][number]) => `${experienceId}\n${fact.kind}\n${fact.text}\n${fact.source_excerpt}`;
   const alreadySaved = (experienceId: string, fact: CaptureResult["claims"][number]) =>
      graph.claims.some(
         (claim) =>
            claim.experience_id === experienceId &&
            claim.provenance === "check_in" &&
            claim.kind === fact.kind &&
            claim.text === fact.text &&
            (claim.source_excerpt ?? null) === (fact.source_excerpt ?? null),
      );

   const saveFacts = async () => {
      if (!capture || !target || capture.targetId !== target.id) return;
      const extraction = capture.result;
      const savedAt = new Set<number>();
      const seen = new Set<string>();
      for (const index of [...picked].sort((x, y) => x - y)) {
         const fact = extraction.claims[index];
         const key = claimKey(target.id, fact);
         if (seen.has(key) || alreadySaved(target.id, fact)) {
            savedAt.add(index);
            continue;
         }
         seen.add(key);
         const result = await actions.run(
            () => client.addClaim(target.id, { kind: fact.kind, text: fact.text, source_excerpt: fact.source_excerpt, provenance: "check_in", attestation: fact.attestation }),
            "",
         );
         if (result.status !== "ok") break;
         savedAt.add(index);
      }
      const count = savedAt.size;
      setPicked(new Set());
      if (count === picked.size) {
         setCapture(null);
         actions.announce("status", `${count} check-in ${count === 1 ? "fact" : "facts"} saved as suggestions. Confirm or reject them in the timeline.`);
      } else {
         setCapture({
            targetId: capture.targetId,
            result: { ...extraction, claims: extraction.claims.filter((_, index) => !savedAt.has(index)) },
         });
      }
   };

   if (locked) {
      return (
         <PremiumLockedPanel
            title="Weekly check-in"
            description="Weekly reflection check-ins require Premium. Your timeline, story map, readiness, company plans, and export/delete remain available on Free."
         />
      );
   }
   if (loadError) return <p role="alert">{loadError}</p>;
   if (!state) return <p role="status">Loading check-in…</p>;

   const snoozedUntil = preference?.snoozed_until ? isoDay(preference.snoozed_until) : null;

   if (!preference) {
      return (
         <section className={`${PANEL} mx-auto max-w-2xl space-y-4`} aria-labelledby="bv2-checkin-setup">
            <div className="space-y-1">
               <div className="flex flex-wrap items-center gap-2">
                  <h3 id="bv2-checkin-setup" ref={checkinHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>
                     Weekly check-in
                  </h3>
                  <PremiumBadge />
               </div>
               <p className="text-muted-foreground text-sm">
                  A short in-app prompt helps you add what changed while it is fresh. There is no scheduler, email, push or background job. Turning on weekly check-ins requires Premium; <PricingLink />.
               </p>
            </div>
            <Field label="Weekly prompt day" description="Server UTC. You can change or turn off the check-in at any time.">
               <select className={SELECT} value={weekdayDraft} onChange={(event) => setWeekdayDraft(Number(event.target.value))} disabled={actions.busy}>
                  {WEEKDAYS.map((label, index) => (
                     <option key={label} value={index}>
                        {label}
                     </option>
                  ))}
               </select>
            </Field>
            <Button type="button" disabled={actions.busy} onClick={() => void create()}>
               Turn on weekly check-in
            </Button>
         </section>
      );
   }

   return (
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
         <section className={`${PANEL} space-y-5`} aria-labelledby="bv2-checkin-main">
            <div className="flex flex-wrap items-start justify-between gap-3">
               <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                     <h3 id="bv2-checkin-main" ref={checkinHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>
                        Weekly check-in
                     </h3>
                     <PremiumBadge />
                  </div>
                  <p className="text-muted-foreground text-sm">In-app only. The prompt and this answer box are not stored.</p>
               </div>
               <Badge variant={state.active ? "default" : "outline"}>{state.active ? "Open" : state.due ? "Ready" : preference.cadence === "off" ? "Off" : "Waiting"}</Badge>
            </div>

            {preference.cadence === "off" ? (
               <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                  <h4 className="font-medium">Check-ins are off</h4>
                  <p className="text-muted-foreground text-sm">Turn the cadence back to weekly in the schedule panel when you want an in-app prompt. Nothing is scheduled or sent.</p>
               </div>
            ) : state.due ? (
               <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                  <h4 className="font-medium">This week&apos;s check-in is ready</h4>
                  <p className="text-muted-foreground text-sm">Start it when you have a minute. The prompt appears only after you choose to open it.</p>
                  <Button type="button" disabled={actions.busy} onClick={() => void activate()}>
                     Start this week&apos;s check-in
                  </Button>
               </div>
            ) : state.active && state.prompt ? (
               <div className="space-y-5">
                  <div className="rounded-xl border border-border bg-muted/30 p-4 md:p-5">
                     <p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">This week&apos;s prompt</p>
                     <p className="mt-2 text-lg font-medium">{state.prompt.text}</p>
                  </div>

                  <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
                     <Field label="Your answer" description="Processed only when you ask for suggestions. It is never stored as an answer.">
                        <Textarea ref={answerInput} value={answer} onChange={(event) => onAnswerChange(event.target.value)} rows={7} placeholder="What changed this week? Write it in your own words." disabled={actions.busy} />
                     </Field>
                     <Field label="Add facts to" description="Chosen facts become unconfirmed suggestions on this experience.">
                        <select className={SELECT} value={targetId} onChange={(event) => chooseTarget(event.target.value)} disabled={actions.busy || !activeExperiences.length}>
                           {!activeExperiences.length ? <option value="">No active experience</option> : null}
                           {activeExperiences.map((experience) => (
                              <option key={experience.id} value={experience.id}>
                                 {experience.title}
                              </option>
                           ))}
                        </select>
                     </Field>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                     <Button ref={extractButton} type="button" variant="outline" disabled={actions.busy || aiPending || !answer.trim() || !target} onClick={() => void extract()}>
                        {aiPending ? "Suggesting…" : "Suggest facts from answer"}
                     </Button>
                     <span className="text-muted-foreground text-xs">Sends this answer with the selected experience title and organization to the capture action. Nothing is saved until you choose.</span>
                  </div>
                  {aiError ? (
                     <p
                        role="alert"
                        className={
                           aiError.entitlement
                              ? "rounded-lg border border-border bg-muted/40 p-3 text-sm"
                              : "rounded-lg border border-destructive/40 p-3 text-sm"
                        }
                     >
                        {aiError.message}
                        {aiError.entitlement ? (
                           <>
                              {" "}
                              <PricingLink />.
                           </>
                        ) : null}
                     </p>
                  ) : null}

                  {captureTargetChanged ? (
                     <section className="space-y-3 rounded-xl border border-border p-4" aria-label="Suggestions for a changed target">
                        <p className="text-muted-foreground text-sm">The target experience changed before these suggestions were saved. They were not filed anywhere; suggest facts again for the current target or discard them.</p>
                        <Button type="button" size="sm" variant="ghost" onClick={discardCapture}>
                           Discard suggestions
                        </Button>
                     </section>
                  ) : null}

                  {captureForTarget ? (
                     <section className="space-y-3 rounded-xl border border-border p-4" aria-labelledby="bv2-checkin-suggestions">
                        <h4 id="bv2-checkin-suggestions" className="font-medium">
                           Choose what is accurate
                        </h4>
                        {captureForTarget.claims.length ? (
                           <fieldset className="space-y-2">
                              <legend className="text-muted-foreground mb-2 text-sm">Saved facts stay unconfirmed until you confirm them in the timeline.</legend>
                              {captureForTarget.claims.map((fact, index) => {
                                 const saved = target ? alreadySaved(target.id, fact) : false;
                                 return (
                                    <label key={`${index}-${fact.text}`} className="flex cursor-pointer items-start gap-3 rounded-lg border border-dashed border-border p-3">
                                       <input
                                          type="checkbox"
                                          className="mt-1 size-4 shrink-0"
                                          checked={picked.has(index)}
                                          disabled={saved || !target}
                                          onChange={(event) =>
                                             setPicked((existing) => {
                                                const next = new Set(existing);
                                                if (event.target.checked) next.add(index);
                                                else next.delete(index);
                                                return next;
                                             })
                                          }
                                       />
                                       <span className="min-w-0 flex-1 space-y-1.5">
                                          <span className="block text-body break-words">{fact.text}</span>
                                          <Badge variant="secondary">{CLAIM_KIND_LABEL[fact.kind]}</Badge>
                                          <span className="text-muted-foreground block border-l-2 border-border pl-3 text-sm break-words">“{fact.source_excerpt}”</span>
                                          {saved ? <span className="text-muted-foreground block text-xs">Already saved as a suggestion.</span> : null}
                                       </span>
                                    </label>
                                 );
                              })}
                           </fieldset>
                        ) : (
                           <p className="text-muted-foreground text-sm">No facts could be suggested from this answer.</p>
                        )}
                        {captureForTarget.missing.length ? (
                           <div className="space-y-1">
                              <h5 className="text-sm font-medium">Add what the answer does not say</h5>
                              <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
                                 {captureForTarget.missing.map((item) => (
                                    <li key={item}>{item}</li>
                                 ))}
                              </ul>
                           </div>
                        ) : null}
                        <div className="flex flex-wrap gap-2">
                           {captureForTarget.claims.length ? (
                              <Button type="button" size="sm" disabled={actions.busy || !picked.size || !target} onClick={() => void saveFacts()}>
                                 Save {picked.size || ""} selected as suggestions
                              </Button>
                           ) : null}
                           <Button type="button" size="sm" variant="ghost" onClick={discardCapture}>
                              Discard suggestions
                           </Button>
                        </div>
                        {!target ? <p className="text-muted-foreground text-sm">Create or reactivate an experience before saving facts.</p> : null}
                     </section>
                  ) : null}

                  <div className="flex flex-wrap gap-2 border-t border-border pt-4">
                     <Button type="button" disabled={actions.busy} onClick={() => void suppress(true)}>
                        Done this week
                     </Button>
                     <Button type="button" variant="outline" disabled={actions.busy} onClick={() => void suppress(false)}>
                        Skip this week
                     </Button>
                  </div>
               </div>
            ) : (
               <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-4">
                  <h4 className="font-medium">This week is settled</h4>
                  <p className="text-muted-foreground text-sm">
                     {snoozedUntil ? `The check-in is paused until ${snoozedUntil}.` : "The next weekly prompt will appear when its cycle starts."} Nothing else will be sent or scheduled.
                  </p>
               </div>
            )}
         </section>

         <aside className={`${PANEL} h-fit space-y-4`} aria-labelledby="bv2-checkin-settings">
            <div className="space-y-1">
               <h3 id="bv2-checkin-settings" className="text-sm font-semibold">
                  Schedule
               </h3>
               <p className="text-muted-foreground text-xs">Preference metadata only: cadence, day and activation state.</p>
            </div>
            <Field label="Cadence">
               <select className={SELECT} value={cadenceDraft} onChange={(event) => setCadenceDraft(event.target.value as "off" | "weekly")} disabled={actions.busy}>
                  <option value="weekly">Weekly</option>
                  <option value="off">Off</option>
               </select>
            </Field>
            <Field label="Prompt day" description="Server UTC.">
               <select className={SELECT} value={weekdayDraft} onChange={(event) => setWeekdayDraft(Number(event.target.value))} disabled={actions.busy}>
                  {WEEKDAYS.map((label, index) => (
                     <option key={label} value={index}>
                        {label}
                     </option>
                  ))}
               </select>
            </Field>
            <Button type="button" size="sm" variant="outline" disabled={actions.busy || scheduleUnchanged} onClick={() => void saveSchedule()}>
               Save schedule
            </Button>

            <div className="border-t border-border pt-4">
               {confirmingReset ? (
                  <div className="space-y-2">
                     <p className="text-sm">Remove the check-in preference? Experiences and facts are kept.</p>
                     <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="destructive" disabled={actions.busy} onClick={() => void reset()}>
                           Remove preference
                        </Button>
                        <Button
                           ref={cancelResetButton}
                           type="button"
                           size="sm"
                           variant="outline"
                           disabled={actions.busy}
                           onClick={() => {
                              setConfirmingReset(false);
                              focusSoon(() => resetButton.current);
                           }}
                        >
                           Cancel
                        </Button>
                     </div>
                  </div>
               ) : (
                  <Button
                     ref={resetButton}
                     type="button"
                     size="sm"
                     variant="ghost"
                     disabled={actions.busy}
                     onClick={() => {
                        setConfirmingReset(true);
                        focusSoon(() => cancelResetButton.current);
                     }}
                  >
                     Reset check-in…
                  </Button>
               )}
            </div>
         </aside>
      </div>
   );
}
