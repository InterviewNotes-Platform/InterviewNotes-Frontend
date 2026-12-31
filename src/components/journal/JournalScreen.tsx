"use client";

/**
 * The interview journal and conversation plans screen — approved layout B, under Practice, behind the
 * journal-communication flag. The arrangement: a strip on top naming the one thing to do now, the list
 * on the left, the open item on the right, saving as you type. Warm brown marks an interview that
 * happened, muted blue a conversation ahead.
 *
 * The design's fixed rules this screen keeps:
 * - a saved entry is never removed by opening something else — everything saves as typed, and switching
 *   items flushes first;
 * - the phone's "Write it" opens the plan and its first unwritten field every time, including after a
 *   trip back to the list;
 * - the journal-full notice follows the real count (200 entries, 100 plans), never a guess;
 * - search and sorting are browser-side; "Copy as text" is client-only; nothing goes to browser storage
 *   or the address bar.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import type { ConversationPlan, InterviewJournalEntry, JournalStage, PlanKind } from "@/lib/preparation/types";
import { JOURNAL_STAGES, PLAN_KINDS } from "@/lib/preparation/types";
import { SignInState, useSigninIdentity } from "@/components/preparation/reads";
import { KIND_WORDS, STAGE_WORDS, PLAN_PARTS, JOURNAL_ENTRY_LIMIT, CONVERSATION_PLAN_LIMIT } from "./copy";
import { entryFactLine, entryMatches, planFactLine, planMatches, sortEntries, sortPlans, longDate, daysUntil, untilWords } from "./shared";
import { EntryEditor } from "./EntryEditor";
import { PlanEditor } from "./PlanEditor";

type Selection = { kind: "entry"; id: string } | { kind: "plan"; id: string } | null;

type Loaded = { entries: InterviewJournalEntry[]; entriesTotal: number; plans: ConversationPlan[]; plansTotal: number };

export function JournalScreen({ repository: injected }: { repository?: PreparationRepository }) {
   const repository = injected ?? preparationRepository();
   const { signin, userId } = useSigninIdentity();

   if (!repository) {
      return <p className="mt-8 text-body text-muted-foreground">The journal is not available right now.</p>;
   }
   if (signin === "signed-out") {
      return <SignInState path="/practice/journal" holds="Your interview journal and conversation plans live here — private to you." />;
   }
   if (signin !== "signed-in") {
      return <p className="mt-8 text-body text-muted-foreground">Opening your journal…</p>;
   }
   /* The workspace remounts when the signed-in identity changes: an account switch in another tab can never
      show the previous account's rows, because nothing of the previous account survives the remount. */
   return <JournalWorkspace key={userId ?? "unknown"} repository={repository} />;
}

