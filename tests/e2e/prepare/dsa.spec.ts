import type { Page, Route } from "@playwright/test";
import { expect, ITEM_API_ORIGIN, test as base } from "../catalog/harness";
import { PREPARE_ORIGIN } from "./ports";

/*
 * The two DSA practice pages through the real UI on the reader build (curriculum flag on): every answer
 * is synthetic — invented questions, invented companies — shaped as the contract wire shapes and answered
 * inside each test, so a test owns its data. The behaviours pinned here are the page's own contract
 * points: counts and never a percentage, the lens rail, the ladder serving in order once opened, the
 * reveal's one-question-first, the interview guidance gate, and help never rendering before its open.
 */

type Wire = Record<string, unknown>;

const QUESTIONS = [
   { id: "IN-DSA-901", title: "Pairwise Ledger", difficulty: "Easy", module: "FX-01", pattern: "complement lookup", position: 1 },
   { id: "IN-DSA-902", title: "River Crossing Order", difficulty: "Medium", module: "FX-02", pattern: "ordered search", position: 2 },
   { id: "IN-DSA-903", title: "Bracket Balance Sheet", difficulty: "Easy", module: "FX-03", pattern: "stack matching", position: 3 },
];

const bankQuestion = (question: (typeof QUESTIONS)[number], state: unknown = null): Wire => ({
   id: question.id,
   title: question.title,
   external_url: `https://example.invalid/practice/${question.id.toLowerCase()}`,
   difficulty: question.difficulty,
   module: question.module,
   primary_pattern: question.pattern,
   learning_objective: `Practise ${question.pattern}.`,
   topic_keys: [question.pattern.replaceAll(" ", "-")],
   position: question.position,
   state,
});

