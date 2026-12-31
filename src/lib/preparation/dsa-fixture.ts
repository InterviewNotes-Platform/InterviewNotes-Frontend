/**
 * The synthetic DSA fixture: invented questions, invented companies, invented everything — never a
 * real curriculum fact — shaped exactly as the contract wire shapes for the guard tests and the page
 * tests. It is stateful on purpose: starts, hint opens, reveals, reports and submissions change the
 * answers later reads give, so a page test exercises the same flow a real learner would. The payload
 * gates are the contract's: hint bodies serve only after their open in ladder order, the solution
 * only after the reveal, follow-ups only once a door opened. The fixture does not emulate attempt
 * windows (nothing ever re-gates) — window semantics are server business, documented here so nobody
 * mistakes the simplification for the contract.
 */

import type { DsaRepository, DsaRowPatch, DsaSubmissionInput } from "./dsa-repository";
import type { DsaBankQuestion, DsaCompanyRead, DsaContent, DsaMode, DsaRevealEvent, DsaRow, DsaStartOut, DsaSubmission } from "./dsa-types";

type FixtureQuestion = {
   id: string;
   title: string;
   difficulty: "Easy" | "Medium" | "Hard";
   module: string;
   pattern: string;
   objective: string;
   interviewLine: string;
   hints: { purpose: string; text: string }[];
   paths: Record<string, number>;
};

const QUESTIONS: FixtureQuestion[] = [
   {
      id: "IN-DSA-901",
      title: "Pairwise Ledger",
      difficulty: "Easy",
      module: "FX-01",
      pattern: "complement lookup",
      objective: "Practise turning a search into a lookup, and saying what you store.",
      interviewLine: "Practise answering with a lookup rather than a scan, without naming the technique.",
      hints: [
         { purpose: "restating the task", text: "Read the task as a search: for each entry, what single fact would finish it at once?" },
         { purpose: "a nudge on structure", text: "A lookup structure trades memory for time. What would you key it by?" },
         { purpose: "pointing at the mechanism", text: "As you walk the entries once, remember each value you have seen and where." },
         { purpose: "pseudocode guidance", text: "for each entry: check the complement in the table; if absent, store the current value with its index." },
      ],
      paths: { beginner30: 1, refresh40: 3, priority50: 5, core100: 1 },
   },
   {
      id: "IN-DSA-902",
      title: "River Crossing Order",
      difficulty: "Medium",
      module: "FX-02",
      pattern: "ordered search",
      objective: "Practise halving a sorted space and saying why the half you drop cannot hold the answer.",
      interviewLine: "Practise narrowing a sorted space, and explaining each discard.",
      hints: [
         { purpose: "restating the task", text: "The entries are in order. What does the middle entry tell you about one half?" },
         { purpose: "a nudge on structure", text: "Keep two ends and compare the middle with the target each step." },
         { purpose: "pointing at the mechanism", text: "Move exactly one end past the middle each time; never recheck a dropped half." },
         { purpose: "pseudocode guidance", text: "while low <= high: mid = (low+high)//2; adjust low or high by the comparison." },
      ],
      paths: { beginner30: 2, refresh40: 1, priority50: 2, core100: 8 },
   },
   {
      id: "IN-DSA-903",
      title: "Bracket Balance Sheet",
      difficulty: "Easy",
      module: "FX-03",
      pattern: "stack matching",
      objective: "Practise matching openers with closers in reverse order, and saying why a stack fits.",
      interviewLine: "Practise matching pairs in reverse order of appearance.",
      hints: [
         { purpose: "restating the task", text: "The closer you meet first must match the opener you met last. What shape remembers that order?" },
         { purpose: "a nudge on structure", text: "Push openers; on a closer, compare with what is on top." },
         { purpose: "pointing at the mechanism", text: "Any mismatch or a closer on an empty structure ends it early." },
         { purpose: "pseudocode guidance", text: "stack = []; for ch: push openers, else pop and compare; end empty." },
      ],
      paths: { beginner30: 3, priority50: 9, core100: 21 },
   },
   {
      id: "IN-DSA-904",
      title: "Island Census",
      difficulty: "Medium",
      module: "FX-04",
      pattern: "component traversal",
      objective: "Practise visiting each joined group once, and saying how you keep track.",
      interviewLine: "Practise counting joined groups in a grid, each exactly once.",
      hints: [
         { purpose: "restating the task", text: "Every unvisited land cell starts exactly one new group. What happens to the count if you visit cells instead?" },
         { purpose: "a nudge on structure", text: "From each start, flood to everything reachable before moving on." },
         { purpose: "pointing at the mechanism", text: "Mark cells as you reach them, so no cell is counted twice." },
         { purpose: "pseudocode guidance", text: "for each cell: if land and unseen, count += 1 and flood from it marking seen." },
      ],
      paths: { beginner30: 4, refresh40: 12, priority50: 15, core100: 44 },
   },
   {
      id: "IN-DSA-905",
      title: "Windowed Maximum",
      difficulty: "Hard",
      module: "FX-02",
      pattern: "monotonic structure",
      objective: "Practise keeping a window's extreme without rescanning it, and saying what you evict when.",
      interviewLine: "Practise answering a window's extreme as it slides, without rescanning.",
      hints: [
         { purpose: "restating the task", text: "When the window slides by one, which entries can never be the maximum again?" },
         { purpose: "a nudge on structure", text: "Keep candidates in decreasing order; a new entry evicts smaller ones behind it." },
         { purpose: "pointing at the mechanism", text: "The front is always the maximum; drop it only when it leaves the window." },
         { purpose: "pseudocode guidance", text: "deque of indices, decreasing values; evict back while smaller, evict front when out, front is the answer." },
      ],
      paths: { priority50: 30, core100: 55 },
   },
   {
      id: "IN-DSA-906",
      title: "Step Counting",
      difficulty: "Easy",
      module: "FX-05",
      pattern: "linear recurrence",
      objective: "Practise building each answer from the two before it, and saying why nothing more is needed.",
      interviewLine: "Practise building each answer from earlier answers.",
      hints: [
         { purpose: "restating the task", text: "The last move is one step or two. How many ways lead to each of those positions?" },
         { purpose: "a nudge on structure", text: "You only ever need the previous two counts." },
         { purpose: "pointing at the mechanism", text: "Two rolling values replace the whole table." },
         { purpose: "pseudocode guidance", text: "a,b = 1,1; repeat n times: a,b = b,a+b; answer a." },
      ],
      paths: { beginner30: 5, refresh40: 20, core100: 70 },
   },
];

