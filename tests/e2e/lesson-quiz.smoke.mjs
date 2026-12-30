// Standalone smoke for the lesson quiz player. Not part of `playwright test`.
// Run from the repo root: node tests/e2e/lesson-quiz.smoke.mjs   (SMOKE_SHOTS=<dir> also saves the screenshots)
// LOCAL only. Starts the fake catalog + auth server and one Next dev server (quiz flag on); the browser's quiz API
// calls are answered by a small in-memory service scripted here — no real backend, Supabase or learner is reached.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const fixture = JSON.parse(readFileSync(new URL("./catalog/fixture.json", import.meta.url), "utf8"));
const [API_PORT, AUTH_PORT, APP_PORT] = [3171, 3172, 3173];
const API = `http://127.0.0.1:${API_PORT}`;
const AUTH = `http://127.0.0.1:${AUTH_PORT}`;
const APP = `http://localhost:${APP_PORT}`;
const SHOTS = process.env.SMOKE_SHOTS;
const SLUG = "catalog-e2e-free";
const children = [];
const failures = [];

function start(command, args, env) {
   children.push(spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore", detached: true }));
}
function stopAll() {
   for (const { pid } of children) {
      try {
         process.kill(-pid, "SIGTERM");
      } catch {
         // already gone
      }
   }
}
async function waitFor(url) {
   for (let i = 0; i < 240; i++) {
      try {
         if ((await fetch(url, { redirect: "manual" })).status > 0) return;
      } catch {
         // not up yet
      }
      await new Promise((r) => setTimeout(r, 1000));
   }
   throw new Error(`${url} did not come up`);
}
function check(name, ok, detail = "") {
   console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
   if (!ok) failures.push(name);
}

// --- scripted in-memory quiz service: two final questions, exact lesson-quiz-api/0 wire shapes ---
function quizService() {
   const questions = [
      {
         question_id: "q1",
         placement: { kind: "final", position: "1" },
         stem: "What does a cache reduce?",
         type: "single_choice",
         candidate_answers: [
            { id: "a", text: "Repeated work" },
            { id: "b", text: "Network bandwidth" },
         ],
      },
      {
         question_id: "q2",
         placement: { kind: "final", position: "2" },
         stem: "What invalidates a cache entry?",
         type: "single_choice",
         candidate_answers: [
            { id: "a", text: "A time-to-live expiry" },
            { id: "b", text: "A cache hit" },
         ],
      },
   ];
   const correct = { q1: "a", q2: "a" };
   const answers = {
      q1: { a: "Exactly right.", b: "Bandwidth is not what a cache cuts." },
      q2: { a: "Yes — TTL expiry.", b: "A hit reads the cache; it does not invalidate." },
   };
   const explanations = { q1: "A cache stores results so repeated work is skipped.", q2: "Entries expire by TTL or explicit invalidation." };
   const state = { attemptId: null, attemptNo: 0, questionStates: {}, answerRows: [], reveals: [], completed: false, startedAt: null };
   function reset() {
      state.attemptNo += 1;
      state.attemptId = `att-${state.attemptNo}`;
      state.questionStates = {};
      state.answerRows = [];
      state.reveals = [];
      state.completed = false;
      state.startedAt = "2026-12-23T00:00:00Z";
   }
   function counts() {
      const states = Object.values(state.questionStates);
      return {
         resolved: states.filter((q) => q.resolved).length,
         correct: states.filter((q) => q.latest_correct).length,
         submitted: states.filter((q) => q.submission_count > 0).length,
      };
   }
   function attempt() {
      const c = counts();
      return {
         attempt_id: state.attemptId,
         state: state.completed ? "completed" : "in_progress",
         final_question_count: 2,
         submitted_final_question_count: c.submitted,
         resolved_final_question_count: c.resolved,
         correct_final_question_count: c.correct,
         started_at: state.startedAt,
         completed_at: state.completed ? "2026-12-23T00:30:00Z" : null,
         abandoned_at: null,
      };
   }
   function markResolved() {
      if (questions.every((q) => state.questionStates[q.question_id]?.resolved)) state.completed = true;
   }
   return {
      shell() {
         return {
            contract_version: "lesson-quiz-api/0",
            quiz_id: "quiz-demo",
            lesson_id: "lesson.catalog-e2e-free",
            title: "End of lesson quiz",
            questions,
            final_question_count: 2,
            section_check_count: 0,
            quiz_retry_available: true,
            progress: {
               active_attempt: state.attemptId && !state.completed ? attempt() : null,
               active_attempt_artifact_is_current: state.attemptId && !state.completed ? true : null,
               latest_completed_attempt: state.completed ? attempt() : null,
               lesson_completed: state.completed,
            },
         };
      },
      start() {
         reset();
         return { contract_version: "lesson-quiz-api/0", created: true, quiz_retry_available: true, attempt: attempt() };
      },
      detail() {
         const c = counts();
         return {
            contract_version: "lesson-quiz-api/0",
            quiz_retry_available: true,
            attempt: attempt(),
            questions,
            question_states: Object.values(state.questionStates),
            answers: state.answerRows,
            reveals: state.reveals,
            reviews: state.completed
               ? questions.map((q) => ({
                    question_id: q.question_id,
                    correct_choice_ids: [correct[q.question_id]],
                    feedback_by_answer: answers[q.question_id],
                    explanation: explanations[q.question_id],
                    revealed_at: null,
                 }))
               : null,
         };
      },
      submit(questionId, choiceIds) {
         const chosen = choiceIds[0] || "";
         const isCorrect = correct[questionId] === chosen;
         const existing = state.questionStates[questionId];
         const count = (existing?.submission_count || 0) + 1;
         state.questionStates[questionId] = {
            question_id: questionId,
            submission_count: count,
            latest_choice_ids: choiceIds,
            latest_correct: isCorrect,
            first_submission_correct: count === 1 ? isCorrect : existing.first_submission_correct,
            answer_revealed: existing?.answer_revealed || false,
            resolved: isCorrect || (existing?.answer_revealed ?? false),
         };
         state.answerRows.push({
            question_id: questionId,
            submission_index: count,
            choice_ids: choiceIds,
            correct: isCorrect,
            feedback_by_answer: answers[questionId],
            explanation: explanations[questionId],
            submitted_at: `2026-12-23T00:${String(count).padStart(2, "0")}:00Z`,
         });
         markResolved();
         return {
            contract_version: "lesson-quiz-api/0",
            quiz_retry_available: true,
            attempt: attempt(),
            evaluation: { question_id: questionId, choice_ids: choiceIds, correct: isCorrect, feedback_by_answer: answers[questionId], explanation: explanations[questionId] },
            lesson_completed: state.completed,
         };
      },
      reveal(questionId) {
         const existing = state.questionStates[questionId];
         state.questionStates[questionId] = {
            question_id: questionId,
            submission_count: existing?.submission_count || 0,
            latest_choice_ids: existing?.latest_choice_ids || [],
            latest_correct: existing?.latest_correct ?? false,
            first_submission_correct: existing?.first_submission_correct ?? false,
            answer_revealed: true,
            resolved: true,
         };
         state.reveals = state.reveals.filter((r) => r.question_id !== questionId);
         const record = { question_id: questionId, correct_choice_ids: [correct[questionId]], feedback_by_answer: answers[questionId], explanation: explanations[questionId], revealed_at: "2026-12-23T00:20:00Z" };
         state.reveals.push(record);
         markResolved();
         return { contract_version: "lesson-quiz-api/0", quiz_retry_available: true, attempt: attempt(), reveal: record, lesson_completed: state.completed };
      },
   };
}

async function main() {
   start("node", ["tests/e2e/catalog/fake-api.mjs", String(API_PORT), String(AUTH_PORT)], {});
   start("npx", ["next", "dev", "--webpack", "-p", String(APP_PORT)], {
      NEXT_DIST_DIR: `.next-smoke-${APP_PORT}`,
      NEXT_TELEMETRY_DISABLED: "1",
      API_URL: API,
      NEXT_PUBLIC_API_URL: API,
      CATALOG_PREVIEW_TOKEN: "",
      NEXT_PUBLIC_SUPABASE_URL: AUTH,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "smoke-key",
      NEXT_PUBLIC_LEARNING_QUIZZES_ENABLED: "true",
   });
   await Promise.all([waitFor(`${API}/health`), waitFor(`${APP}/login`)]);
   const browser = await chromium.launch();

   async function newPage(width, scheme, service) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
      await context.route("**/catalog/items/lesson/**", (route) => {
         const url = new URL(route.request().url());
         const path = url.pathname;
         const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
         if (path.endsWith("/quiz") && route.request().method() === "GET") return json(service.shell());
         if (path.endsWith("/quiz/attempts") && route.request().method() === "POST") return json(service.start(), 201);
         if (path.includes("/quiz/attempts/") && !path.includes("/answers") && !path.includes("/reveals") && route.request().method() === "GET") return json(service.detail());
         if (path.endsWith("/answers") && route.request().method() === "POST") {
            const body = JSON.parse(route.request().postData() || "{}");
            return json(service.submit(body.question_id, body.choice_ids || []), 201);
         }
         const reveals = path.match(/\/questions\/(q[12])\/reveal$/);
         if (reveals && route.request().method() === "POST") return json(service.reveal(reveals[1]), 201);
         if (path.endsWith("/quiz/evaluations") && route.request().method() === "POST") {
            const body = JSON.parse(route.request().postData() || "{}");
            const result = service.submit(body.question_id, body.choice_ids || []);
            return json({ contract_version: "lesson-quiz-api/0", evaluation: result.evaluation, progress_recorded: false }, 201);
         }
         if (path.endsWith("/quiz/reveals") && route.request().method() === "POST") {
            const body = JSON.parse(route.request().postData() || "{}");
            const result = service.reveal(body.question_id);
            return json({ contract_version: "lesson-quiz-api/0", reveal: result.reveal, progress_recorded: false }, 201);
         }
         return route.fallback();
      });
      const page = await context.newPage();
      return { context, page };
   }

   async function flow(width, scheme) {
      const label = `quiz ${width} ${scheme}`;
      const service = quizService();
      const { context, page } = await newPage(width, scheme, service);
      try {
         await page.goto(`${APP}/lessons/catalog-e2e-free`);
         const section = page.locator("[data-quiz-section]");
         await section.getByRole("heading", { name: "End of lesson quiz" }).waitFor();
         check(`${label}: quiz section mounts inside the lesson reader`, true);
         // correctness must not be visible before submission
         const beforeText = await section.innerText();
         check(`${label}: no correctness is visible before submitting`, !/correct|incorrect/i.test(beforeText.replace(/End of lesson quiz|Check answer|Check what you remember/gi, "")));
         await section.getByRole("button", { name: "Start the quiz" }).click();
         await section.getByText("What does a cache reduce?").waitFor();
         check(`${label}: question one of two shows`, (await section.getByText("Question 1 of 2").count()) === 1);
         // selection alone never submits
         await section.getByLabel("Repeated work").check();
         await new Promise((r) => setTimeout(r, 600));
         check(`${label}: selecting alone never evaluates`, (await section.locator(".qz-note").count()) === 0);
         await section.getByRole("button", { name: "Check answer" }).click();
         await section.getByText("Right").waitFor();
         check(`${label}: correct feedback shows`, true);
         await section.getByRole("button", { name: "Continue" }).click();
         await section.getByText("What invalidates a cache entry?").waitFor();
         // wrong answer path
         await section.getByLabel("A cache hit").check();
         await section.getByRole("button", { name: "Check answer" }).click();
         await section.getByText("Not quite").waitFor();
         check(`${label}: incorrect feedback uses the chosen answer wording`, (await section.getByText("A hit reads the cache; it does not invalidate.").count()) === 1);
         check(`${label}: Try again and Show the answer are offered`, (await section.getByRole("button", { name: "Try again" }).count()) === 1 && (await section.getByRole("button", { name: "Show the answer" }).count()) === 1);
         // The hold-back: the explanation is held until the question is settled — the wrong pick shows nothing of it.
         check(`${label}: the explanation is held back until the question settles`, (await section.getByText("Entries expire by TTL or explicit invalidation.").count()) === 0);
         await section.getByRole("button", { name: "Show the answer" }).click();
         await section.getByText("The answer").waitFor();
         check(`${label}: reveal shows the answer explicitly, explanation beside it`, (await section.getByText("Entries expire by TTL or explicit invalidation.").count()) === 1);
         await section.getByRole("button", { name: "Continue" }).click();
         await section.getByText("Quiz finished").waitFor();
         check(`${label}: completion summary shows after the last question`, true);
         // The end view IS the review: one row a question, its word in the margin, opening to the learner's
         // own choice, the answer and the why — never a separate screen.
         check(`${label}: the score stays with the words beside it`, (await section.getByText("1 of 2 correct.").count()) === 1 && (await section.getByText("Right").count()) >= 1 && (await section.getByText("Answer shown").count()) === 1);
         await section.locator("[data-quiz-end-row] summary").first().click();
         check(`${label}: a row opens to the answer and the why`, (await section.getByText("Answer", { exact: true }).count()) >= 1 && (await section.getByText("You chose").count()) >= 1);
         if (SHOTS) await page.screenshot({ path: `${SHOTS}/quiz-${width}-${scheme}.png`, fullPage: true });
         // audits
         const axe = await new AxeBuilder({ page }).include("[data-quiz-section]").analyze();
         const serious = axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
         check(`${label}: no serious axe violations in the quiz section`, serious.length === 0, serious.map((v) => v.id).join(", "));
         const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
         check(`${label}: no horizontal overflow`, !overflow);
      } finally {
         await context.close();
      }
   }

   try {
      await flow(390, "light");
      await flow(768, "light");
      await flow(1280, "light");
      await flow(1280, "dark");
   } catch (error) {
      console.log(`FAIL harness — ${error.message}`);
      failures.push("harness");
   } finally {
      await browser.close();
      stopAll();
   }
   console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
   process.exit(failures.length ? 1 : 0);
}

await main();
