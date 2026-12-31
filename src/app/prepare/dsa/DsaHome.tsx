"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSignin } from "@/components/preparation/reads";
import { dsaRepository, PATH_LABELS, PATH_ORDER } from "@/lib/preparation/dsa";
import type { DsaRepository } from "@/lib/preparation/dsa-repository";
import type { DsaBankQuestion, DsaCompanyRead, DsaMode, DsaPathRead, DsaQueueRead } from "@/lib/preparation/dsa-types";

/*
 * The DSA practice home — the approved side-by-side layout (design-proposals/dsa-screens, owner pick
 * C, tidied): paths and company sets on the left, the open one on the right; on a phone the next
 * question comes first. Counts only — never a percentage, readiness, streak or score. Behaviour is
 * the contract's: interview mode renders exactly what the server omits structure for, the queue's
 * reason sentences come from the server, and every state is the learner's own report.
 */

type LoadState = "loading" | "ready" | "unavailable" | "signed-out";

const MODE_KEY = "in-dsa-mode";
const LENS_KEY = "in-dsa-lens";
const LEVEL_KEY = "in-dsa-level";

function readStored(key: string): string | null {
   try {
      return localStorage.getItem(key);
   } catch {
      return null;
   }
}

function store(key: string, value: string) {
   try {
      localStorage.setItem(key, value);
   } catch {
      // private mode: the choice simply lasts the sitting
   }
}

function stateWords(question: DsaBankQuestion): string {
   const state = question.state;
   if (!state) return "Not started";
   if (state.status === "solved") {
      if (state.next_revision_due_at) {
         const due = new Date(state.next_revision_due_at);
         const today = new Date();
         today.setHours(0, 0, 0, 0);
         const day = due.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
         return due.getTime() < today.getTime() + 86_400_000 ? `Solved, due ${day}` : "Solved";
      }
      return "Solved";
   }
   if (state.status === "abandoned") return "Not started";
   return "Attempted";
}

function stateCategory(question: DsaBankQuestion): string {
   const state = question.state;
   if (!state || state.status === "abandoned") return "Not started";
   if (state.status === "solved") return "Solved";
   return "Attempted";
}

function questionHref(question: DsaBankQuestion): string {
   return `/prepare/dsa/questions/${encodeURIComponent(question.id)}`;
}