const COMPANIES = [
   { id: "acme", display_name: "Acme", lanes: ["ordered search", "complement lookup"] },
   { id: "globex", display_name: "Globex", lanes: ["component traversal"] },
];

type RowState = {
   row: DsaRow;
   questionId: string;
   hintDepth: number;
   revealed: boolean;
   guidance: boolean;
   solvedEver: boolean;
   needsRevision: boolean;
   submissions: DsaSubmission[];
};

const newRow = (questionId: string): DsaRow => ({
   id: `row-${questionId.toLowerCase()}`,
   url: `https://example.invalid/practice/${questionId.toLowerCase()}`,
   title: null,
   status: "active",
   revision_step: null,
   next_revision_due_at: null,
   practice_seconds_total: 0,
   version: 1,
   created_at: "2026-12-31T08:00:00Z",
});

const contentFor = (question: FixtureQuestion, row: RowState | undefined, mode: "learning" | "interview" = "learning"): DsaContent => {
   const hintsOpened = row ? row.hintDepth : 0;
   const revealed = row?.revealed === true;
   const guidance = row?.guidance === true;
   const doors = row ? row.solvedEver || row.revealed || row.guidance : false;
   return {
      state: "available",
      content_hash: "fixture-hash",
      interview_practice_line: question.interviewLine,
      task_facts: `The solver receives synthetic input and must produce the synthetic answer for ${question.title}. Values are small and well-formed.`,
      examples: [{ input: "synthetic input", output: "synthetic output", why: "the one interesting case" }],
      answer_contract: { shape: "a synthetic answer", notes: "synthetic" },
      pattern_explanation: mode === "learning" || guidance ? `The pattern is ${question.pattern}: a synthetic explanation.` : null,
      invariant: guidance ? "A synthetic invariant that stays true throughout." : null,
      common_alternative: guidance ? "A synthetic alternative, and when it is the better fit." : null,
      complexity_reasoning: guidance ? "Synthetic time and space reasoning." : null,
      failure_cases: guidance ? [{ title: "synthetic mistake", why_it_happens: "synthetic", correction: "synthetic" }] : null,
      stepper: guidance ? { format: "in.dsa-stepper/1", parts: [] } : null,
      hint_count: question.hints.length,
      hints: question.hints.slice(0, hintsOpened).map((hint, index) => ({ level: index + 1, purpose: hint.purpose, text: hint.text })),
      solution: revealed ? { format: "in.dsa-solution/1", languages: [{ language: "python", code: "# synthetic solution", limits: "synthetic", test_evidence: "synthetic" }] } : null,
      followups: doors ? [{ id: `${question.id}-F1`, prompt: "A synthetic follow-up?", guidance: "Synthetic guidance." }] : null,
   };
};

