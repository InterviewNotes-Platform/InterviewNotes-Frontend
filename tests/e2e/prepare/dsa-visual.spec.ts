import { expect, ITEM_API_ORIGIN, test as base } from "../catalog/harness";
import { PREPARE_ORIGIN } from "./ports";

/*
 * The rendered-UI evidence pass for the two DSA pages: screenshots at the three policy widths in
 * light and dark, reviewed by eye in the PR rather than asserted pixel-by-pixel. Same synthetic
 * wire answers as the behaviour spec — invented questions, never a curriculum fact.
 */
import type { Page, Route } from "@playwright/test";

const QUESTIONS = [
   { id: "IN-DSA-901", title: "Pairwise Ledger", difficulty: "Easy", module: "FX-01", pattern: "complement lookup", position: 1 },
   { id: "IN-DSA-902", title: "River Crossing Order", difficulty: "Medium", module: "FX-02", pattern: "ordered search", position: 2 },
];

function attach(page: Page) {
   const rows = new Map<string, { row: Record<string, unknown>; hintDepth: number; revealed: boolean; guidance: boolean }>();
   const answer = async (route: Route) => {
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
            lens: "beginner30",
            mode: "learning",
            items: [
               { question_id: "IN-DSA-901", title: "Pairwise Ledger", reason_code: "path_next", reason: "next in your path", due_at: null, module: "FX-01", lane_id: null, lane_theme: null, position: 1 },
               { question_id: "IN-DSA-902", title: "River Crossing Order", reason_code: "path_next", reason: "next in your path", due_at: null, module: "FX-02", lane_id: null, lane_theme: null, position: 2 },
            ],
            completion_counts: [
               { lens_id: "beginner30", solved: 4, total: 30 },
               { lens_id: "refresh40", solved: 0, total: 40 },
               { lens_id: "priority50", solved: 0, total: 50 },
               { lens_id: "core100", solved: 0, total: 100 },
               { lens_id: "acme", solved: 0, total: 5 },
            ],
         });
      }
      if (path.match(/\/dsa\/paths\//)) {
         return json(200, {
            id: "beginner30",
            mode: "learning",
            questions: QUESTIONS.map((q) => ({
               id: q.id,
               title: q.title,
               external_url: "https://example.invalid/x",
               difficulty: q.difficulty,
               module: q.module,
               primary_pattern: q.pattern,
               learning_objective: `Practise ${q.pattern}.`,
               topic_keys: [q.pattern.replaceAll(" ", "-")],
               position: q.position,
               state: q.id === "IN-DSA-901" ? { row_id: "row-1", status: "active", revision_step: null, next_revision_due_at: null, practice_seconds_total: 0, hint_depth_reached: 1, solution_revealed: false, guidance_open: false } : null,
            })),
         });
      }
      if (path.match(/\/dsa\/questions\/IN-DSA-901\/start/)) {
         if (!rows.has("IN-DSA-901")) {
            rows.set("IN-DSA-901", {
               row: { id: "row-1", url: "https://example.invalid/x", title: null, status: "active", revision_step: null, next_revision_due_at: null, practice_seconds_total: 0, version: 1, created_at: "2026-12-31T08:00:00Z" },
               hintDepth: 0,
               revealed: false,
               guidance: false,
            });
         }
         return json(201, { outcome: "created", row: rows.get("IN-DSA-901")!.row, candidates: [] });
      }
      if (path.match(/\/dsa\/questions\/IN-DSA-901$/)) {
         const entry = rows.get("IN-DSA-901");
         return json(200, {
            question: {
               id: "IN-DSA-901",
               title: "Pairwise Ledger",
               external_url: "https://example.invalid/x",
               difficulty: "Easy",
               module: "FX-01",
               primary_pattern: "complement lookup",
               learning_objective: "Practise complement lookup.",
               topic_keys: ["complement-lookup"],
               position: 1,
               state: entry ? { row_id: "row-1", status: "active", revision_step: null, next_revision_due_at: null, practice_seconds_total: 0, hint_depth_reached: entry.hintDepth || null, solution_revealed: entry.revealed, guidance_open: entry.guidance } : null,
            },
            content: {
               state: "available",
               content_hash: "synthetic",
               interview_practice_line: "A synthetic interview practice line.",
               task_facts: "Synthetic task facts: solve the synthetic task with the synthetic input.",
               examples: [],
               answer_contract: {},
               pattern_explanation: "The pattern is complement lookup: a synthetic explanation of the synthetic pattern.",
               invariant: entry?.guidance ? "A synthetic invariant." : null,
               common_alternative: null,
               complexity_reasoning: null,
               failure_cases: null,
               stepper: null,
               hint_count: 2,
               hints: entry ? [{ level: 1, purpose: "restating the task", text: "Synthetic hint one." }].slice(0, entry.hintDepth) : [],
               solution: null,
               followups: null,
            },
            row: entry ? entry.row : null,
            submissions: [],
            assistance: [],
            notes: [],
            confidence: [],
            mistakes: [],
         });
      }
      const patchMatch = path.match(/\/external-coding\/problems\/row-1$/);
      if (patchMatch && request.method() === "PATCH") {
         const entry = rows.get("IN-DSA-901");
         const patchBody = request.postDataJSON() as Record<string, unknown>;
         // The server computes the ladder: a solved report lands the first due date seven days out.
         if (patchBody.status === "solved" && entry && !patchBody.next_revision_due_at) {
            patchBody.revision_step = 0;
            patchBody.next_revision_due_at = new Date(Date.now() + 7 * 86_400_000).toISOString();
         }
         if (entry) Object.assign(entry.row, patchBody, { version: (entry.row.version as number) + 1 });
         return json(200, entry ? { ...entry.row } : {});
      }
      const hintMatch = path.match(/\/dsa\/questions\/IN-DSA-901\/hints\/(\d+)\/open$/);
      if (hintMatch) {
         const entry = rows.get("IN-DSA-901");
         if (entry) entry.hintDepth = Math.max(entry.hintDepth, Number(hintMatch[1]));
         return json(201, { kind: "hint_open", level: Number(hintMatch[1]), created_at: "2026-12-31T09:00:00Z", state: {} });
      }
      return json(200, {});
   };
   return page.route(`${ITEM_API_ORIGIN}/me/prep/**`, answer);
}