export function DsaHome({ repository: injected }: { repository?: DsaRepository }) {
   const signin = useSignin();
   const [load, setLoad] = useState<LoadState>("loading");
   const [mode, setMode] = useState<DsaMode>("learning");
   const [level, setLevel] = useState("1");
   const [lens, setLens] = useState("beginner30");
   const [companiesOpen, setCompaniesOpen] = useState(false);
   const [queue, setQueue] = useState<DsaQueueRead | null>(null);
   const [path, setPath] = useState<DsaPathRead | null>(null);
   const [company, setCompany] = useState<DsaCompanyRead | null>(null);
   const [query, setQuery] = useState("");
   const [stateFilter, setStateFilter] = useState("");
   const attemptRef = useRef(0);
   const loadedRef = useRef(false);
   useEffect(() => {
      loadedRef.current = queue !== null || path !== null || company !== null;
   }, [queue, path, company]);

   useEffect(() => {
      const storedMode = readStored(MODE_KEY);
      if (storedMode === "interview" || storedMode === "learning") setMode(storedMode); // eslint-disable-line react-hooks/set-state-in-effect -- one-shot adoption of the stored choice after hydration
      const storedLens = readStored(LENS_KEY);
      if (storedLens) setLens(storedLens);
      const storedLevel = readStored(LEVEL_KEY);
      if (storedLevel) setLevel(storedLevel);
   }, []);

   const isCompany = !PATH_ORDER.includes(lens as never);

   const refresh = useCallback(() => {
      const repository = injected ?? dsaRepository();
      if (!repository || signin !== "signed-in") {
         // `checking` settles asynchronously into one of the real states; it is never a failure.
         if (signin === "checking") return;
         setLoad(signin === "signed-out" ? "signed-out" : "unavailable");
         return;
      }
      // A lens or mode choice re-reads through this same path: the current page stays up while the
      // new answer lands, and a slower earlier answer can never overwrite a newer choice
      // (integrator review 8262597162 point 6). Only the first read blanks into loading.
      const attempt = ++attemptRef.current;
      if (!loadedRef.current) setLoad("loading");
      const queueRead = repository.readQueue({ lens, mode });
      const lensRead = isCompany ? repository.readCompany(lens, mode) : repository.readPath(lens, mode);
      Promise.all([queueRead, lensRead]).then(
         ([queueAnswer, lensAnswer]) => {
            if (attempt !== attemptRef.current) return;
            setQueue(queueAnswer);
            if ("lanes" in lensAnswer) {
               setCompany(lensAnswer);
               setPath(null);
            } else {
               setPath(lensAnswer);
               setCompany(null);
            }
            setLoad("ready");
         },
         () => {
            if (attempt !== attemptRef.current) return;
            setLoad("unavailable");
         }
      );
   }, [injected, lens, mode, signin, isCompany]);

   // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state is the read's own lifecycle, exactly the preparation read hook's shape
   useEffect(refresh, [refresh]);

   const counts = useMemo(() => {
      const map = new Map<string, { solved: number; total: number }>();
      for (const count of queue?.completion_counts ?? []) map.set(count.lens_id, { solved: count.solved, total: count.total });
      return map;
   }, [queue]);

   const companyIds = useMemo(
      () => (queue?.completion_counts ?? []).filter((count) => !PATH_ORDER.includes(count.lens_id as never)).map((count) => count.lens_id),
      [queue]
   );

   if (load === "signed-out") {
      return (
         <div className="mx-auto max-w-2xl">
            <h1 className="text-2xl font-semibold">DSA practice</h1>
            <p className="mt-4 text-muted-foreground">
               Your practice is private to you. <Link href={`/login?redirect=${encodeURIComponent("/prepare/dsa")}`} className="underline underline-offset-4">Sign in</Link> to see it.
            </p>
         </div>
      );
   }

   if (load === "unavailable") {
      return (
         <div className="mx-auto max-w-2xl">
            <h1 className="text-2xl font-semibold">DSA practice</h1>
            <p className="mt-4 text-muted-foreground">Practice is not available right now. Nothing is lost — try again in a moment.</p>
            <button type="button" onClick={refresh} className="mt-4 min-h-11 rounded-md border border-border px-4">Try again</button>
         </div>
      );
   }

   const next = queue?.items[0] ?? null;
   const rest = queue?.items.slice(1) ?? [];

   // The queue drives what is next for whichever lens is open — a company set gets the same next
   // question and then-today as a path, since its queue read is lens-shaped exactly the same.
   const queueSections = (
      <>
         {next ? (
            <section aria-label="Next question" className="mt-4 rounded-lg border border-border p-5">
               <h2 className="text-lg font-semibold">
                  <Link href={`/prepare/dsa/questions/${encodeURIComponent(next.question_id)}`} className="underline-offset-4 hover:underline">
                     {next.title}
                  </Link>
               </h2>
               <p className="mt-1 text-sm text-muted-foreground">{next.reason}</p>
               {next.module && mode === "learning" ? <p className="mt-1 text-sm text-muted-foreground">{next.module}</p> : null}
               <Link
                  href={`/prepare/dsa/questions/${encodeURIComponent(next.question_id)}`}
                  className="mt-3 inline-flex min-h-11 items-center rounded-md bg-[var(--primary-text)] px-4 font-medium text-white"
               >
                  Open question
               </Link>
            </section>
         ) : (
            <p className="mt-4 text-muted-foreground">Nothing is suggested right now.</p>
         )}

         {rest.length > 0 ? (
            <section aria-label="Then today" className="mt-4">
               <h2 className="text-lg font-semibold">Then today</h2>
               <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
                  {rest.map((item) => (
                     <li key={item.question_id}>
                        <Link href={`/prepare/dsa/questions/${encodeURIComponent(item.question_id)}`} className="flex min-h-11 items-center justify-between px-4 hover:bg-accent/60">
                           <span>{item.title}</span>
                           <span className="text-sm text-muted-foreground">{item.reason}</span>
                        </Link>
                     </li>
                  ))}
               </ul>
            </section>
         ) : null}
      </>
   );

   return (
      <div data-dsa-home="">
         <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
            <Link href="/tracks" className="underline-offset-4 hover:underline">Tracks</Link>
         </nav>
         <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight">DSA practice</h1>
            <div className="ml-auto flex items-center gap-2" role="group" aria-label="Mode">
               {(["learning", "interview"] as const).map((candidate) => (
                  <button
                     key={candidate}
                     type="button"
                     aria-pressed={mode === candidate}
                     onClick={() => {
                        setMode(candidate);
                        store(MODE_KEY, candidate);
                     }}
                     className={`min-h-11 rounded-md px-4 capitalize ${mode === candidate ? "bg-foreground text-background" : "border border-border"}`}
                  >
                     {candidate}
                  </button>
               ))}
            </div>
         </div>
         <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
            <label htmlFor="dsa-level" className="text-foreground">Level</label>
            <select
               id="dsa-level"
               value={level}
               onChange={(event) => {
                  setLevel(event.target.value);
                  store(LEVEL_KEY, event.target.value);
               }}
               className="min-h-11 rounded-md border border-border bg-background px-2"
            >
               <option value="1">SDE1</option>
               <option value="2">SDE2</option>
               <option value="3">SDE3</option>
            </select>
            <span>Sets how deep the follow-ups go.</span>
         </div>

         <div className="mt-8 grid gap-8 md:grid-cols-[220px_1fr]">
            {/* The lens rail: on a phone it follows the next question, so the next thing to do comes first. */}
            <nav aria-label="Paths" className="order-2 md:order-1">
               <h2 className="text-sm font-medium text-muted-foreground">Paths</h2>
               <ul className="mt-2 space-y-1">
                  {PATH_ORDER.map((pathId) => {
                     const count = counts.get(pathId);
                     return (
                        <li key={pathId}>
                           <button
                              type="button"
                              aria-current={lens === pathId ? "page" : undefined}
                              onClick={() => {
                                 setLens(pathId);
                                 store(LENS_KEY, pathId);
                              }}
                              className={`flex min-h-11 w-full items-center justify-between rounded-md px-3 text-left ${lens === pathId ? "bg-accent font-medium" : "hover:bg-accent/60"}`}
                           >
                              <span>{PATH_LABELS[pathId]}</span>
                              {count ? (
                                 <span className="text-sm text-muted-foreground">
                                    {count.solved} of {count.total}
                                 </span>
                              ) : null}
                           </button>
                        </li>
                     );
                  })}
               </ul>
               <button
                  type="button"
                  aria-expanded={companiesOpen}
                  onClick={() => setCompaniesOpen((open) => !open)}
                  className="mt-4 flex min-h-11 w-full items-center justify-between rounded-md px-3 text-left hover:bg-accent/60"
               >
                  <span className="font-medium">Companies</span>
                  <span className="text-sm text-muted-foreground">{companyIds.length} sets</span>
               </button>
               {companiesOpen ? (
                  <ul className="mt-1 space-y-1">
                     {companyIds.map((companyId) => (
                        <li key={companyId}>
                           <button
                              type="button"
                              aria-current={lens === companyId ? "page" : undefined}
                              onClick={() => {
                                 setLens(companyId);
                                 store(LENS_KEY, companyId);
                              }}
                              className={`flex min-h-11 w-full items-center rounded-md px-3 text-left capitalize ${lens === companyId ? "bg-accent font-medium" : "hover:bg-accent/60"}`}
                           >
                              {company?.id === companyId ? company.display_name : companyId}
                           </button>
                        </li>
                     ))}
                  </ul>
               ) : null}
            </nav>

            <div className="order-1 md:order-2">
               {load === "loading" ? <p className="text-muted-foreground">Loading your practice…</p> : null}

               {load === "ready" && company ? (
                  <>
                     {queueSections}
                     <CompanyView company={company} mode={mode} />
                  </>
               ) : null}

               {load === "ready" && path ? (
                  <>
                     <section aria-label="Path" className="rounded-lg border border-border p-5">
                        <p className="text-xs uppercase tracking-wide text-muted-foreground">Path</p>
                        <h2 className="mt-1 text-xl font-semibold">{PATH_LABELS[path.id] ?? path.id}</h2>
                        {counts.get(path.id) ? (
                           <p className="mt-1 text-sm text-muted-foreground">
                              {counts.get(path.id)!.solved} of {counts.get(path.id)!.total} solved
                           </p>
                        ) : null}
                     </section>

                     {queueSections}


                     <PathTable path={path} mode={mode} query={query} stateFilter={stateFilter} onQuery={setQuery} onStateFilter={setStateFilter} />
                  </>
               ) : null}
               <p className="mt-6 text-sm text-muted-foreground">States are your own reports. We do not run your code.</p>
            </div>
         </div>
      </div>
   );
}