/** One stateful fixture repository. Tests create it per case so no state leaks between them. */
export function createDsaFixture(): DsaRepository {
   const rows = new Map<string, RowState>();
   const rowFor = (questionId: string): RowState | undefined => rows.get(questionId);

   const bankQuestion = (question: FixtureQuestion, mode: DsaMode, position: number | null): DsaBankQuestion => {
      const row = rowFor(question.id);
      const interviewBlind = mode === "interview" && !(row?.guidance === true);
      return {
         id: question.id,
         title: question.title,
         external_url: `https://example.invalid/practice/${question.id.toLowerCase()}`,
         difficulty: question.difficulty,
         module: interviewBlind ? null : question.module,
         primary_pattern: interviewBlind ? null : question.pattern,
         learning_objective: interviewBlind ? null : question.objective,
         topic_keys: interviewBlind ? null : [question.pattern.replaceAll(" ", "-")],
         position: mode === "interview" ? null : position,
         state: row
            ? {
                 row_id: row.row.id,
                 status: row.row.status,
                 revision_step: row.row.revision_step ?? null,
                 next_revision_due_at: row.row.next_revision_due_at ?? null,
                 practice_seconds_total: row.row.practice_seconds_total ?? null,
                 hint_depth_reached: row.hintDepth || null,
                 solution_revealed: row.revealed,
                 guidance_open: row.guidance,
              }
            : null,
      };
   };

   const patchRow = async (rowId: string, patch: DsaRowPatch & { version: number }): Promise<DsaRow> => {
      const entry = [...rows.values()].find((candidate) => candidate.row.id === rowId);
      if (!entry) throw new Error(`fixture: no such row ${rowId}`);
      if (entry.row.version !== patch.version) {
         const error = new Error("fixture: version conflict");
         (error as { conflict?: boolean }).conflict = true;
         throw error;
      }
      if (patch.status) {
         if (patch.status === "solved" && entry.row.status !== "solved") {
            entry.solvedEver = true;
            const hintHeavy = entry.hintDepth >= 3 || entry.revealed;
            entry.row.revision_step = hintHeavy ? 0 : 1;
            entry.row.next_revision_due_at = new Date(Date.now() + (hintHeavy ? 1 : 7) * 86_400_000).toISOString();
         }
         entry.row.status = patch.status;
      }
      if (patch.needs_revision === true) {
         entry.row.revision_step = 0;
         entry.row.next_revision_due_at = new Date(Date.now() + 86_400_000).toISOString();
      }
      if (patch.next_revision_due_at) entry.row.next_revision_due_at = patch.next_revision_due_at;
      if (patch.practice_seconds_total !== undefined) entry.row.practice_seconds_total = patch.practice_seconds_total;
      entry.row.version += 1;
      return { ...entry.row };
   };

   return {
      async readQueue({ lens, mode, limit = 5, selected }) {
         void lens;
         const items = QUESTIONS.filter((question) => {
            const row = rowFor(question.id);
            return row === undefined || row.row.status !== "solved";
         })
            .slice(0, limit)
            .map((question, index) => ({
               question_id: question.id,
               title: question.title,
               reason_code: (index === 0 && selected === question.id ? "selected" : rowFor(question.id) ? "in_progress" : "path_next") as "selected" | "in_progress" | "path_next",
               reason: index === 0 ? "next in your path" : "next in your path",
               due_at: null,
               module: mode === "interview" ? null : question.module,
               lane_id: null,
               lane_theme: null,
               position: mode === "interview" ? null : index + 1,
            }));
         if (selected) {
            const chosen = QUESTIONS.find((question) => question.id === selected);
            if (chosen) {
               items.unshift({
                  question_id: chosen.id,
                  title: chosen.title,
                  reason_code: "selected",
                  reason: "the question you chose",
                  due_at: null,
                  module: mode === "interview" ? null : chosen.module,
                  lane_id: null,
                  lane_theme: null,
                  position: null,
               });
               items.splice(limit);
            }
         }
         return {
            ruleset_version: 1,
            lens,
            mode,
            items,
            completion_counts: [
               ...["beginner30", "refresh40", "priority50", "core100"].map((id) => ({
                  lens_id: id,
                  solved: QUESTIONS.filter((question) => question.paths[id] !== undefined && rowFor(question.id)?.row.status === "solved").length,
                  total: QUESTIONS.filter((question) => question.paths[id] !== undefined).length,
               })),
               ...COMPANIES.map((company) => ({ lens_id: company.id, solved: 0, total: 2 })),
               ...Array.from({ length: 12 }, (_, index) => ({ lens_id: `co-${index}`, solved: 0, total: 1 })),
            ],
         };
      },

      async readPath(pathId, mode) {
         const ordered = QUESTIONS.filter((question) => question.paths[pathId] !== undefined).sort(
            (a, b) => (a.paths[pathId] ?? 0) - (b.paths[pathId] ?? 0)
         );
         return {
            id: pathId,
            mode,
            questions: ordered.map((question) => bankQuestion(question, mode, question.paths[pathId] ?? null)),
         };
      },

      async readCompany(companyId, mode): Promise<DsaCompanyRead> {
         const company = COMPANIES.find((candidate) => candidate.id === companyId) ?? COMPANIES[0];
         const lanes = company.lanes.map((theme, laneIndex) => ({
            id: mode === "interview" ? null : `lane-${laneIndex}`,
            theme: mode === "interview" ? null : theme,
            why_practice: mode === "interview" ? null : `A synthetic editorial note on ${theme}.`,
            generic_breadth: false,
            questions: QUESTIONS.filter((question) => question.pattern === theme).map((question) => bankQuestion(question, mode, null)),
         }));
         return {
            id: company.id,
            display_name: company.display_name,
            role_scope: "synthetic roles",
            mode,
            label: "An InterviewNotes editorial selection, from limited evidence.",
            research_context: `It does not tell you what ${company.display_name} asks.`,
            reviewed_at: "2026-12-31",
            evidence_age_days: 0,
            stale_evidence: false,
            lanes,
         };
      },

      async readQuestion(questionId, mode) {
         const question = QUESTIONS.find((candidate) => candidate.id === questionId) ?? QUESTIONS[0];
         const row = rowFor(question.id);
         return {
            question: bankQuestion(question, mode, null),
            content: contentFor(question, row, mode),
            row: row ? { ...row.row } : null,
            submissions: row ? [...row.submissions] : [],
            assistance: [],
            notes: [],
            confidence: [],
            mistakes: [],
         };
      },

      async startQuestion(questionId) {
         const existing = rowFor(questionId);
         if (existing) return { outcome: "existing", row: { ...existing.row }, candidates: [] } as DsaStartOut;
         const row = newRow(questionId);
         rows.set(questionId, {
            row,
            questionId,
            hintDepth: 0,
            revealed: false,
            guidance: false,
            solvedEver: false,
            needsRevision: false,
            submissions: [],
         });
         return { outcome: "created", row: { ...row }, candidates: [] } as DsaStartOut;
      },

      async openHint(questionId, level) {
         const entry = rowFor(questionId);
         if (!entry) throw new Error("fixture: no started row");
         const question = QUESTIONS.find((candidate) => candidate.id === questionId);
         if (!question || level > question.hints.length) throw new Error("fixture: no such level");
         if (level > entry.hintDepth + 1) throw new Error("fixture: the previous level must be opened first");
         entry.hintDepth = Math.max(entry.hintDepth, level);
         return fixtureEvent("hint_open", level, entry);
      },

      async openGuidance(questionId) {
         const entry = rowFor(questionId);
         if (!entry) throw new Error("fixture: no started row");
         entry.guidance = true;
         return fixtureEvent("guidance_open", null, entry);
      },

      async revealSolution(questionId) {
         const entry = rowFor(questionId);
         if (!entry) throw new Error("fixture: no started row");
         entry.revealed = true;
         return fixtureEvent("solution_reveal", null, entry);
      },

      patchRow: (rowId, patch) => patchRow(rowId, patch),

      async createSubmission(rowId, input: DsaSubmissionInput) {
         const entry = [...rows.values()].find((candidate) => candidate.row.id === rowId);
         if (!entry) throw new Error("fixture: no such row");
         entry.submissions.push({
            id: `sub-${entry.submissions.length + 1}`,
            problem_id: rowId,
            language: input.language,
            solution_text: input.solution_text,
            execution_result: input.execution_result,
            runtime: input.runtime ?? null,
            memory: input.memory ?? null,
            note: input.note ?? null,
            created_at: new Date().toISOString(),
         });
         if (input.execution_result === "passed") {
            entry.solvedEver = true;
            const hintHeavy = entry.hintDepth >= 3 || entry.revealed;
            if (entry.row.revision_step == null) {
               entry.row.revision_step = hintHeavy ? 0 : 1;
               entry.row.next_revision_due_at = new Date(Date.now() + (hintHeavy ? 1 : 7) * 86_400_000).toISOString();
            }
         }
      },
   };
}

function fixtureEvent(kind: DsaRevealEvent["kind"], level: number | null, entry: RowState): DsaRevealEvent {
   return {
      kind,
      level,
      created_at: new Date().toISOString(),
      state: {
         row_id: entry.row.id,
         status: entry.row.status,
         revision_step: entry.row.revision_step ?? null,
         next_revision_due_at: entry.row.next_revision_due_at ?? null,
         practice_seconds_total: entry.row.practice_seconds_total ?? null,
         hint_depth_reached: entry.hintDepth || null,
         solution_revealed: entry.revealed,
         guidance_open: entry.guidance,
      },
   };
}
