"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { aiFailureMessage, type MockDebriefResult } from "@/lib/behavioral-v2/ai";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { Graph, PracticeSession, PracticeTurn, QuestionOption } from "@/lib/behavioral-v2/types";
import { cn } from "@/lib/utils";
import { CLAIM_KIND_LABEL, FOCUS_VISIBLE_RING, PANEL, SELECT, failureText, focusSoon } from "./ui";
import { consentOutcomeMessage, useBehavioralConsent } from "./BehavioralConsentContext";
import { PremiumBadge, PremiumLockedPanel, PricingLink } from "./PremiumGate";
import { VoiceRecorder } from "./VoiceRecorder";
import { clearAnswerDraft, clearAnswerDrafts, readAnswerDraft, writeAnswerDraft } from "./practiceDrafts";
import type { GraphActions } from "./useBehavioralGraph";

type Props = {
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
   questions: readonly QuestionOption[];
   voiceEnabled?: boolean;
   initialSessionId?: string | null;
   onUnsavedSuggestionsChange: (unsaved: boolean) => void;
   confirmLeaveSession: () => boolean;
   onReviewFacts: (experienceId: string) => void;
   onReviewEvidence: () => void;
   onRehearse?: () => void;
};

const MAX_TURNS = 10;
const SESSION_PARAM = "practice_session";

function writeSessionParam(id: string | null) {
   const url = new URL(window.location.href);
   if (id) url.searchParams.set(SESSION_PARAM, id);
   else url.searchParams.delete(SESSION_PARAM);
   window.history.replaceState(window.history.state, "", url);
}