function JournalWorkspace({ repository }: { repository: PreparationRepository }) {
   const [data, setData] = useState<Loaded | null>(null);
   const [failed, setFailed] = useState(false);
   const [attempt, setAttempt] = useState(0);
   const [selection, setSelection] = useState<Selection>(null);
   const [phoneDetail, setPhoneDetail] = useState(false);
   const [focusFirstEmpty, setFocusFirstEmpty] = useState(false);
   const [writeNonce, setWriteNonce] = useState(0);
   const [picker, setPicker] = useState<"entry" | "plan" | null>(null);
   const [query, setQuery] = useState("");
   const [show, setShow] = useState<"" | "e" | "p" | "wait" | "arch">("");

   useEffect(() => {
      let live = true;
      (async () => {
         /* Bounded populations (200/100) mean one page each covers everything: the screen reads them whole
            because its search and sorting are browser-side by design. */
         const [entries, plans] = await Promise.all([repository.listJournalEntries({ limit: 100, offset: 0 }), repository.listConversationPlans({ limit: 100, offset: 0 })]);
         let allEntries = [...entries.items];
         while (allEntries.length < entries.total && allEntries.length < 200) {
            const page = await repository.listJournalEntries({ limit: 100, offset: allEntries.length });
            allEntries = [...allEntries, ...page.items];
            if (page.items.length === 0) break;
         }
         return { entries: allEntries, entriesTotal: entries.total, plans: plans.items, plansTotal: plans.total };
      })().then(
         (loaded) => {
            if (live && loaded) setData(loaded);
         },
         () => {
            if (live) setFailed(true);
         }
      );
      return () => {
         live = false;
      };
   }, [repository, attempt]);

   const replaceEntry = useCallback((row: InterviewJournalEntry) => {
      setData((d) => (d ? { ...d, entries: d.entries.map((e) => (e.id === row.id ? row : e)) } : d));
   }, []);
   const replacePlan = useCallback((row: ConversationPlan) => {
      setData((d) => (d ? { ...d, plans: d.plans.map((p) => (p.id === row.id ? row : p)) } : d));
   }, []);
   const removeEntry = useCallback((id: string) => {
      setData((d) => (d ? { ...d, entries: d.entries.filter((e) => e.id !== id), entriesTotal: d.entriesTotal - 1 } : d));
      setSelection(null);
      setPhoneDetail(false);
   }, []);
   const removePlan = useCallback((id: string) => {
      setData((d) => (d ? { ...d, plans: d.plans.filter((p) => p.id !== id), plansTotal: d.plansTotal - 1 } : d));
      setSelection(null);
      setPhoneDetail(false);
   }, []);

   const open = useCallback((next: Selection, writeIt = false) => {
      setFocusFirstEmpty(writeIt);
      if (writeIt) setWriteNonce((n) => n + 1);
      setSelection(next);
      setPhoneDetail(true);
   }, []);

   const entries = useMemo(() => sortEntries(data?.entries ?? []), [data]);
   const upcoming = useMemo(() => sortPlans((data?.plans ?? []).filter((p) => p.status === "preparing" || p.status === "ready")), [data]);
   const pastPlans = useMemo(() => sortPlans((data?.plans ?? []).filter((p) => p.status === "used" || p.status === "archived")), [data]);

   /* The strip names the one thing to do now: the nearest upcoming conversation, and what in it is still unwritten. */
   const todayIso = useMemo(() => {
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
   }, []);
   const nextPlan = useMemo(() => {
      const dated = upcoming.filter((p) => p.planned_on !== null && p.planned_on >= todayIso);
      if (dated.length > 0) return dated[0];
      return upcoming.find((p) => p.planned_on === null) ?? null;
   }, [upcoming, todayIso]);

   const unwritten = useMemo(() => {
      if (!nextPlan) return null;
      const first = PLAN_PARTS.filter((p) => p.core).find((part) => {
         const body = nextPlan[part.key as keyof ConversationPlan];
         return typeof body === "string" && body.trim().length === 0;
      });
      return first ? first.heading.charAt(0).toLowerCase() + first.heading.slice(1) : null;
   }, [nextPlan]);

   const visibleEntries = useMemo(
      () =>
         entries.filter((entry) => {
            if (show === "p" || show === "arch") return false;
            if (show === "wait" && entry.outcome !== "pending") return false;
            return entryMatches(entry, query);
         }),
      [entries, show, query]
   );
   const visibleUpcoming = useMemo(
      () =>
         upcoming.filter((plan) => {
            if (show === "e" || show === "wait" || show === "arch") return false;
            return planMatches(plan, query);
         }),
      [upcoming, show, query]
   );
   const visiblePast = useMemo(
      () =>
         pastPlans.filter((plan) => {
            if (show === "e" || show === "wait") return false;
            if (show === "arch" && plan.status !== "archived") return false;
            return planMatches(plan, query);
         }),
      [pastPlans, show, query]
   );

   if (failed) {
      return (
         <div className="mt-8">
            <p className="text-body text-muted-foreground">Your journal could not be read right now.</p>
            <button type="button" onClick={() => { setFailed(false); setAttempt((a) => a + 1); }} className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-5 text-[15px] font-medium text-foreground transition-micro hover:bg-muted">
               Try again
            </button>
         </div>
      );
   }
   if (!data) {
      return <p className="mt-8 text-body text-muted-foreground">Opening your journal…</p>;
   }

   const entriesFull = data.entriesTotal >= JOURNAL_ENTRY_LIMIT;
   const plansFull = data.plansTotal >= CONVERSATION_PLAN_LIMIT;

   const selectedEntry = selection?.kind === "entry" ? entries.find((e) => e.id === selection.id) : undefined;
   const selectedPlan = selection?.kind === "plan" ? [...upcoming, ...pastPlans].find((p) => p.id === selection.id) : undefined;
   const paneOpen = (selectedEntry ?? selectedPlan) !== undefined;

   return (
      <div className="min-w-0" data-journal-screen>
         {/* The strip: one thing to do now. Hidden when nothing is coming up. */}
         {nextPlan ? (
            <div className={`mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-2xl border border-border bg-card px-5 py-3.5 shadow-sm ${phoneDetail ? "max-md:hidden" : ""}`}>
               <div className="min-w-0">
                  <p className="m-0 text-[16px] font-semibold text-foreground">
                     {nextPlan.planned_on ? `${longDate(nextPlan.planned_on)}: ` : ""}
                     {nextPlan.title}
                  </p>
                  <p className="m-0 mt-0.5 text-[13.5px] text-muted-foreground">
                     {nextPlan.planned_on ? `${untilWords(daysUntil(nextPlan.planned_on, todayIso) ?? 0)}. ` : "No date yet. "}
                     {unwritten ? `Not written yet: ${unwritten}.` : "Written. Read it through before you go in."}
                  </p>
               </div>
               <div className="flex items-center gap-2">
                  {!entriesFull ? (
                     <button type="button" onClick={() => setPicker("entry")} className="inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 text-[14.5px] font-medium text-muted-foreground transition-micro hover:bg-muted hover:text-foreground">
                        + New entry
                     </button>
                  ) : null}
                  <button
                     type="button"
                     onClick={() => open({ kind: "plan", id: nextPlan.id }, true)}
                     className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-[var(--gold)] px-5 text-[15px] font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90"
                  >
                     {unwritten ? "Write it" : "Get ready"}
                  </button>
               </div>
            </div>
         ) : null}
         <div className="grid grid-cols-1 overflow-clip rounded-2xl border border-border md:grid-cols-[300px_minmax(0,1fr)]">
            {/* The rail: search, filter, the three sections, the add buttons. On the phone it yields to the open item. */}
            <div className={`min-w-0 border-border bg-muted/40 px-3 py-4 md:border-r ${phoneDetail && paneOpen ? "max-md:hidden" : ""}`}>
               <div className="px-1">
                  <label className="sr-only" htmlFor="journal-find">
                     Find in your journal
                  </label>
                  <input id="journal-find" type="text" className="inp min-h-11 w-full bg-card" placeholder="Find a word" value={query} onChange={(e) => setQuery(e.target.value)} />
                  <label className="sr-only" htmlFor="journal-show">
                     Show
                  </label>
                  <select id="journal-show" className="inp mt-2 min-h-11 w-full border-border bg-transparent" value={show} onChange={(e) => setShow(e.target.value as typeof show)}>
                     <option value="">Everything</option>
                     <option value="e">Interviews</option>
                     <option value="p">Conversations</option>
                     <option value="wait">Waiting for an answer</option>
                     <option value="arch">Put away</option>
                  </select>
               </div>
               {visibleUpcoming.length > 0 ? (
                  <>
                     <h2 className="px-2 pb-1 pt-4 text-[14px] font-semibold text-muted-foreground">Conversations coming up</h2>
                     <ul className="m-0 flex list-none flex-col gap-1 p-0">
                        {visibleUpcoming.map((plan) => (
                           <li key={plan.id}>
                              <button
                                 type="button"
                                 onClick={() => open({ kind: "plan", id: plan.id })}
                                 aria-current={selection?.kind === "plan" && selection.id === plan.id ? "true" : undefined}
                                 className="block min-h-11 w-full cursor-pointer rounded-xl border-l-4 border-[var(--link,#35597d)]/50 px-3 py-2 text-left transition-micro hover:bg-muted aria-current:border-[var(--link,#35597d)] aria-current:bg-muted"
                              >
                                 <span className="block truncate text-[15px] font-semibold text-foreground">{plan.title}</span>
                                 <span className="mt-0.5 block text-[13px] text-muted-foreground">{planFactLine(plan)}</span>
                                 {plan.sensitivity === "confidential" ? <span className="mt-1 inline-block rounded-md border border-border px-[7px] text-[12.5px] font-semibold leading-[20px] text-muted-foreground">Confidential</span> : null}
                              </button>
                           </li>
                        ))}
                     </ul>
                  </>
               ) : null}
               {visibleEntries.length > 0 ? (
                  <>
                     <h2 className="px-2 pb-1 pt-4 text-[14px] font-semibold text-muted-foreground">Interviews</h2>
                     <ul className="m-0 flex list-none flex-col gap-1 p-0">
                        {visibleEntries.map((entry) => (
                           <li key={entry.id}>
                              <button
                                 type="button"
                                 onClick={() => open({ kind: "entry", id: entry.id })}
                                 aria-current={selection?.kind === "entry" && selection.id === entry.id ? "true" : undefined}
                                 className="block min-h-11 w-full cursor-pointer rounded-xl border-l-4 border-transparent px-3 py-2 text-left transition-micro hover:bg-muted aria-current:border-[var(--hint,#83502a)] aria-current:bg-muted"
                              >
                                 <span className="block truncate text-[15px] font-semibold text-foreground">{entry.title}</span>
                                 <span className="mt-0.5 block text-[13px] text-muted-foreground">{entryFactLine(entry)}</span>
                                 {entry.sensitivity === "confidential" ? <span className="mt-1 inline-block rounded-md border border-border px-[7px] text-[12.5px] font-semibold leading-[20px] text-muted-foreground">Confidential</span> : null}
                              </button>
                           </li>
                        ))}
                     </ul>
                  </>
               ) : null}
               {visiblePast.length > 0 ? (
                  <>
                     <h2 className="px-2 pb-1 pt-4 text-[14px] font-semibold text-muted-foreground">Past conversations</h2>
                     <ul className="m-0 flex list-none flex-col gap-1 p-0">
                        {visiblePast.map((plan) => (
                           <li key={plan.id}>
                              <button
                                 type="button"
                                 onClick={() => open({ kind: "plan", id: plan.id })}
                                 aria-current={selection?.kind === "plan" && selection.id === plan.id ? "true" : undefined}
                                 className="block min-h-11 w-full cursor-pointer rounded-xl border-l-4 border-transparent px-3 py-2 text-left transition-micro hover:bg-muted aria-current:border-[var(--link,#35597d)] aria-current:bg-muted"
                              >
                                 <span className="block truncate text-[15px] font-semibold text-foreground">{plan.title}</span>
                                 <span className="mt-0.5 block text-[13px] text-muted-foreground">{planFactLine(plan)}</span>
                              </button>
                           </li>
                        ))}
                     </ul>
                  </>
               ) : null}
               {visibleEntries.length + visibleUpcoming.length + visiblePast.length === 0 ? <p className="px-2 pt-4 text-[14px] text-muted-foreground">{query || show ? "Nothing matches." : "Nothing here yet."}</p> : null}
               <div className="mt-4 flex flex-col gap-1 border-t border-border/60 px-1 pt-3">
                  {entriesFull ? (
                     <p className="m-0 px-2 py-1 text-[13.5px] text-muted-foreground">Your journal is full — 200 entries. Delete one before starting another.</p>
                  ) : (
                     <button type="button" onClick={() => setPicker("entry")} className="inline-flex min-h-11 cursor-pointer items-center justify-start rounded-full px-3 text-[15px] font-medium text-foreground transition-micro hover:bg-muted">
                        + New entry
                     </button>
                  )}
                  {plansFull ? (
                     <p className="m-0 px-2 py-1 text-[13.5px] text-muted-foreground">Your conversation plans are full — 100 plans. Delete one before starting another.</p>
                  ) : (
                     <button type="button" onClick={() => setPicker("plan")} className="inline-flex min-h-11 cursor-pointer items-center justify-start rounded-full px-3 text-[15px] font-medium text-foreground transition-micro hover:bg-muted">
                        + New conversation
                     </button>
                  )}
               </div>
            </div>
            {/* The pane: the open item. On the phone it takes the whole width and carries a way back to the list. */}
            <div className={`min-w-0 px-5 py-4 sm:px-6 ${paneOpen ? "border-t-4" : ""} ${selectedPlan ? "border-t-[var(--link,#72879b)]" : selectedEntry ? "border-t-[var(--hint,#a0714a)]" : "border-t-transparent"} ${phoneDetail && paneOpen ? "" : "max-md:hidden"}`}>
               {paneOpen ? (
                  <>
                     <button type="button" onClick={() => setPhoneDetail(false)} className="mb-2 inline-flex min-h-11 cursor-pointer items-center gap-1 px-1 text-[14.5px] font-medium text-muted-foreground transition-micro hover:text-foreground md:hidden">
                        ← All entries
                     </button>
                     {selectedEntry ? (
                        <EntryEditor key={selectedEntry.id} entry={selectedEntry} repository={repository} onSaved={replaceEntry} onDeleted={removeEntry} />
                     ) : selectedPlan ? (
                        <PlanEditor key={`${selectedPlan.id}:${writeNonce}`} plan={selectedPlan} entries={entries} repository={repository} onSaved={replacePlan} onDeleted={removePlan} focusFirstEmpty={focusFirstEmpty} />
                     ) : null}
                  </>
               ) : (
                  <div className="flex h-full min-h-[240px] items-center justify-center px-6 text-center">
                     <p className="m-0 max-w-sm text-[15px] leading-relaxed text-muted-foreground">
                        {entries.length + upcoming.length + pastPlans.length === 0
                           ? "After an interview, write down what happened while it is fresh. Before a hard conversation, plan what you want from it. Start with New entry or New conversation."
                           : "Pick something on the left — or start a new entry."}
                     </p>
                  </div>
               )}
            </div>
         </div>
         {picker === "entry" && repository ? (
            <NewEntryPicker
               repository={repository}
               onCancel={() => setPicker(null)}
               onCreated={(row) => {
                  setData((d) => (d ? { ...d, entries: [row, ...d.entries], entriesTotal: d.entriesTotal + 1 } : d));
                  setPicker(null);
                  open({ kind: "entry", id: row.id });
               }}
            />
         ) : null}
         {picker === "plan" && repository ? (
            <NewPlanPicker
               repository={repository}
               onCancel={() => setPicker(null)}
               onCreated={(row) => {
                  setData((d) => (d ? { ...d, plans: [row, ...d.plans], plansTotal: d.plansTotal + 1 } : d));
                  setPicker(null);
                  open({ kind: "plan", id: row.id });
               }}
            />
         ) : null}
      </div>
   );
}