function PathTable({
   path,
   mode,
   query,
   stateFilter,
   onQuery,
   onStateFilter,
}: {
   path: DsaPathRead;
   mode: DsaMode;
   query: string;
   stateFilter: string;
   onQuery: (value: string) => void;
   onStateFilter: (value: string) => void;
}) {
   const filtered = path.questions.filter((question) => {
      if (query && !question.title.toLowerCase().includes(query.toLowerCase())) return false;
      // The filter matches the underlying state, never the display label: "Solved, due 3 Jan" is
      // still a solved question when the filter says Solved.
      if (stateFilter && stateCategory(question) !== stateFilter) return false;
      return true;
   });

   const groups = useMemoGroups(filtered, mode);

   return (
      <section aria-label="All questions" className="mt-8">
         <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold">All questions, in order</h2>
            <label className="ml-auto flex items-center gap-2 text-sm">
               <span className="sr-only">Search the questions</span>
               <input
                  type="search"
                  value={query}
                  onChange={(event) => onQuery(event.target.value)}
                  placeholder="Search"
                  className="min-h-11 rounded-md border border-border bg-background px-3"
               />
            </label>
            <select aria-label="Show" value={stateFilter} onChange={(event) => onStateFilter(event.target.value)} className="min-h-11 rounded-md border border-border bg-background px-2">
               <option value="">Any state</option>
               <option>Not started</option>
               <option>Attempted</option>
               <option>Solved</option>
            </select>
         </div>
         {filtered.length === 0 ? <p className="mt-4 text-muted-foreground">Nothing matches. Clear the search or the filter to see the path again.</p> : null}
         {mode === "learning" ? (
            groups.map((group) => (
               <div key={group.key} className="mt-6">
                  <h3 className="text-sm font-medium text-muted-foreground">
                     {group.key} · {group.solved} of {group.questions.length} solved
                  </h3>
                  <QuestionList questions={group.questions} />
               </div>
            ))
         ) : (
            <QuestionList questions={filtered} />
         )}
      </section>
   );
}