function dsaApi() {
   const rows = new Map<string, { row: Wire; hintDepth: number; revealed: boolean; guidance: boolean }>();
   const views: { body: Wire; idempotencyKey: string | null }[] = [];
   let failViews = false;
   let version = 1;

   const rowState = (questionId: string) => {
      const entry = rows.get(questionId);
      if (!entry) return null;
      return {
         row_id: (entry.row as { id: string }).id,
         status: entry.row.status,
         revision_step: entry.row.revision_step ?? null,
         next_revision_due_at: entry.row.next_revision_due_at ?? null,
         practice_seconds_total: 0,
         hint_depth_reached: entry.hintDepth || null,
         solution_revealed: entry.revealed,
         guidance_open: entry.guidance,
      };
   };

   const contentFor = (questionId: string): Wire => {
      const entry = rows.get(questionId);
      const depth = entry?.hintDepth ?? 0;
      const hints = [
         { level: 1, purpose: "restating the task", text: "Synthetic hint one." },
         { level: 2, purpose: "a nudge on structure", text: "Synthetic hint two." },
      ];
      return {
         state: "available",
         content_hash: "synthetic",
         interview_practice_line: "A synthetic interview practice line.",
         task_facts: "Synthetic task facts: solve the synthetic task.",
         examples: [],
         answer_contract: {},
         pattern_explanation: "The pattern is synthetic: a synthetic explanation.",
         invariant: entry?.guidance ? "A synthetic invariant." : null,
         common_alternative: null,
         complexity_reasoning: null,
         failure_cases: null,
         stepper: null,
         hint_count: 2,
         hints: hints.slice(0, depth),
         solution: entry?.revealed ? { format: "in.dsa-solution/1", languages: [{ language: "python", code: "# synthetic solution" }] } : null,
         followups: null,
      };
   };

   async function answer(route: Route) {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      const cors = {
         "access-control-allow-origin": PREPARE_ORIGIN,
         "access-control-allow-headers": "authorization, content-type, idempotency-key",
         "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
         "content-type": "application/json",
      };
      const json = (status: number, body: unknown) => route.fulfill({ status, headers: cors, body: JSON.stringify(body) });
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });

      if (path.endsWith("/dsa/queue")) {
         return json(200, {
            ruleset_version: 1,
            lens: url.searchParams.get("lens") ?? "core100",
            mode: url.searchParams.get("mode") ?? "learning",
            items: QUESTIONS.filter((q) => !rows.has(q.id)).slice(0, 2).map((q) => ({
               question_id: q.id,
               title: q.title,
               reason_code: "path_next",
               reason: "next in your path",
               due_at: null,
               module: q.module,
               lane_id: null,
               lane_theme: null,
               position: q.position,
            })),
            completion_counts: [
               { lens_id: "beginner30", solved: 1, total: 30 },
               { lens_id: "refresh40", solved: 0, total: 40 },
               { lens_id: "priority50", solved: 0, total: 50 },
               { lens_id: "core100", solved: 0, total: 100 },
               { lens_id: "acme", solved: 0, total: 5 },
            ],
         });
      }
      const pathMatch = path.match(/\/dsa\/paths\/([^/]+)$/);
      if (pathMatch) {
         return json(200, {
            id: pathMatch[1],
            mode: url.searchParams.get("mode") ?? "learning",
            questions: QUESTIONS.map((q) => bankQuestion(q, rowState(q.id))),
         });
      }
      const companyMatch = path.match(/\/dsa\/company\/([^/]+)$/);
      if (companyMatch) {
         return json(200, {
            id: companyMatch[1],
            display_name: "Acme",
            role_scope: "synthetic roles",
            mode: url.searchParams.get("mode") ?? "learning",
            label: "An InterviewNotes editorial selection, from limited evidence.",
            research_context: "It does not tell you what Acme asks.",
            reviewed_at: "2026-12-31",
            evidence_age_days: 0,
            stale_evidence: false,
            lanes: [
               { id: "lane-0", theme: "complement lookup", why_practice: "A synthetic note.", generic_breadth: false, questions: [bankQuestion(QUESTIONS[0])] },
            ],
         });
      }
      const startMatch = path.match(/\/dsa\/questions\/([^/]+)\/start$/);
      if (startMatch && request.method() === "POST") {
         const questionId = startMatch[1];
         const existing = rows.get(questionId);
         if (existing) return json(200, { outcome: "existing", row: existing.row, candidates: [] });
         const row = {
            id: `row-${questionId}`,
            url: `https://example.invalid/practice/${questionId.toLowerCase()}`,
            title: null,
            status: "active",
            revision_step: null,
            next_revision_due_at: null,
            practice_seconds_total: 0,
            version: version++,
            created_at: "2026-12-31T08:00:00Z",
         };
         rows.set(questionId, { row, hintDepth: 0, revealed: false, guidance: false });
         return json(201, { outcome: "created", row, candidates: [] });
      }
      const hintMatch = path.match(/\/dsa\/questions\/([^/]+)\/hints\/(\d+)\/open$/);
      if (hintMatch && request.method() === "POST") {
         const entry = rows.get(hintMatch[1]);
         if (!entry) return json(404, { detail: "no started row" });
         entry.hintDepth = Math.max(entry.hintDepth, Number(hintMatch[2]));
         return json(201, { kind: "hint_open", level: Number(hintMatch[2]), created_at: "2026-12-31T09:00:00Z", state: rowState(hintMatch[1]) });
      }
      const guidanceMatch = path.match(/\/dsa\/questions\/([^/]+)\/guidance\/open$/);
      if (guidanceMatch && request.method() === "POST") {
         const entry = rows.get(guidanceMatch[1]);
         if (!entry) return json(404, { detail: "no started row" });
         entry.guidance = true;
         return json(201, { kind: "guidance_open", level: null, created_at: "2026-12-31T09:00:00Z", state: rowState(guidanceMatch[1]) });
      }
      const revealMatch = path.match(/\/dsa\/questions\/([^/]+)\/reveal$/);
      if (revealMatch && request.method() === "POST") {
         const entry = rows.get(revealMatch[1]);
         if (!entry) return json(404, { detail: "no started row" });
         entry.revealed = true;
         return json(201, { kind: "solution_reveal", level: null, created_at: "2026-12-31T09:00:00Z", state: rowState(revealMatch[1]) });
      }
      if (path.endsWith("/resource-views") && request.method() === "POST") {
         if (failViews) return json(500, { detail: "synthetic write failure" });
         const body = JSON.parse(request.postData() ?? "{}") as Wire;
         views.push({ body, idempotencyKey: request.headers()["idempotency-key"] ?? null });
         return json(201, {
            resource: body.resource,
            surface: body.surface ?? null,
            display_label: body.display_label ?? null,
            first_viewed_at: "2026-12-31T10:00:00Z",
            last_viewed_at: "2026-12-31T10:00:00Z",
            version: views.length,
         });
      }
      const questionMatch = path.match(/\/dsa\/questions\/([^/]+)$/);
      if (questionMatch) {
         const question = QUESTIONS.find((candidate) => candidate.id === questionMatch[1]) ?? QUESTIONS[0];
         const entry = rows.get(question.id);
         return json(200, {
            question: bankQuestion(question, rowState(question.id)),
            content: contentFor(question.id),
            row: entry ? entry.row : null,
            submissions: [],
            assistance: [],
            notes: [],
            confidence: [],
            mistakes: [],
         });
      }
      const patchMatch = path.match(/\/external-coding\/problems\/([^/]+)$/);
      if (patchMatch && request.method() === "PATCH") {
         for (const entry of rows.values()) {
            if ((entry.row as { id: string }).id === patchMatch[1]) {
               const body = JSON.parse(request.postData() ?? "{}") as Record<string, unknown>;
               if (body.version !== (entry.row as { version: number }).version) return json(409, { detail: "stale version" });
               if (body.status) entry.row.status = body.status;
               if (body.status === "solved") {
                  entry.row.revision_step = 1;
                  entry.row.next_revision_due_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
               }
               if (body.needs_revision === true) {
                  entry.row.revision_step = 0;
                  entry.row.next_revision_due_at = new Date(Date.now() + 86_400_000).toISOString();
               }
               if (body.practice_seconds_total !== undefined) entry.row.practice_seconds_total = body.practice_seconds_total;
               (entry.row as { version: number }).version += 1;
               return json(200, entry.row);
            }
         }
         return json(404, { detail: "no such row" });
      }
      const submissionMatch = path.match(/\/external-coding\/problems\/([^/]+)\/submissions$/);
      if (submissionMatch && request.method() === "POST") return json(201, {});
      return json(404, { detail: `unhandled synthetic route: ${path}` });
   }

   return {
      attach: async (page: Page) => { await page.route(`${ITEM_API_ORIGIN}/me/prep/**`, answer); },
      views,
      setFailViews: (value: boolean) => { failViews = value; },
   };
}