const test = base.extend<{ visualDsa: object }>({
   visualDsa: async ({ page }, provide) => {
      await attach(page);
      await provide({});
   },
});
test.use({ baseURL: PREPARE_ORIGIN, identity: "unentitled" });

test("screenshots of both pages at the three widths in light and dark", async ({ page, visualDsa }, testInfo) => {
   void visualDsa;
   test.setTimeout(120000);
   for (const width of [390, 768, 1440]) {
      for (const scheme of ["light", "dark"] as const) {
         await page.setViewportSize({ width, height: 1000 });
         await page.emulateMedia({ colorScheme: scheme });
         await page.goto("/prepare/dsa");
         await expect(page.getByRole("heading", { level: 1, name: "DSA practice" })).toBeVisible();
         await expect(page.getByText("4 of 30 solved")).toBeVisible();
         await page.screenshot({ path: testInfo.outputPath(`home-${width}-${scheme}.png`), fullPage: true });
      }
   }
   // The row persists once started, so the question pass starts it once and then walks the widths.
   await page.goto("/prepare/dsa/questions/IN-DSA-901");
   await page.getByRole("button", { name: "Start question" }).click();
   await expect(page.getByRole("heading", { name: "Your report" })).toBeVisible();
   for (const width of [390, 768, 1440]) {
      for (const scheme of ["light", "dark"] as const) {
         await page.setViewportSize({ width, height: 1000 });
         await page.emulateMedia({ colorScheme: scheme });
         await page.goto("/prepare/dsa/questions/IN-DSA-901");
         await expect(page.getByRole("heading", { name: "Your report" })).toBeVisible();
         await page.screenshot({ path: testInfo.outputPath(`question-${width}-${scheme}.png`), fullPage: true });
      }
   }
   // The due-date override editor: the row reports solved first, then the editor opens at each width.
   await page.goto("/prepare/dsa/questions/IN-DSA-901");
   await page.getByRole("button", { name: "Solved" }).click();
   await page.getByRole("button", { name: "Confirm" }).click();
   await expect(page.getByText(/Revision due/)).toBeVisible();
   for (const width of [390, 768, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ colorScheme: "light" });
      await page.goto("/prepare/dsa/questions/IN-DSA-901");
      await expect(page.getByText(/Revision due/)).toBeVisible();
      await page.getByRole("button", { name: "Change" }).click();
      await expect(page.getByLabel("Revision due")).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`question-due-override-${width}-light.png`), fullPage: true });
   }
});