function useMemoGroups(questions: DsaBankQuestion[], mode: DsaMode) {
   return useMemo(() => {
      if (mode !== "learning") return [];
      const order: string[] = [];
      const map = new Map<string, DsaBankQuestion[]>();
      for (const question of questions) {
         const key = question.module ?? "Other";
         if (!map.has(key)) {
            map.set(key, []);
            order.push(key);
         }
         map.get(key)!.push(question);
      }
      return order.map((key) => ({
         key,
         questions: map.get(key)!,
         solved: map.get(key)!.filter((question) => question.state?.status === "solved").length,
      }));
   }, [questions, mode]);
}

function QuestionList({ questions }: { questions: DsaBankQuestion[] }) {
   return (
      <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
         {questions.map((question) => (
            <li key={question.id}>
               <Link href={questionHref(question)} className="flex min-h-11 flex-wrap items-center gap-2 px-4 hover:bg-accent/60">
                  <span className="font-medium">{question.title}</span>
                  {question.primary_pattern ? <span className="text-sm text-muted-foreground">{question.primary_pattern}</span> : null}
                  <span className="text-sm text-muted-foreground">{question.difficulty}</span>
                  <span className="ml-auto text-sm text-muted-foreground">{stateWords(question)}</span>
               </Link>
            </li>
         ))}
      </ul>
   );
}

function CompanyView({ company, mode }: { company: DsaCompanyRead; mode: DsaMode }) {
   return (
      <div>
         <section aria-label="Company set" className="rounded-lg border border-border p-5">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Company set</p>
            <h2 className="mt-1 text-xl font-semibold">{company.display_name}</h2>
            <p className="mt-2 text-sm text-muted-foreground">
               {company.label} {company.research_context} Last checked {company.reviewed_at}.
            </p>
            {company.stale_evidence ? (
               <p className="mt-2 text-sm text-muted-foreground">These notes have not been re-checked for a while; read them as older evidence.</p>
            ) : null}
         </section>
         {company.lanes.map((lane, index) => (
            <div key={lane.id ?? `lane-${index}`} className="mt-6">
               {mode === "learning" && lane.theme ? (
                  <>
                     <h3 className="text-sm font-medium text-muted-foreground">{lane.theme}</h3>
                     {lane.why_practice ? <p className="mt-1 text-sm text-muted-foreground">{lane.why_practice}</p> : null}
                  </>
               ) : null}
               <QuestionList questions={lane.questions} />
            </div>
         ))}
      </div>
   );
}