/* A new entry starts with its round: the picker asks the round and the name, then the writing parts open.
   The typed words are backed up in the `interview-journal:new` draft as they are typed, and the create
   carries the draft version so the server deletes it in the same transaction. */
function NewEntryPicker({ repository, onCancel, onCreated }: { repository: PreparationRepository; onCancel: () => void; onCreated: (row: InterviewJournalEntry) => void }) {
   const [title, setTitle] = useState("");
   const [stage, setStage] = useState<JournalStage>("system_design");
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const draftVersion = useRef(0);
   const backupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
   const draftRead = useRef(false);
   const stageRef = useRef(stage);
   useEffect(() => {
      stageRef.current = stage;
   }, [stage]);
   /* A round change is worth backing up on its own, even when the title has not moved. */
   useEffect(() => {
      if (!title.trim()) return;
      if (backupTimer.current) clearTimeout(backupTimer.current);
      const words = title;
      backupTimer.current = setTimeout(() => {
         repository
            .putDraft("interview-journal:new", {
               schema_version: "in.prep-journal-draft/1",
               payload: { base_version: 0, fields: { title: words, stage } },
               version: draftVersion.current,
            })
            .then((draft) => {
               draftVersion.current = draft.version;
            })
            .catch(() => {});
      }, 800);
      // The title ref reads are covered by the input's own backup; this effect adds the round.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [stage]);
   useEffect(() => {
      if (draftRead.current) return;
      draftRead.current = true;
      /* Words backed up before a crash or a cancel come back when the picker opens again. */
      repository
         .readDraft("interview-journal:new")
         .then((draft) => {
            draftVersion.current = draft.version;
            const fields = (draft.payload as { fields?: Record<string, unknown> }).fields ?? {};
            if (typeof fields.title === "string" && fields.title) setTitle((current) => current || fields.title as string);
            if (typeof fields.stage === "string" && (JOURNAL_STAGES as readonly string[]).includes(fields.stage)) setStage(fields.stage as JournalStage);
         })
         .catch(() => {});
   }, [repository]);
   const submit = async () => {
      if (!title.trim() || busy) return;
      setBusy(true);
      setFailed(false);
      try {
         const row = await repository.createJournalEntry({ title: title.trim(), stage, ...(draftVersion.current ? { source_draft_version: draftVersion.current } : {}) });
         onCreated(row);
      } catch {
         setFailed(true);
         setBusy(false);
      }
   };

   return (
      <div role="dialog" aria-modal="true" aria-label="New entry" className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4" onClick={(e) => e.target === e.currentTarget && onCancel()}>
         <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-lg">
            <h2 className="m-0 text-[20px] font-semibold">New entry</h2>
            <p className="m-0 mt-1 text-[14px] text-muted-foreground">Which round was it?</p>
            <label className="mt-4 block text-[13px] font-semibold text-muted-foreground" htmlFor="ne-round">
               Round
            </label>
            <select id="ne-round" className="inp mt-1 min-h-11 w-full" value={stage} onChange={(e) => setStage(e.target.value as JournalStage)}>
               {Object.entries(STAGE_WORDS).map(([value, words]) => (
                  <option key={value} value={value}>
                     {words}
                  </option>
               ))}
            </select>
            <label className="mt-3 block text-[13px] font-semibold text-muted-foreground" htmlFor="ne-title">
               What do you call it
            </label>
            <input
               id="ne-title"
               className="inp mt-1 min-h-11 w-full"
               maxLength={200}
               placeholder="System design, their company"
               value={title}
               autoFocus
               onChange={(e) => {
                  setTitle(e.target.value);
                  const words = e.target.value;
                  /* Backup as typed — throttled by the trailing debounce, never in the browser. */
                  if (backupTimer.current) clearTimeout(backupTimer.current);
                  backupTimer.current = setTimeout(() => {
                     if (!words.trim()) return;
                     repository
                        .putDraft("interview-journal:new", {
                           schema_version: "in.prep-journal-draft/1",
                           payload: { base_version: 0, fields: { title: words, stage: stageRef.current } },
                           version: draftVersion.current,
                        })
                        .then((draft) => {
                           draftVersion.current = draft.version;
                        })
                        .catch(() => {});
                  }, 800);
               }}
               onKeyDown={(e) => {
                  if (e.key === "Enter") void submit();
                  if (e.key === "Escape") onCancel();
               }}
            />
            {failed ? <p className="m-0 mt-2 text-[13.5px] text-muted-foreground">That did not save. Nothing is lost — the words are still here.</p> : null}
            <div className="mt-5 flex items-center justify-end gap-2">
               <button type="button" onClick={onCancel} className="inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 text-[15px] font-medium text-muted-foreground transition-micro hover:bg-muted">
                  Not now
               </button>
               <button type="button" onClick={() => void submit()} disabled={!title.trim() || busy} className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-[var(--gold)] px-5 text-[15px] font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90 disabled:opacity-50">
                  {busy ? "Starting…" : "Start writing"}
               </button>
            </div>
         </div>
      </div>
   );
}

function NewPlanPicker({ repository, onCancel, onCreated }: { repository: PreparationRepository; onCancel: () => void; onCreated: (row: ConversationPlan) => void }) {
   const [title, setTitle] = useState("");
   const [kind, setKind] = useState<PlanKind>("interview_answer");
   const [goal, setGoal] = useState("");
   const [busy, setBusy] = useState(false);
   const [failed, setFailed] = useState(false);
   const draftVersion = useRef(0);
   const backupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
   const draftRead = useRef(false);
   useEffect(() => {
      if (draftRead.current) return;
      draftRead.current = true;
      repository
         .readDraft("conversation-plan:new")
         .then((draft) => {
            draftVersion.current = draft.version;
            const fields = (draft.payload as { fields?: Record<string, unknown> }).fields ?? {};
            if (typeof fields.title === "string" && fields.title) setTitle((current) => current || fields.title as string);
            if (typeof fields.goal === "string" && fields.goal) setGoal((current) => current || fields.goal as string);
            if (typeof fields.kind === "string" && (PLAN_KINDS as readonly string[]).includes(fields.kind)) setKind(fields.kind as PlanKind);
         })
         .catch(() => {});
   }, [repository]);

   const submit = async () => {
      if (!title.trim() || !goal.trim() || busy) return;
      setBusy(true);
      setFailed(false);
      try {
         const row = await repository.createConversationPlan({ title: title.trim(), kind, goal: goal.trim(), ...(draftVersion.current ? { source_draft_version: draftVersion.current } : {}) });
         onCreated(row);
      } catch {
         setFailed(true);
         setBusy(false);
      }
   };

   const backup = (nextTitle: string, nextGoal: string) => {
      if (backupTimer.current) clearTimeout(backupTimer.current);
      backupTimer.current = setTimeout(() => {
         const fields: Record<string, string> = { kind };
         if (nextTitle.trim()) fields.title = nextTitle;
         if (nextGoal.trim()) fields.goal = nextGoal;
         if (Object.keys(fields).length === 0) return;
         repository
            .putDraft("conversation-plan:new", {
               schema_version: "in.prep-conversation-plan-draft/1",
               payload: { base_version: 0, fields },
               version: draftVersion.current,
            })
            .then((draft) => {
               draftVersion.current = draft.version;
            })
            .catch(() => {});
      }, 800);
   };

   return (
      <div role="dialog" aria-modal="true" aria-label="New conversation" className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/30 p-4" onClick={(e) => e.target === e.currentTarget && onCancel()}>
         <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-lg">
            <h2 className="m-0 text-[20px] font-semibold">New conversation</h2>
            <p className="m-0 mt-1 text-[14px] text-muted-foreground">What is it, and what do you want from it?</p>
            <label className="mt-4 block text-[13px] font-semibold text-muted-foreground" htmlFor="np-kind">
               Kind
            </label>
            <select id="np-kind" className="inp mt-1 min-h-11 w-full" value={kind} onChange={(e) => setKind(e.target.value as PlanKind)}>
               {Object.entries(KIND_WORDS).map(([value, words]) => (
                  <option key={value} value={value}>
                     {words}
                  </option>
               ))}
            </select>
            <label className="mt-3 block text-[13px] font-semibold text-muted-foreground" htmlFor="np-title">
               What do you call it
            </label>
            <input
               id="np-title"
               className="inp mt-1 min-h-11 w-full"
               maxLength={200}
               placeholder="Talk about pay"
               value={title}
               autoFocus
               onChange={(e) => {
                  setTitle(e.target.value);
                  backup(e.target.value, goal);
               }}
            />
            <label className="mt-3 block text-[13px] font-semibold text-muted-foreground" htmlFor="np-goal">
               What you want from it
            </label>
            <textarea
               id="np-goal"
               className="inp mt-1 min-h-11 w-full resize-y"
               rows={2}
               maxLength={2000}
               placeholder="By the end, I want…"
               value={goal}
               onChange={(e) => {
                  setGoal(e.target.value);
                  backup(title, e.target.value);
               }}
               onKeyDown={(e) => {
                  if (e.key === "Escape") onCancel();
               }}
            />
            {failed ? <p className="m-0 mt-2 text-[13.5px] text-muted-foreground">That did not save. Nothing is lost — the words are still here.</p> : null}
            <div className="mt-5 flex items-center justify-end gap-2">
               <button type="button" onClick={onCancel} className="inline-flex min-h-11 cursor-pointer items-center rounded-full px-4 text-[15px] font-medium text-muted-foreground transition-micro hover:bg-muted">
                  Not now
               </button>
               <button type="button" onClick={() => void submit()} disabled={!title.trim() || !goal.trim() || busy} className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-[var(--gold)] px-5 text-[15px] font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90 disabled:opacity-50">
                  {busy ? "Starting…" : "Start writing"}
               </button>
            </div>
         </div>
      </div>
   );
}
