"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { aiFailureMessage, type MockDebriefResult } from "@/lib/behavioral-v2/ai";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { Graph, PracticeSession, PracticeTurn, QuestionOption } from "@/lib/behavioral-v2/types";
import { CLAIM_KIND_LABEL, PANEL, SELECT, failureText } from "./ui";
import { VoiceRecorder } from "./VoiceRecorder";
import type { GraphActions } from "./useBehavioralGraph";

type Props = {
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
   questions: readonly QuestionOption[];
   voiceEnabled?: boolean;
   initialSessionId?: string | null;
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
export function PracticeView({ graph, client, actions, questions, voiceEnabled = false, initialSessionId = null }: Props) {
   const [sessions, setSessions] = useState<PracticeSession[] | null>(null);
   const [loadError, setLoadError] = useState<string | null>(null);
   const [selectedId, setSelectedId] = useState<string | null>(initialSessionId);
   const [missionId, setMissionId] = useState("");
   const [mode, setMode] = useState<"text" | "voice">("text");
   const activeMissions = graph.missions.filter((mission) => mission.status === "active");

   useEffect(() => {
      let live = true;
      void client.listPracticeSessions().then((result) => {
         if (!live) return;
         if (result.status === "ok") setSessions(result.data);
         else setLoadError(failureText(result));
      });
      return () => {
         live = false;
      };
   }, [client]);

   const selected = sessions?.find((session) => session.id === selectedId) ?? null;

   useEffect(() => {
      if (sessions && selectedId && !sessions.some((session) => session.id === selectedId)) writeSessionParam(null);
   }, [sessions, selectedId]);

   const selectSession = (id: string | null) => {
      setSelectedId(id);
      writeSessionParam(id);
   };
   const replace = (row: PracticeSession) => setSessions((rows) => rows?.map((session) => (session.id === row.id ? row : session)) ?? [row]);
   const create = async () => {
      const result = await actions.run(() => client.createPracticeSession({ mission_id: missionId || null, mode, turns: [] }), mode === "voice" ? "Voice mock started. No audio has been recorded." : "Text mock started. No audio is involved.");
      if (result.status === "ok") {
         setSessions((rows) => [result.data, ...(rows ?? [])]);
         selectSession(result.data.id);
         setMissionId("");
      }
   };

   if (loadError) return <p role="alert">{loadError}</p>;
   if (!sessions) return <p role="status">Loading text mock sessions…</p>;

   return (
      <div className="space-y-6">
         <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-practice-start">
            <div className="space-y-1">
               <h3 id="bv2-practice-start" className="text-h4 font-semibold">
                  Start a mock session
               </h3>
               <p className="text-muted-foreground text-sm">
                  Answer one prompt at a time. Only the prompt snapshot and answer text you deliberately add are stored; raw audio is never stored. Feedback is generated only when you ask.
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
               <Button type="button" onClick={() => void create()} disabled={actions.busy || sessions.length >= 100}>
                  Start session
               </Button>
            </div>
         </section>

         {selected ? (
            <SessionDetail
               key={selected.id}
               session={selected}
               graph={graph}
               client={client}
               actions={actions}
               questions={questions}
               voiceEnabled={voiceEnabled}
               onSession={replace}
               onBack={() => selectSession(null)}
               onDelete={(row) => {
                  setSessions((rows) => rows?.filter((session) => session.id !== row.id) ?? []);
                  selectSession(null);
               }}
            />
         ) : sessions.length ? (
            <ol className="space-y-3" aria-label="Text mock sessions">
               {sessions.map((session) => (
                  <SessionRow key={session.id} session={session} graph={graph} onOpen={() => selectSession(session.id)} />
               ))}
            </ol>
         ) : (
            <div className={`${PANEL} space-y-2`}>
               <h3 className="text-h4 font-semibold">No mock sessions yet</h3>
               <p className="text-muted-foreground text-sm">Start one above, answer in your own words or—when voice is enabled—record then edit a fake transcript, then ask for a debrief. Facts in the debrief never become confirmed automatically.</p>
            </div>
         )}
      </div>
   );
}

function missionLabel(graph: Graph, id: string | null) {
   const mission = id ? graph.missions.find((row) => row.id === id) : null;
   return mission ? `${mission.company} — ${mission.role}` : "No company plan";
}

function SessionRow({ session, graph, onOpen }: { session: PracticeSession; graph: Graph; onOpen: () => void }) {
   return (
      <li>
         <button type="button" onClick={onOpen} className="hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-xl border border-border bg-card p-4 text-left transition-colors focus-visible:ring-[3px] focus-visible:outline-none">
            <span className="flex flex-wrap items-center justify-between gap-3">
               <span className="min-w-0">
                  <span className="block font-semibold">{session.turns.length ? `${session.turns.length} ${session.turns.length === 1 ? "answer" : "answers"}` : "Not started"}</span>
                  <span className="text-muted-foreground block text-sm">{missionLabel(graph, session.mission_id)}</span>
               </span>
               <span className="flex items-center gap-2">
                  <Badge variant={session.debrief ? "secondary" : "outline"}>{session.debrief ? "Feedback saved" : "No feedback yet"}</Badge>
                  <span className="text-sm font-medium text-primary">Open →</span>
               </span>
            </span>
         </button>
      </li>
   );
}

type StoredAnswerDraft = { prompt: string; answer: string; questionKey: string };

const DRAFT_PREFIX = "interviewnotes.behavioral-v2.practice-draft.v1";

function answerDraftKey(sessionId: string, turnIndex: number) {
   return `${DRAFT_PREFIX}:${sessionId}:${turnIndex}`;
}

function readAnswerDraft(sessionId: string, turnIndex: number): StoredAnswerDraft | null {
   try {
      const raw = window.sessionStorage.getItem(answerDraftKey(sessionId, turnIndex));
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
      const row = parsed as Partial<StoredAnswerDraft>;
      if (typeof row.prompt !== "string" || typeof row.answer !== "string" || typeof row.questionKey !== "string") return null;
      if (row.prompt.length > 10000 || row.answer.length > 10000 || row.questionKey.length > 500) return null;
      return { prompt: row.prompt, answer: row.answer, questionKey: row.questionKey };
   } catch {
      return null;
   }
}

function writeAnswerDraft(sessionId: string, turnIndex: number, draft: StoredAnswerDraft) {
   try {
      const key = answerDraftKey(sessionId, turnIndex);
      if (!draft.prompt && !draft.answer) window.sessionStorage.removeItem(key);
      else window.sessionStorage.setItem(key, JSON.stringify(draft));
   } catch {
      // Storage blocked: the server transcript still protects submitted answers.
   }
}

function clearAnswerDraft(sessionId: string, turnIndex: number) {
   try {
      window.sessionStorage.removeItem(answerDraftKey(sessionId, turnIndex));
   } catch {
      // Storage blocked.
   }
}

function clearAnswerDrafts(sessionId: string) {
   clearPracticeAnswerDrafts(`${DRAFT_PREFIX}:${sessionId}:`);
}

/** Clears unsubmitted answer drafts, or only one session's drafts when given its exact key prefix. */
export function clearPracticeAnswerDrafts(prefix = `${DRAFT_PREFIX}:`) {
   try {
      for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
         const key = window.sessionStorage.key(index);
         if (key?.startsWith(prefix)) window.sessionStorage.removeItem(key);
      }
   } catch {
      // Storage blocked.
   }
}