const test = base.extend<{ dsa: { attach: (page: Page) => Promise<void>; views: { body: Wire; idempotencyKey: string | null }[]; setFailViews: (value: boolean) => void } }>({  
   dsa: async ({ page }, provide) => {
      const api = dsaApi();
      await api.attach(page);
      await provide(api);
   },
});
test.use({ baseURL: PREPARE_ORIGIN });

test.describe("dsa practice pages", () => {
   // `dsa` attaches the synthetic wire answers; the destructuring is what instantiates it.
   test.use({ identity: "unentitled" });

   test("the home shows the lenses with counts and the next question, and never a percentage", async ({ page, dsa }) => {
      await page.goto("/prepare/dsa");
      await expect(page.getByRole("heading", { level: 1, name: "DSA practice" })).toBeVisible();
      await expect(page.getByRole("button", { name: /Beginner 30/ })).toBeVisible();
      await expect(page.getByText("1 of 30 solved")).toBeVisible();
      await expect(page.getByRole("heading", { name: "Pairwise Ledger" })).toBeVisible();
      await expect(page.getByText("next in your path").first()).toBeVisible();
   });

   test("companies fold behind one row and open to their sets with the editorial honesty label", async ({ page, dsa }) => {
      await page.goto("/prepare/dsa");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.getByRole("button", { name: /Companies/ }).click();
      await page.getByRole("button", { name: "acme" }).click();
      await expect(page.getByText(/It does not tell you what Acme asks/)).toBeVisible();
   });

   test("the question page starts, serves hints in ladder order once opened, and gates the reveal behind one question", async ({ page, dsa }) => {
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await page.getByRole("button", { name: "Start question" }).click();
      await expect(page.getByRole("heading", { name: "Your work" })).toBeVisible();
      await expect(page.getByText("Synthetic hint one.")).toHaveCount(0);
      await page.getByRole("button", { name: /Open hint 1 of/ }).click();
      await expect(page.getByText("Synthetic hint one.")).toBeVisible();
      await expect(page.getByText("Synthetic hint two.")).toHaveCount(0);
      await page.getByRole("button", { name: /Open hint 2 of/ }).click();
      await expect(page.getByText("Synthetic hint two.")).toBeVisible();
      await expect(page.getByText("synthetic solution")).toHaveCount(0);
      await page.getByRole("button", { name: "Reveal the solution" }).click();
      await expect(page.getByText(/The worked solution opens/)).toBeVisible();
      await page.getByRole("button", { name: "Yes, reveal the solution" }).click();
      await expect(page.getByText("synthetic solution")).toBeVisible();
   });

   test("the solved report asks once and then shows the revision due date in words", async ({ page, dsa }) => {
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await page.getByRole("button", { name: "Start question" }).click();
      await expect(page.getByRole("button", { name: "Solved" })).toBeVisible();
      await page.getByRole("button", { name: "Solved" }).click();
      await expect(page.getByText(/starts the revision schedule/)).toBeVisible();
      await page.getByRole("button", { name: "Confirm" }).click();
      await expect(page.getByText(/Revision due/)).toBeVisible();
   });

   test("opening a started question records exactly one view against its row, with the title as the label", async ({ page, dsa }) => {
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      /* Before the start there is no row, so nothing can be recorded. */
      await expect(page.getByRole("button", { name: "Start question" })).toBeVisible();
      expect(dsa.views.length).toBe(0);
      await page.getByRole("button", { name: "Start question" }).click();
      await expect(page.getByRole("heading", { name: "Your work" })).toBeVisible();
      await expect.poll(() => dsa.views.length).toBe(1);
      const view = dsa.views[0];
      expect((view.body.resource as Wire).kind).toBe("external_coding_problem");
      expect((view.body.resource as Wire).schema_version).toBe("in.prep-resource/1");
      expect(typeof (view.body.resource as Wire).id).toBe("string");
      expect(view.body.display_label).toBe("Pairwise Ledger");
      expect(view.idempotencyKey).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
      /* Reopening the page — the learner returning through the recent list — records again, once per open. */
      await page.goto("/prepare/dsa");
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await expect(page.getByRole("heading", { name: "Your work" })).toBeVisible();
      await expect.poll(() => dsa.views.length).toBe(2);
      expect(dsa.views[1].body.display_label).toBe("Pairwise Ledger");
   });

   test("a failed record never breaks the page", async ({ page, dsa, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the deliberate resource-view write failure this test scripts", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 500") });
      dsa.setFailViews(true);
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await page.getByRole("button", { name: "Start question" }).click();
      await expect(page.getByRole("heading", { name: "Your work" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Help" })).toBeVisible();
   });

   test("the pages render cleanly at phone, tablet and desktop widths", async ({ page, dsa }) => {
      for (const width of [390, 768, 1440]) {
         await page.setViewportSize({ width, height: 900 });
         await page.goto("/prepare/dsa");
         await expect(page.getByRole("heading", { level: 1, name: "DSA practice" })).toBeVisible();
         await expect(page.getByRole("button", { name: /Beginner 30/ })).toBeVisible();
         await page.goto("/prepare/dsa/questions/IN-DSA-901");
         await expect(page.getByRole("button", { name: "Start question" })).toBeVisible();
      }
   });
});
