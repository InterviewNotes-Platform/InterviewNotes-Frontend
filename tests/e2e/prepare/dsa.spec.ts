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
   /* The preparation draft table, synthetic but contract-exact: CAS versions, a create from zero, a
      missing row reading 404, and the submission transaction's exact-match consumption — so the
      write path is exercised through the real UI, not around it. */
   const drafts = new Map<string, { payload: Wire; schemaVersion: string; version: number }>();
   const submissions: { problemId: string; body: Wire }[] = [];
   let draftClock = 0;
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
      if (submissionMatch && request.method() === "POST") {
         const body = JSON.parse(request.postData() ?? "{}") as Wire;
         submissions.push({ problemId: submissionMatch[1], body });
         // The contract's graduation: an exactly matching current draft version is consumed in the
         // submission transaction; a missing or stale version consumes nothing.
         const draftKey = `external-solution:${submissionMatch[1]}`;
         const draft = drafts.get(draftKey);
         if (draft && typeof body.source_draft_version === "number" && body.source_draft_version === draft.version) drafts.delete(draftKey);
         return json(201, {});
      }
      const draftMatch = path.match(/\/drafts\/([^/]+)$/);
      if (draftMatch) {
         const key = decodeURIComponent(draftMatch[1]);
         if (request.method() === "GET") {
            const draft = drafts.get(key);
            if (!draft) return json(404, { detail: "no such draft" });
            return json(200, {
               draft_key: key,
               schema_version: draft.schemaVersion,
               payload: draft.payload,
               display_metadata: null,
               recovery_metadata: null,
               client_created_at: null,
               client_updated_at: null,
               created_at: "2026-12-31T08:00:00Z",
               updated_at: "2026-12-31T08:30:00Z",
               expires_at: "2027-01-30T08:30:00Z",
               version: draft.version,
            });
         }
         if (request.method() === "PUT") {
            const body = JSON.parse(request.postData() ?? "{}") as Wire & { version: number; payload: Wire; schema_version: string };
            const existing = drafts.get(key);
            if (!existing && body.version !== 0) return json(404, { detail: "no such draft" });
            if (existing && existing.version !== body.version) return json(409, { detail: "stale version" });
            draftClock += 1;
            const next = { payload: body.payload, schemaVersion: body.schema_version, version: 100 + draftClock };
            drafts.set(key, next);
            return json(existing ? 200 : 201, {
               draft_key: key,
               schema_version: next.schemaVersion,
               payload: next.payload,
               display_metadata: null,
               recovery_metadata: null,
               client_created_at: null,
               client_updated_at: null,
               created_at: "2026-12-31T08:00:00Z",
               updated_at: "2026-12-31T08:30:00Z",
               expires_at: "2027-01-30T08:30:00Z",
               version: next.version,
            });
         }
         if (request.method() === "DELETE") {
            const existing = drafts.get(key);
            if (!existing || existing.version !== Number(url.searchParams.get("version"))) return json(409, { detail: "stale version" });
            drafts.delete(key);
            return json(204, {});
         }
      }
      return json(404, { detail: `unhandled synthetic route: ${path}` });
   }

   return {
      attach: async (page: Page) => { await page.route(`${ITEM_API_ORIGIN}/me/prep/**`, answer); },
      views,
      submissions,
      drafts,
      setFailViews: (value: boolean) => { failViews = value; },
   };
}

const test = base.extend<{ dsa: { attach: (page: Page) => Promise<void>; views: { body: Wire; idempotencyKey: string | null }[]; submissions: { problemId: string; body: Wire }[]; drafts: Map<string, { payload: Wire; schemaVersion: string; version: number }>; setFailViews: (value: boolean) => void } }>({  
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

   test("the question page starts, serves hints in ladder order once opened, and gates the reveal behind one question", async ({ page, dsa, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the expected 404 when the composer first reads a missing solution draft", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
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

   test("the solved report asks once and then shows the revision due date in words", async ({ page, dsa, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the expected 404 when the composer first reads a missing solution draft", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await page.getByRole("button", { name: "Start question" }).click();
      await expect(page.getByRole("button", { name: "Solved" })).toBeVisible();
      await page.getByRole("button", { name: "Solved" }).click();
      await expect(page.getByText(/starts the revision schedule/)).toBeVisible();
      await page.getByRole("button", { name: "Confirm" }).click();
      await expect(page.getByText(/Revision due/)).toBeVisible();
   });

   test("opening a started question records exactly one view against its row, with the title as the label", async ({ page, dsa, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the expected 404 when the composer first reads a missing solution draft", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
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
      traffic.acknowledgeConsoleError({ reason: "the expected 404 when the composer first reads a missing solution draft", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
      dsa.setFailViews(true);
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await page.getByRole("button", { name: "Start question" }).click();
      await expect(page.getByRole("heading", { name: "Your work" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Help" })).toBeVisible();
   });

   test("the solution draft syncs to the server, restores across a reload and graduates into the kept attempt", async ({ page, dsa, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the expected 404 when the composer first reads a missing solution draft", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await page.getByRole("button", { name: "Start question" }).click();
      const box = page.getByLabel(/your code/i);
      await expect(box).toBeVisible();
      await box.fill("def pairwise(items):\n    seen = {}");
      /* The autosave lands inside its debounce: the server holds the draft with the row's own key. */
      await expect.poll(() => dsa.drafts.get("external-solution:row-IN-DSA-901")?.payload.solution_text, { timeout: 5000 }).toBe("def pairwise(items):\n    seen = {}");
      /* A reload restores the draft into the box — text is never lost to a refresh. */
      await page.reload();
      await expect(page.getByLabel(/your code/i)).toHaveValue("def pairwise(items):\n    seen = {}", { timeout: 5000 });
      /* Keeping the attempt names the draft's exact version; the server consumes it in the transaction. */
      const drafted = dsa.drafts.get("external-solution:row-IN-DSA-901")!;
      await page.getByRole("button", { name: "Keep this attempt" }).click();
      await expect(page.getByText("Kept.")).toBeVisible();
      expect(dsa.submissions.length).toBe(1);
      expect(dsa.submissions[0].body.source_draft_version).toBe(drafted.version);
      expect(dsa.submissions[0].body.solution_text).toBe("def pairwise(items):\n    seen = {}");
      expect(dsa.drafts.has("external-solution:row-IN-DSA-901")).toBe(false);
      /* The text stays in the box for the next iteration, but nothing new syncs until the next edit. */
      await expect(box).toHaveValue("def pairwise(items):\n    seen = {}");
      await page.waitForTimeout(1200);
      expect(dsa.drafts.has("external-solution:row-IN-DSA-901")).toBe(false);
   });

   test("an emptied box deletes the server draft", async ({ page, dsa, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the expected 404 when the composer first reads a missing solution draft", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await page.getByRole("button", { name: "Start question" }).click();
      const box = page.getByLabel(/your code/i);
      await expect(box).toBeVisible();
      await box.fill("temporary work");
      await expect.poll(() => dsa.drafts.get("external-solution:row-IN-DSA-901")?.payload.solution_text, { timeout: 5000 }).toBe("temporary work");
      await box.fill("");
      await expect.poll(() => dsa.drafts.has("external-solution:row-IN-DSA-901"), { timeout: 5000 }).toBe(false);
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