function sameTurn(left: PracticeTurn, right: PracticeTurn) {
   return left.prompt_snapshot === right.prompt_snapshot && left.transcript === right.transcript && (left.content_id ?? null) === (right.content_id ?? null) && (left.question_id ?? null) === (right.question_id ?? null);
}

function SessionDetail({
   session,
   graph,
   client,
   actions,
   questions,
   voiceEnabled,
   onSession,
   onBack,
   onDelete,
}: {
   session: PracticeSession;
   graph: Graph;
   client: BehavioralClient;
   actions: GraphActions;
   questions: readonly QuestionOption[];
   voiceEnabled: boolean;
   onSession: (row: PracticeSession) => void;
   onBack: () => void;
   onDelete: (row: PracticeSession) => void;
}) {
   const [storedDraft] = useState(() => readAnswerDraft(session.id, session.turns.length));
   const [questionKey, setQuestionKey] = useState(storedDraft?.questionKey ?? "custom");
   const [prompt, setPrompt] = useState(storedDraft?.prompt ?? "");
   const [answer, setAnswer] = useState(storedDraft?.answer ?? "");
   const [draft, setDraft] = useState<MockDebriefResult | null>(null);
   const [aiError, setAiError] = useState<string | null>(null);
   const [aiPending, setAiPending] = useState(false);
   const [experienceId, setExperienceId] = useState("");
   const [confirmDelete, setConfirmDelete] = useState(false);
   const selectedQuestion = useMemo(() => questions.find((q) => `${q.content_id}/${q.question_id}` === questionKey) ?? null, [questions, questionKey]);
   const draftSaved = Boolean(draft && session.debrief && JSON.stringify(session.debrief.strengths) === JSON.stringify(draft.strengths) && JSON.stringify(session.debrief.missing) === JSON.stringify(draft.missing));
   const canAdd = prompt.trim().length > 0 && answer.trim().length > 0 && session.turns.length < MAX_TURNS && !actions.busy && !aiPending;
   const experiences = graph.experiences.filter((experience) => experience.status === "active");

   const factAlreadySaved = (fact: MockDebriefResult["suggested_claims"][number]) =>
      Boolean(
         experienceId &&
            graph.claims.some(
               (claim) =>
                  claim.experience_id === experienceId &&
                  claim.provenance === "debrief" &&
                  claim.kind === fact.kind &&
                  claim.text === fact.text &&
                  (claim.source_excerpt ?? null) === (fact.source_excerpt ?? null),
            ),
      );

   useEffect(() => {
      writeAnswerDraft(session.id, session.turns.length, { prompt, answer, questionKey });
   }, [session.id, session.turns.length, prompt, answer, questionKey]);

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
      try {
         const result = await client.ai.mockDebrief({ turns: session.turns });
         if (result.status === "ok") {
            setDraft(result.data);
         } else setAiError(result.status === "unauthenticated" ? "Your session has ended. Sign in again, then try again. Nothing was saved." : aiFailureMessage(result.code, "debrief", result.info));
      } finally {
         setAiPending(false);
      }
   };

   const saveFeedback = async () => {
      if (!draft) return;
      const result = await actions.run(
         () => client.updatePracticeSession(session.id, { expected_version: session.version, debrief: { strengths: draft.strengths, missing: draft.missing } }),
         "Feedback saved with the session. Suggested facts were not saved with it.",
      );
      await reloadAfterConflict(result);
      if (result.status === "ok") onSession(result.data);
   };

   const saveFact = async (index: number) => {
      const fact = draft?.suggested_claims[index];
      if (!fact || !experienceId) return;
      await actions.run(
         () => client.addClaim(experienceId, { kind: fact.kind, text: fact.text, source_excerpt: fact.source_excerpt, provenance: "debrief" }),
         "Fact saved as a suggestion. Confirm or reject it in the timeline.",
      );
   };

   const remove = async () => {
      const result = await actions.run(() => client.deletePracticeSession(session.id), "Text mock session deleted.");
      if (result.status === "ok") {
         clearAnswerDrafts(session.id);
         onDelete(session);
      }
   };

   return (
      <div className="space-y-6">
         <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-practice-detail">
            <div className="flex flex-wrap items-start justify-between gap-3">
               <div className="space-y-1">
                  <h3 id="bv2-practice-detail" className="text-h4 font-semibold">
                     {session.mode === "voice" ? "Voice mock session" : "Text mock session"}
                  </h3>
                  <p className="text-muted-foreground text-sm">{missionLabel(graph, session.mission_id)}</p>
               </div>
               <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={onBack}>
                     All sessions
                  </Button>
                  {confirmDelete ? (
                     <>
                        <Button type="button" variant="destructive" size="sm" disabled={actions.busy} onClick={() => void remove()}>
                           Delete session
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                           Cancel
                        </Button>
                     </>
                  ) : (
                     <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(true)}>
                        Delete…
                     </Button>
                  )}
               </div>
            </div>
            {session.turns.length ? (
               <ol className="space-y-3" aria-label="Transcript">
                  {session.turns.map((turn, index) => (
                     <li key={index} className="rounded-xl border border-border p-3">
                        <p className="text-sm font-medium">Prompt {index + 1}: {turn.prompt_snapshot}</p>
                        <p className="mt-2 whitespace-pre-wrap text-sm">{turn.transcript}</p>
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
                  <VoiceRecorder client={client} sessionId={session.id} disabled={actions.busy || aiPending} onTranscript={(transcript) => setAnswer((current) => (current ? `${current}\n\n${transcript}` : transcript))} />
               ) : null}
               <Field label="Your answer" description="Up to 10,000 characters. Type directly, or edit a fake voice transcript before adding it. Once added, this turn is append-only." required>
                  <Textarea rows={7} maxLength={10000} value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Answer in your own words" />
               </Field>
               <Button type="button" disabled={!canAdd} onClick={() => void append()}>
                  Add answer
               </Button>
            </section>
         ) : (
            <div className="space-y-3">
               <p className="text-muted-foreground text-sm">This session has the maximum of {MAX_TURNS} answers.</p>
               {session.mode === "voice" && voiceEnabled ? <VoiceRecorder client={client} sessionId={session.id} disabled={actions.busy || aiPending} recordingEnabled={false} /> : null}
            </div>
         )}

         <section className={`${PANEL} space-y-4`} aria-labelledby="bv2-debrief">
            <div className="flex flex-wrap items-start justify-between gap-3">
               <div className="space-y-1">
                  <h3 id="bv2-debrief" className="text-h4 font-semibold">Debrief</h3>
                  <p className="text-muted-foreground text-sm">The AI action reads only these transcripts in this request. It saves nothing by itself.</p>
               </div>
               <Button type="button" variant="outline" size="sm" disabled={!session.turns.length || aiPending || actions.busy} onClick={() => void debrief()}>
                  {aiPending ? "Writing…" : draft || session.debrief ? "Refresh feedback" : "Get feedback"}
               </Button>
            </div>
            {aiError ? <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">{aiError}</p> : null}
            {session.debrief ? <Feedback strengths={session.debrief.strengths} missing={session.debrief.missing} title="Saved feedback" /> : null}
            {draft ? (
               <div className="space-y-4 rounded-xl border border-border p-3">
                  <Feedback strengths={draft.strengths} missing={draft.missing} title="Generated feedback" />
                  <div className="flex flex-wrap items-center gap-2">
                     {draftSaved ? (
                        <span className="text-muted-foreground text-xs">This generated feedback matches the saved feedback above.</span>
                     ) : (
                        <>
                           <Button type="button" size="sm" disabled={actions.busy} onClick={() => void saveFeedback()}>
                              Save this feedback
                           </Button>
                           <span className="text-muted-foreground text-xs">Only these two feedback lists are stored in the session.</span>
                        </>
                     )}
                  </div>
                  <div className="space-y-3 border-t border-border pt-3">
                     <h4 className="font-semibold">Suggested facts</h4>
                     <p className="text-muted-foreground text-sm">Choose an experience, then save only the facts you recognize. They enter the timeline as suggestions, never as confirmed facts.</p>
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
                                 <span className="min-w-0 flex-1 text-sm">{fact.text}</span>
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
         </section>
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