/** Mock practice: transcript text only, explicit feedback generation, and fact post-back only as suggestions. */
export function PracticeView({ graph, client, actions, questions, voiceEnabled = false, initialSessionId = null, onUnsavedSuggestionsChange, confirmLeaveSession, onReviewFacts, onReviewEvidence, onRehearse }: Props) {
   const [sessions, setSessions] = useState<PracticeSession[] | null>(null);
   const [locked, setLocked] = useState(false);
   const [loadError, setLoadError] = useState<string | null>(null);
   const [selectedId, setSelectedId] = useState<string | null>(() => (typeof window === "undefined" ? initialSessionId ?? null : new URLSearchParams(window.location.search).get(SESSION_PARAM)));
   const [missionId, setMissionId] = useState("");
   const [mode, setMode] = useState<"text" | "voice">("text");
   const startHeading = useRef<HTMLHeadingElement>(null);
   const activeMissions = graph.missions.filter((mission) => mission.status === "active");

   useEffect(() => {
      let live = true;
      void client.listPracticeSessions().then((result) => {
         if (!live) return;
         if (result.status === "ok") {
            setSessions(result.data);
            setLocked(false);
            setLoadError(null);
         } else if (result.status === "entitlement") {
            setSessions(null);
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

   useEffect(() => {
      if (sessions && selectedId && !sessions.some((session) => session.id === selectedId)) writeSessionParam(null);
   }, [sessions, selectedId]);

   const selected = sessions?.find((session) => session.id === selectedId) ?? null;
   const selectSession = (id: string | null) => {
      setSelectedId(id);
      writeSessionParam(id);
   };
   const replace = (row: PracticeSession) => setSessions((rows) => rows?.map((session) => (session.id === row.id ? row : session)) ?? [row]);
   const create = async () => {
      const result = await actions.run(
         () => client.createPracticeSession({ mission_id: missionId || null, mode: voiceEnabled ? mode : "text", turns: [] }),
         voiceEnabled
            ? mode === "voice"
               ? "Voice mock started. No audio has been recorded."
               : "Text mock started. No audio is involved."
            : "Text mock started.",
      );
      if (result.status === "ok") {
         setSessions((rows) => [result.data, ...(rows ?? [])]);
         selectSession(result.data.id);
         setMissionId("");
      }
   };

   if (locked) {
      return (
         <PremiumLockedPanel
            title="Text mock practice"
            description="Starting text mock sessions and requesting AI debriefs require Premium. You can prepare manually with your timeline, story map, and Evidence Grid on Free. Privacy export and deletion remain available."
         />
      );
   }
   if (loadError) return <p role="alert">{loadError}</p>;
   if (!sessions) return <p role="status">Loading text mock sessions…</p>;

   const history = (follow: (navigate: () => void) => void) => (
      <section aria-labelledby="bv2-history" className={cn("min-w-0 space-y-2 lg:col-start-1 lg:row-start-1", selected && "hidden lg:block")}>
         <div className="flex flex-wrap items-center gap-2">
            <h3 id="bv2-history" className="text-sm font-semibold">Text mock sessions</h3>
            <PremiumBadge compact />
         </div>
         {sessions.length ? (
            <ol className="max-h-80 space-y-1 overflow-y-auto p-1" aria-label="Text mock sessions">
               {sessions.map((session) => (
                  <SessionRow key={session.id} session={session} graph={graph} current={session.id === selectedId} onOpen={() => follow(() => selectSession(session.id))} />
               ))}
            </ol>
         ) : <p className="text-sm text-muted-foreground">No mock sessions yet</p>}
      </section>
   );

   if (!selected) return (
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(12rem,1fr)_minmax(0,4fr)]">
         <section className={`${PANEL} space-y-4 lg:col-start-2 lg:row-start-1`} aria-labelledby="bv2-practice-start">
            <div className="space-y-1">
               <div className="flex flex-wrap items-center gap-2">
                  <h3 id="bv2-practice-start" ref={startHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>
                     Start a mock session
                  </h3>
                  <PremiumBadge />
               </div>
               <p className="text-muted-foreground text-sm">
                  Answer one prompt at a time. Feedback is generated only when you ask. Text mock practice and AI debriefs require Premium; privacy export and deletion stay available on Free.
               </p>
            </div>
            <div className={`grid gap-3 sm:items-end ${voiceEnabled ? "sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]" : "sm:grid-cols-[minmax(0,1fr)_auto]"}`}>
               <Field label="Company plan" description="Optional. The transcript remains if that plan is later deleted.">
                  <select className={SELECT} value={missionId} onChange={(event) => setMissionId(event.target.value)}>
                     <option value="">No company plan</option>
                     {activeMissions.map((mission) => (
                        <option key={mission.id} value={mission.id}>
                           {mission.company} — {mission.role}
                        </option>
                     ))}
                  </select>
               </Field>
               {voiceEnabled ? (
                  <Field label="Answer mode" description="Voice uses a separate consent and the local fake; typed fallback always remains available.">
                     <select className={SELECT} value={mode} onChange={(event) => setMode(event.target.value === "voice" ? "voice" : "text")}>
                        <option value="text">Text only</option>
                        <option value="voice">Voice with text fallback</option>
                     </select>
                  </Field>
               ) : null}
               <Button type="button" variant="outline" onClick={() => void create()} disabled={actions.busy || sessions.length >= 100}>
                  Start session
               </Button>
            </div>
         </section>
         {history((navigate) => navigate())}
      </div>
   );

   return (
            <SessionDetail
               key={selected.id}
               session={selected}
               graph={graph}
               client={client}
               actions={actions}
               questions={questions}
               voiceEnabled={voiceEnabled}
               onUnsavedSuggestionsChange={onUnsavedSuggestionsChange}
               confirmLeaveSession={confirmLeaveSession}
               onReviewFacts={onReviewFacts}
               onReviewEvidence={onReviewEvidence}
               onRehearse={onRehearse}
               renderHistory={history}
               onSession={replace}
               onBack={() => selectSession(null)}
               onDelete={(row) => {
                  setSessions((rows) => rows?.filter((session) => session.id !== row.id) ?? []);
                  selectSession(null);
               }}
               deleteFocus={startHeading}
            />
   );
}

function sameTurn(left: PracticeTurn, right: PracticeTurn) {
   return left.prompt_snapshot === right.prompt_snapshot && left.transcript === right.transcript && (left.content_id ?? null) === (right.content_id ?? null) && (left.question_id ?? null) === (right.question_id ?? null);
}

function missionLabel(graph: Graph, id: string | null) {
   const mission = id ? graph.missions.find((row) => row.id === id) : null;
   return mission ? `${mission.company} — ${mission.role}` : "No company plan";
}

function SessionRow({ session, graph, current, onOpen }: { session: PracticeSession; graph: Graph; current: boolean; onOpen: () => void }) {
   return (
      <li>
         <button type="button" aria-current={current ? "true" : undefined} onClick={current ? undefined : onOpen} className={cn("hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-ring/50 min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-left text-sm focus-visible:ring-[3px] focus-visible:outline-none", current && "border-primary bg-accent/60")}>
            <span className="flex flex-wrap items-center justify-between gap-1">
               <span className="min-w-0">
                  <span className="block font-semibold">{session.turns.length ? `${session.turns.length} ${session.turns.length === 1 ? "answer" : "answers"}` : "Not started"}</span>
                  <span className="text-muted-foreground block text-xs wrap-anywhere">{missionLabel(graph, session.mission_id)}</span>
               </span>
               <span className="flex items-center gap-2">
                  <Badge variant={session.debrief ? "secondary" : "outline"}>{session.debrief ? "Feedback saved" : "No feedback yet"}</Badge>
                  {current ? null : <span className="text-xs font-medium text-[var(--primary-text)]">Resume</span>}
               </span>
            </span>
         </button>
      </li>
   );
}

function SessionDetail({
   session,
   graph,
   client,
   actions,
   questions,
   voiceEnabled,
   onUnsavedSuggestionsChange,
   confirmLeaveSession,
   onReviewFacts,
   onReviewEvidence,
   onRehearse,
   renderHistory,
   onSession,
   onBack,
   onDelete,
   deleteFocus,
}: {
   session: PracticeSession;
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
   questions: readonly QuestionOption[];
   voiceEnabled: boolean;
   onUnsavedSuggestionsChange: Props["onUnsavedSuggestionsChange"];
   confirmLeaveSession: Props["confirmLeaveSession"];
   onReviewFacts: Props["onReviewFacts"];
   onReviewEvidence: Props["onReviewEvidence"];
   onRehearse: Props["onRehearse"];
   renderHistory: (navigate: (action: () => void) => void) => ReactNode;
   onSession: (row: PracticeSession) => void;
   onBack: () => void;
   onDelete: (row: PracticeSession) => void;
   deleteFocus: { current: HTMLElement | null };
}) {
   const [storedDraft] = useState(() => (session.mode === "text" ? readAnswerDraft(session.id, session.turns.length) : null));
   const [questionKey, setQuestionKey] = useState(storedDraft?.questionKey ?? "custom");
   const [prompt, setPrompt] = useState(storedDraft?.prompt ?? "");
   const [answer, setAnswer] = useState(storedDraft?.answer ?? "");
   const consent = useBehavioralConsent();
   const [draft, setDraft] = useState<MockDebriefResult | null>(null);
   const [aiError, setAiError] = useState<{ message: string; entitlement?: boolean } | null>(null);
   const [aiPending, setAiPending] = useState(false);
   const [experienceId, setExperienceId] = useState("");
   const [confirmDelete, setConfirmDelete] = useState(false);
   const deleteButton = useRef<HTMLButtonElement>(null);
   const cancelDeleteButton = useRef<HTMLButtonElement>(null);
   const sessionHeading = useRef<HTMLHeadingElement>(null);
   const selectedQuestion = useMemo(() => questions.find((q) => `${q.content_id}/${q.question_id}` === questionKey) ?? null, [questions, questionKey]);
   const draftSaved = Boolean(draft && session.debrief && JSON.stringify(session.debrief.strengths) === JSON.stringify(draft.strengths) && JSON.stringify(session.debrief.missing) === JSON.stringify(draft.missing));
   const debriefCurrent = session.debrief?.turns_covered === session.turns.length;
   const canAdd = prompt.trim().length > 0 && answer.trim().length > 0 && session.turns.length < MAX_TURNS && !actions.busy && !aiPending;
   const experiences = graph.experiences.filter((experience) => experience.status === "active");

   const factAlreadySaved = (fact: MockDebriefResult["suggested_claims"][number]) =>
      graph.claims.some(
         (claim) =>
            claim.experience_id === experienceId &&
            claim.provenance === "debrief" &&
            claim.kind === fact.kind &&
            claim.text === fact.text &&
            (claim.source_excerpt ?? null) === (fact.source_excerpt ?? null),
      );

   const hasUnsavedSuggestions = draft?.suggested_claims.some((fact) => !factAlreadySaved(fact)) ?? false;
   useLayoutEffect(() => {
      onUnsavedSuggestionsChange(hasUnsavedSuggestions);
      return () => onUnsavedSuggestionsChange(false);
   }, [hasUnsavedSuggestions, onUnsavedSuggestionsChange]);

   const leaveSession = (navigate: () => void) => {
      if (confirmLeaveSession()) navigate();
   };

   useEffect(() => {
      if (session.mode !== "text") return;
      writeAnswerDraft(session.id, session.turns.length, { prompt, answer, questionKey });
   }, [session.id, session.mode, session.turns.length, prompt, answer, questionKey]);

   const chooseQuestion = (value: string) => {
      setQuestionKey(value);
      const question = questions.find((q) => `${q.content_id}/${q.question_id}` === value);
      if (question) setPrompt(question.snapshot);
   };

   const clearStoredAnswer = (turnIndex: number) => {
      clearAnswerDraft(session.id, turnIndex);
      setAnswer("");
      setPrompt("");
      setQuestionKey("custom");
   };

   const reloadAfterConflict = async (result: { status: string }, attemptedTurn?: PracticeTurn) => {
      if (result.status !== "conflict") return;
      const fresh = await client.getPracticeSession(session.id);
      if (fresh.status === "ok") {
         const alreadyStored =
            attemptedTurn &&
            fresh.data.turns.length === session.turns.length + 1 &&
            sameTurn(fresh.data.turns[fresh.data.turns.length - 1], attemptedTurn);
         onSession(fresh.data);
         setDraft(null);
         if (alreadyStored) clearStoredAnswer(session.turns.length);
      }
   };

   const append = async () => {
      if (!canAdd) return;
      const turn: PracticeTurn = {
         ...(selectedQuestion ? { content_id: selectedQuestion.content_id, question_id: selectedQuestion.question_id } : {}),
         prompt_snapshot: prompt.trim(),
         transcript: answer.trim(),
      };
      const result = await actions.run(() => client.updatePracticeSession(session.id, { expected_version: session.version, turn }), "Answer added to the transcript.");
      await reloadAfterConflict(result, turn);
      if (result.status === "ok") {
         onSession(result.data);
         clearStoredAnswer(session.turns.length);
         setDraft(null);
      }
   };

   const debrief = async () => {
      if (!session.turns.length || aiPending || actions.busy) return;
      setAiPending(true);
      setAiError(null);
      const replayed = session.debrief?.turns_covered === session.turns.length;
      try {
         const outcome = await consent.ask();
         if (outcome !== "granted") {
            setAiError({ message: consentOutcomeMessage(outcome) });
            return;
         }
         let result = await client.ai.mockDebrief({ turns: session.turns, session_id: session.id });
         if (result.status === "failed" && result.code === "ai_consent_required" && consent.active) {
            const again = await consent.ask();
            if (again !== "granted") {
               setAiError({ message: consentOutcomeMessage(again) });
               return;
            }
            result = await client.ai.mockDebrief({ turns: session.turns, session_id: session.id });
         }
         if (result.status === "ok") {
            const fresh = await client.getPracticeSession(session.id);
            if (fresh.status === "ok") {
               onSession(fresh.data);
               const sameTranscript = fresh.data.turns.length === session.turns.length && fresh.data.turns.every((turn, index) => sameTurn(turn, session.turns[index]));
               if (sameTranscript) setDraft(replayed ? null : result.data);
               else {
                  setDraft(null);
                  setAiError({ message: "This session changed while feedback was written, so that feedback was discarded. Review the transcript, then ask again." });
               }
            } else {
               setDraft(result.data);
            }
         } else {
            const message =
               result.status === "failed" && result.code === "not_found"
                  ? "This practice session was deleted before the feedback could be kept. No feedback was added back."
                  : result.status === "failed" && result.code === "version_conflict"
                    ? "This session changed while feedback was written, so that feedback was discarded. Review the transcript, then ask again."
                    : result.status === "unauthenticated"
                      ? "Your session has ended. Sign in again, then try again. Nothing was saved."
                      : aiFailureMessage(result.status === "failed" ? result.code : null, "debrief", result.status === "failed" ? result.info : undefined);
            setAiError({ message, entitlement: result.status === "failed" && result.code === "ai_not_entitled" });
         }
      } finally {
         setAiPending(false);
      }
   };

   const saveFact = async (index: number) => {
      const fact = draft?.suggested_claims[index];
      if (!fact || !experienceId) return;
      await actions.run(
         () => client.addClaim(experienceId, { kind: fact.kind, text: fact.text, source_excerpt: fact.source_excerpt, provenance: "debrief", attestation: fact.attestation }),
         "Fact saved as a suggestion. Confirm or reject it in the timeline.",
      );
   };

   const remove = async () => {
      const result = await actions.run(() => client.deletePracticeSession(session.id), "Text mock session deleted.");
      if (result.status === "ok") {
         clearAnswerDrafts(session.id);
         onDelete(session);
         focusSoon(() => deleteFocus.current);
      }
   };

   return (
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(12rem,1fr)_minmax(0,4fr)]">
         {renderHistory(leaveSession)}
         <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
         <div className="min-w-0 space-y-4">
         <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-practice-detail">
            <div className="flex flex-wrap items-start justify-between gap-3">
               <div className="space-y-1">
                  <h3 id="bv2-practice-detail" ref={sessionHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>
                     {session.mode === "voice" ? (voiceEnabled ? "Voice mock session" : "Saved practice transcript") : "Text mock session"}
                  </h3>
                  <p className="text-muted-foreground text-sm">{missionLabel(graph, session.mission_id)}</p>
               </div>
               <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => leaveSession(onBack)}>
                     All sessions
                  </Button>
                  {confirmDelete ? (
                     <>
                        <Button type="button" variant="destructive" size="sm" disabled={actions.busy} onClick={() => void remove()}>
                           Delete session
                        </Button>
                        <Button
                           ref={cancelDeleteButton}
                           type="button"
                           variant="ghost"
                           size="sm"
                           onClick={() => {
                              setConfirmDelete(false);
                              focusSoon(() => deleteButton.current);
                           }}
                        >
                           Cancel
                        </Button>
                     </>
                  ) : (
                     <Button
                        ref={deleteButton}
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                           setConfirmDelete(true);
                           focusSoon(() => cancelDeleteButton.current);
                        }}
                     >
                        Delete…
                     </Button>
                  )}
               </div>
            </div>
            {session.turns.length ? (
               <ol className="space-y-3" aria-label="Transcript">
                  {session.turns.map((turn, index) => (
                     <li key={index} className="rounded-xl border border-border p-3">
                        <p className="text-sm font-medium wrap-anywhere">Prompt {index + 1}: {turn.prompt_snapshot}</p>
                        <p className="mt-3 border-l-2 border-primary/30 pl-3 text-sm wrap-anywhere whitespace-pre-wrap">{turn.transcript}</p>
                     </li>
                  ))}
               </ol>
            ) : (
               <p className="text-muted-foreground text-sm">No answers yet. Choose a catalog prompt or write your own.</p>
            )}
         </section>

         {session.turns.length < MAX_TURNS ? (
            <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-next-answer">
               <h3 id="bv2-next-answer" className="text-h4 font-semibold">Add the next answer</h3>
               <Field label="Prompt source" description="A catalog prompt stores its question identity; a custom prompt stores only the text shown here.">
                  <select className={SELECT} value={questionKey} onChange={(event) => chooseQuestion(event.target.value)}>
                     <option value="custom">Custom prompt</option>
                     {questions.map((question) => (
                        <option key={`${question.content_id}/${question.question_id}`} value={`${question.content_id}/${question.question_id}`}>
                           {question.snapshot}
                        </option>
                     ))}
                  </select>
               </Field>
               <Field label="Prompt shown to you" required>
                  <Textarea
                     rows={3}
                     maxLength={2000}
                     value={prompt}
                     onChange={(event) => {
                        setPrompt(event.target.value);
                        if (selectedQuestion && event.target.value !== selectedQuestion.snapshot) setQuestionKey("custom");
                     }}
                     placeholder="Write or choose the interview prompt"
                  />
               </Field>
               {session.mode === "voice" && voiceEnabled ? (
                  <VoiceRecorder client={client} sessionId={session.id} disabled={actions.busy || aiPending} fallbackFocus={sessionHeading} onTranscript={(transcript) => setAnswer((current) => (current ? `${current}\n\n${transcript}` : transcript))} />
               ) : null}
               <Field
                  label="Your answer"
                  description={
                     session.mode === "voice" && voiceEnabled
                        ? "Up to 10,000 characters. Type directly, or edit a fake voice transcript before adding it. Once added, this turn is append-only."
                        : "Up to 10,000 characters. Once added, this turn is append-only."
                  }
                  required
               >
                  <Textarea rows={7} maxLength={10000} value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Answer in your own words" />
               </Field>
               <Button type="button" disabled={!canAdd} onClick={() => void append()}>
                  Add answer
               </Button>
            </section>
         ) : (
            <div className="space-y-3">
               <p className="text-muted-foreground text-sm">This session has the maximum of {MAX_TURNS} answers.</p>
               {session.mode === "voice" && voiceEnabled ? <VoiceRecorder client={client} sessionId={session.id} disabled={actions.busy || aiPending} fallbackFocus={sessionHeading} recordingEnabled={false} /> : null}
            </div>
         )}

         </div>
         <section className={`${PANEL} min-w-0 space-y-4`} aria-labelledby="bv2-debrief">
            <div className="space-y-3">
               <div className="flex flex-wrap items-center gap-2">
                  <h3 id="bv2-debrief" className="text-h4 font-semibold">Debrief</h3>
                  <PremiumBadge compact />
               </div>
               <div className="space-y-2 border-y border-border py-3 text-sm">
                  <h4 className="font-medium">What feedback uses</h4>
                  <p className="text-muted-foreground">Only the submitted prompt and answer text in this session’s transcript. Unsaved answers and facts from your timeline or story map are not sent.</p>
                  {session.turns.length ? (
                     <ol className="space-y-1 text-muted-foreground">
                        {session.turns.map((turn, index) => <li key={index} className="wrap-anywhere">{index + 1}. {turn.prompt_snapshot}</li>)}
                     </ol>
                  ) : null}
               </div>
               <p className="text-sm text-muted-foreground">Feedback is saved with this session. Suggested facts are not stored with it, and replaying saved feedback does not recreate them.</p>
               <Button type="button" variant="outline" size="sm" disabled={!session.turns.length || debriefCurrent || aiPending || actions.busy} onClick={() => void debrief()}>
                  {aiPending ? "Writing…" : debriefCurrent ? "Feedback up to date" : draft || session.debrief ? "Refresh feedback" : "Get feedback"}
               </Button>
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
            {session.debrief ? <Feedback strengths={session.debrief.strengths} missing={session.debrief.missing} title="Saved feedback" /> : null}
            {draft ? (
               <div className="space-y-4 rounded-xl border border-border p-3">
                  <Feedback strengths={draft.strengths} missing={draft.missing} title="Generated feedback" />
                  <div className="flex flex-wrap items-center gap-2">
                     <span className="text-muted-foreground text-xs">
                        {draftSaved ? "This generated feedback matches the saved feedback above." : "Only these two feedback lists are stored in the session."}
                     </span>
                  </div>
                  <div className="space-y-3 border-t border-border pt-3">
                     <h4 className="font-semibold">Suggested facts</h4>
                     <p className="text-muted-foreground text-sm">These suggestions come from your answers, not from confirmed evidence. Choose an experience and save only what you recognize.</p>
                     <Field label="Experience for saved facts">
                        <select className={SELECT} value={experienceId} onChange={(event) => setExperienceId(event.target.value)}>
                           <option value="">Choose an experience</option>
                           {experiences.map((experience) => (
                              <option key={experience.id} value={experience.id}>{experience.title}</option>
                           ))}
                        </select>
                     </Field>
                     {draft.suggested_claims.length ? (
                        <ul className="space-y-2">
                           {draft.suggested_claims.map((fact, index) => (
                              <li key={index} className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:gap-3">
                                 <Badge variant="outline">{CLAIM_KIND_LABEL[fact.kind]}</Badge>
                                 <div className="min-w-0 flex-1 space-y-1 text-sm wrap-anywhere">
                                    <p>{fact.text}</p>
                                    {fact.source_excerpt && fact.source_excerpt !== fact.text ? <p className="text-xs text-muted-foreground">From your answer: “{fact.source_excerpt}”</p> : null}
                                 </div>
                                 <Button type="button" size="sm" variant="outline" className="self-start sm:self-auto" disabled={!experienceId || actions.busy || factAlreadySaved(fact)} onClick={() => void saveFact(index)}>
                                    {factAlreadySaved(fact) ? "Saved" : "Save as suggestion"}
                                 </Button>
                              </li>
                           ))}
                        </ul>
                     ) : (
                        <p className="text-muted-foreground text-sm">No fact was extractable from the transcript.</p>
                     )}
                  </div>
               </div>
            ) : null}
            {session.debrief || draft ? (
               <div className="space-y-2 border-t border-border pt-3">
                  <h4 className="font-medium">After the debrief</h4>
                  <div className="flex flex-wrap gap-2">
                     <Button size="sm" variant="outline" onClick={() => onReviewFacts(experienceId)}>Review facts in timeline</Button>
                     <Button size="sm" variant="outline" onClick={onReviewEvidence}>Check Evidence Grid</Button>
                     {onRehearse ? <Button size="sm" variant="outline" onClick={onRehearse}>Open recall and rehearsal</Button> : null}
                  </div>
               </div>
            ) : null}
         </section>
         </div>
      </div>
   );
}

function Feedback({ strengths, missing, title }: { strengths: string[]; missing: string[]; title: string }) {
   return (
      <div className="space-y-3">
         <h4 className="font-semibold">{title}</h4>
         <div className="grid gap-3 md:grid-cols-2">
            <FeedbackList title="What worked" rows={strengths} />
            <FeedbackList title="What is missing" rows={missing} />
         </div>
      </div>
   );
}

function FeedbackList({ title, rows }: { title: string; rows: string[] }) {
   return (
      <div className="rounded-xl border border-border p-3">
         <h5 className="text-sm font-semibold">{title}</h5>
         {rows.length ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
               {rows.map((row, index) => <li key={index}>{row}</li>)}
            </ul>
         ) : (
            <p className="text-muted-foreground mt-2 text-sm">—</p>
         )}
      </div>
   );
}
