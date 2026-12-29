import type { APIRequestContext, Page } from "@playwright/test";
import { CANARY, PREVIEW_API_ORIGIN, PREVIEW_ORIGIN, canonical, expect, expectNoCanary, exposures, item, test, track } from "./harness";

// FE-3R Level-0 worked-design Study reader. Until the availability-aware Practice reference boundary exists, released hints,
// follow-ups, reference material and review material stay available behind closed native controls instead of being silently removed.
// Alternatives remain open static worked-design comparison material.
const ML = item("problem.p4-ml-complete");
const SD = item("problem.p4-sd-complete");
const ORDER = item("problem.p4-out-of-order");
const TODAY = item("problem.p4-today-only");
const STAGES = item("problem.p4-premium-stages");
const UNKNOWN = item("problem.p4-unknown-values");
const RICH = item("problem.catalog-t8-ml-walkthrough");
const SERVICE = item("problem.catalog-t8-sd-walkthrough");
const GATED = item("problem.catalog-t8-gated-walkthrough");
const LOCKED = item("problem.catalog-t8-locked-walkthrough");
const WALKTHROUGHS = track("catalog-t8-walkthrough");
const route = canonical(ML.id);
const rich = canonical(RICH.id);

const ML_CHAPTERS = [
   "Problem statement",
   "Requirements",
   "High-level design",
   "Low-level design",
   "ML reasoning",
   "Evaluation and scale",
   "Deep dives",
   "Trade-offs",
   "Follow-ups",
   "Reference solution and alternatives",
   "Seniority and self-review",
];
const SD_CHAPTERS = ["Problem statement", "Requirements", "High-level design", "Low-level design", "Evaluation and scale", "Deep dives", "Trade-offs", "Follow-ups", "Reference solution and alternatives", "Seniority and self-review"];
const PREPARATION = ["lesson.p2-t5-primer", "knowledge.p2-t6-embedding", "knowledge.p2-t6-attention", "knowledge.p2-t6-feature-store"];

const main = (page: Page) => page.getByRole("main");
const chapter = (page: Page, id: string) => main(page).locator(`section#${id}`);
const chapterHeadings = (page: Page) => main(page).locator('section[id^="study-"] > h2');
const sectionLinks = (page: Page) => main(page).getByRole("navigation", { name: "Worked design sections" });
const disclosure = (page: Page, id: string) => page.locator(`#${id} > details`);
const hintDisclosure = (page: Page, id: string) => page.locator(`#${id}`).locator("xpath=ancestor::details[1]");
const summary = (page: Page, id: string) => page.locator(`#${id} summary`);
const note = (page: Page) => main(page).locator("[role=note]:not([data-callout])");
const textOf = (id: string, section: string) => item(id).sections!.find((candidate) => candidate.id === section)!.text;
const firstLine = (id: string, section: string) => textOf(id, section).split("\n").find((line) => line && !line.startsWith(":::"))!;
const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
const visibleStudyText = async (page: Page, id: string, section: string) => expect(main(page).getByText(firstLine(id, section), { exact: false }).first()).toBeVisible();

// RD-1: this spec exercises the content itself, written before the depth control existed — Reference keeps every
// part visible, exactly the world those pins were written for. The control's own spec covers what hides when.
test.beforeEach(async ({ page }) => {
   await page.addInitScript(() => {
      try {
         window.localStorage.setItem("in-depth", "reference");
      } catch {
         // Storage can be refused; the pins then see Essentials instead, which is not what they mean.
      }
   });
});

test.describe("the Level-0 Study reader initial view", () => {
   for (const viewport of [
      { width: 390, height: 844 },
      { width: 1440, height: 900 },
   ]) {
      test.describe(`at ${viewport.width} px`, () => {
         test.use({ viewport });

         test.describe("the closed summary place (RD-1)", () => {
            test("the summary sits at the top of the Problem, before the chapters, with the warning in the visible title", async ({ page }) => {
               await page.goto(canonical(SD.id));
               const place = main(page).locator("[data-summary-place]");
               await expect(place).toHaveCount(1);
               const control = place.locator("summary");
               await expect(control).toContainText("In five lines"); await expect(control).toContainText("contains the worked answer");
               // The harness builds with practice off, so the place opens itself once hydrated (RD-1 §6.3) —
               // the worked answer in short is inside either way.
               await expect(place).toContainText("One primary index per feed entity");
               // It sits above the first chapter, and no chapter carries it.
               const order = await page.evaluate(() => {
                  const place = document.querySelector("[data-summary-place]");
                  const firstChapter = document.querySelector('section[id^="study-"]');
                  if (!place || !firstChapter) return null;
                  return place.compareDocumentPosition(firstChapter) & Node.DOCUMENT_POSITION_FOLLOWING ? "before" : "after";
               });
               expect(order).toBe("before");
               expect(await main(page).locator('section[id^="study-"]', { hasText: "One primary index per feed entity" }).count()).toBe(0);
            });

            test("is served open in this practice-off build, so the page never moves after loading (RD-1 §6.3)", async ({ request }) => {
               const html = await (await request.get(canonical(SD.id))).text();
               const marker = html.indexOf("data-summary-place");
               expect(marker).toBeGreaterThan(-1);
               // What the server knows never waits for hydration: practice is switched off in this build, so the
               // details element carries open in the served HTML. (A build where practice is possible serves it
               // closed — the unit pins render the server HTML both ways.)
               const tag = html.slice(html.lastIndexOf("<details", marker), html.indexOf(">", marker) + 1);
               expect(tag).toContain("open");
               expect(html).toContain("In five lines"); expect(html).toContain("contains the worked answer");
            });

            test("toggles natively without any JavaScript semantics, whatever the served state", async ({ page }) => {
               await page.goto(canonical(SD.id));
               const place = main(page).locator("[data-summary-place]");
               await expect(place).toHaveAttribute("open", "");
               await place.locator("summary").click();
               await expect(place).not.toHaveAttribute("open", "");
               await place.locator("summary").click();
               await expect(place).toHaveAttribute("open", "");
               await expect(place).toContainText("One primary index per feed entity");
            });

            test("the ML Problem carries its own summary in the same place", async ({ page }) => {
               await page.goto(route);
               const place = main(page).locator("[data-summary-place]");
               await expect(place).toHaveCount(1);
               await expect(place).toContainText("One ranking model over retrieval candidates");
            });

            test("a Problem without a summary has no summary place", async ({ page }) => {
               await page.goto(canonical(ORDER.id));
               expect(await main(page).locator("[data-summary-place]").count()).toBe(0);
            });

            // A summary withheld from this caller never reaches the page's sections at all — the server withholds it —
            // so the reader's one invariant is that no place renders; a locked summary is indistinguishable from absent
            // here by design. `problemSummary` never composes one either (studyChapters pins).
            test("a Problem whose summary is not released carries no summary place", async ({ page }) => {
               await page.goto(canonical(LOCKED.id));
               expect(await main(page).locator("[data-summary-place]").count()).toBe(0);
               expect(await main(page).getByText("In five lines", { exact: false }).count()).toBe(0);
            });

            test("a Problem whose summary is locked names it in the ordinary locked row — no box, no text of it", async ({ page }) => {
               await page.goto(canonical(item("problem.p4-locked-summary").id));
               expect(await main(page).locator("[data-summary-place]").count()).toBe(0);
               // The ordinary locked row discloses the withheld part: the Premium chip and the count, at its position.
               await expect(main(page).getByText("Premium").first()).toBeVisible();
               await expect(main(page).getByText(/1 part · about \d+ words/)).toBeVisible();
               expect(await main(page).getByText("P4 locked summary marker", { exact: false }).count()).toBe(0);
               expect(await page.content()).not.toContain("P4 locked summary marker");
            });

            // RD-1 design amendment (8117133369/4): the title is one line also at 390 — a small muted label, then
            // the muted rest; the chevron keeps its place. Measured, never assumed: the control's line count.
            test("the box title stays on one line, also at 390", async ({ page }) => {
               await page.goto(canonical(SD.id));
               const control = main(page).locator("[data-summary-place] summary");
               await expect(control).toBeVisible();
               const oneLine = await control.evaluate((element) => {
                  // Inline text on one line shares the baseline: the two pieces' bottoms sit within a few pixels
                  // whatever their font sizes. Wrapped, the second piece falls a full line below. (Range rect
                  // tops can never measure this: differently sized inline boxes have different tops even on one
                  // line — the earlier pin counted line fragments, not lines.)
                  const pieces = [...element.querySelectorAll("span:not([aria-hidden])")].map((span) => span.getBoundingClientRect());
                  if (pieces.length < 2) return true;
                  // One line: inline pieces on the same line overlap vertically whatever their font sizes;
                  // a wrapped second piece starts below the first piece's bottom, and they never overlap.
                  const [a, b] = pieces;
                  return a.top < b.bottom && b.top < a.bottom;
               });
               expect(oneLine).toBe(true);
            });

            // RD-1 design amendment (8117133369/5): the authored `-` lines render as a numbered list in the reader
            // serif, in the authored order, with no extra space after the last line.
            test("the summary body renders its authored lines as one numbered list", async ({ page }) => {
               await page.goto(canonical(SD.id));
               const place = main(page).locator("[data-summary-place]");
               const list = place.locator("ol");
               await expect(list).toHaveCount(1);
               await expect(list.locator("li")).toHaveCount(2);
               await expect(list.locator("li").first()).toContainText("One primary index per feed entity");
               await expect(list.locator("li").last()).toContainText("Candidate retrieval and ranking split");
               const serif = await list.evaluate((element) => getComputedStyle(element).fontFamily);
               expect(serif).toMatch(/Iowan|Palatino|Book Antiqua|Georgia|serif/);
               // No extra space after the last line: the list is the body's last element and carries no bottom margin.
               const margin = await list.evaluate((element) => getComputedStyle(element).marginBottom);
               expect(parseFloat(margin)).toBe(0);
            });
         });

test("shows the header, one reading column, the chapter bar and the static worked design", async ({ page }) => {
            await page.goto(route);
            await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(ML.title);
            await expect(chapterHeadings(page)).toHaveText(ML_CHAPTERS);
            await expect(sectionLinks(page).getByText("Study design")).toBeVisible();
            await expect(sectionLinks(page).getByRole("link", { name: "1. Problem statement" })).toHaveAttribute("href", "#study-problem");
            for (const id of ["prompt", "functional", "non-functional", "entities", "interfaces", "high-level-design", "objective", "evaluation", "decision-model", "level-expectations"]) {
               await visibleStudyText(page, ML.id, id);
            }
            // The converted scope leads render as labelled chip groups (FE-3R §3 item 2); the strike on exclusions is reinforced by the group label.
            const statement = chapter(page, "study-problem");
            await expect(statement.getByText("In scope", { exact: true })).toBeVisible();
            await expect(statement.getByText("Out of scope", { exact: true })).toBeVisible();
            await expect(statement.getByText("P4 ml scope marker", { exact: true })).toBeVisible();
            await expect(statement.getByText("budget pacing", { exact: true })).toBeVisible();
            await expect(statement, "the bold lead syntax never shows literally").not.toContainText("**In scope**");
            for (const id of ["clarify-freshness", "deep-dive-labels"]) await expect(disclosure(page, id), id).not.toHaveAttribute("open");
            expect(await overflows(page)).toBe(false);
            // The reading column, not the grid that carries it: since the practice card joined the layout the page's
            // first div is the two-column grid, and the invariant lives on the reading column inside it.
            const measure = await main(page).locator(":scope > div > div.max-w-reading").first().evaluate((element) => element.getBoundingClientRect().width);
            expect(measure).toBeLessThanOrEqual(760);
         });
      });
   }

   test("is server-rendered: every released Study section, including closed transitional material, is in the HTML", async ({ request }) => {
      const html = await (await request.get(route)).text();
      for (const id of ["prompt", "functional", "high-level-design", "objective", "deep-dive-labels", "decision-model", "level-expectations", "alt-two-tower"]) {
         expect(html, id).toContain(`id="${id}"`);
         expect(html, id).toContain(textOf(ML.id, id).split("\n")[0]);
      }
      for (const id of ["hint-frame", "hint-model", "follow-up-drift", "reference-design", "rubric-ml", "common-mistakes"]) expect(html, id).toContain(`id="${id}"`);
      for (const id of ["hint-frame", "hint-model", "follow-up-drift", "reference-design", "common-mistakes"]) expect(html, id).toContain(textOf(ML.id, id));
      expect(html).toContain("Whether the candidate chooses where each value is computed.");
      // RD-1: the closed summary place is served open in this practice-off build — by design, so the page
         // never moves after loading. The invariant this scan protects is unchanged: every OTHER disclosure
         // (hints, transitional material, references) is server-rendered closed.
         for (const tag of [...html.matchAll(/<details[^>]*\sopen[^>]*>/g)].map((match) => match[0])) expect(tag).toContain("data-summary-place");
   });

   for (const scheme of ["light", "dark"] as const) {
      for (const width of [390, 768, 1440]) {
         test(`FE-3R scope chips are readable in ${scheme} at ${width}`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await page.emulateMedia({ colorScheme: scheme });
            await page.goto(route);
            const statement = chapter(page, "study-problem");
            await statement.scrollIntoViewIfNeeded();
            await expect(statement.getByText("In scope", { exact: true })).toBeVisible();
            await expect(statement.getByText("Out of scope", { exact: true })).toBeVisible();
            await expect(statement.getByText("P4 ml scope marker", { exact: true })).toBeVisible();
            expect(await overflows(page)).toBe(false);
            await statement.screenshot({ path: `test-results/scope-chips-${scheme}-${width}.png` });
         });
      }
   }
});

test.describe("spine order and within-position grouping", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("an ML Problem shows ML reasoning in its spine position; a system-design Problem has no empty ML chapter", async ({ page }) => {
      await page.goto(route);
      await expect(chapterHeadings(page)).toHaveText(ML_CHAPTERS);
      await page.goto(canonical(SD.id));
      await expect(chapterHeadings(page)).toHaveText(SD_CHAPTERS);
      await expect(chapter(page, "study-ml-reasoning")).toHaveCount(0);
   });

   // R-03: a walkthrough, sources and the design quiz leave the open reading path and open on request — each is a
   // closed disclosure in its own spine chapter, while clarifications and rubric dimensions already were.
   test("reference material is closed: walkthrough, sources and the design quiz render as disclosures, not open sections", async ({ page }) => {
      await page.goto(canonical(SD.id));
      for (const id of ["walkthrough", "sources", "quiz"]) {
         await expect(disclosure(page, id), id).toHaveCount(1);
         await expect(disclosure(page, id), id).not.toHaveAttribute("open", "");
      }
      // ...inside their aligned spine chapters (D2/D4 alignment: depth_and_trade_offs carries the walkthrough and
      // the sources, self_review the quiz).
      await expect(chapter(page, "study-trade-offs").locator("#walkthrough")).toHaveCount(1);
      await expect(chapter(page, "study-trade-offs").locator("#sources")).toHaveCount(1);
      await expect(chapter(page, "study-seniority").locator("#quiz")).toHaveCount(1);
      // ...and they open on request.
      await disclosure(page, "quiz").locator("summary").click();
      await expect(disclosure(page, "quiz")).toHaveAttribute("open", "");
   });

   test("authored out of spine order, positions still read in spine order", async ({ page }) => {
      await page.goto(canonical(ORDER.id));
      await expect(chapterHeadings(page)).toHaveText(["Problem statement", "Requirements", "High-level design", "Trade-offs", "Follow-ups", "Reference solution", "Self-review"]);
   });

   test("high-level design precedes low-level design, and deep dives precede trade-offs, inside their positions", async ({ page }) => {
      await page.goto(route);
      const high = await chapter(page, "study-high-level-design").evaluate((element) => element.compareDocumentPosition(document.querySelector("#study-low-level-design")!));
      expect(high & 4).toBeTruthy();
      const deep = await chapter(page, "study-deep-dives").evaluate((element) => element.compareDocumentPosition(document.querySelector("#study-trade-offs")!));
      expect(deep & 4).toBeTruthy();
      await expect(summary(page, "deep-dive-labels")).toContainText("Label noise");
      await expect(chapter(page, "study-high-level-design").getByRole("heading", { level: 3, name: "Core entities" })).toBeVisible();
      await expect(chapter(page, "study-low-level-design").getByRole("heading", { level: 3 })).toHaveText(["Interfaces"]);
   });

   test("a Problem with today's core types reads finished, with only the reference the API released", async ({ page }) => {
      await page.goto(canonical(TODAY.id));
      await expect(chapterHeadings(page)).toHaveText(["Problem statement", "Requirements", "High-level design", "Reference solution"]);
      // This catalog build has Practice disabled: the handoff orients reading without promising a workspace that is not there.
      await expect(main(page).getByText(/Read the worked design here\./)).toBeVisible();
      await expect(main(page).getByText(/Practice interview starts in the separate interview workspace/)).toHaveCount(0);
      await expect(main(page).getByText(/Self-review|Follow-ups/)).toHaveCount(0);
      await expect(disclosure(page, "reference-design")).not.toHaveAttribute("open");
      await expect(sectionLinks(page).getByRole("link")).toHaveCount(4);
   });
});

test.describe("native study disclosures", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("one clarification or deep dive opens alone, stays open, and never opens another section", async ({ page }) => {
      await page.goto(route);
      await expect(disclosure(page, "clarify-freshness")).not.toHaveAttribute("open");
      await summary(page, "clarify-freshness").click();
      await expect(disclosure(page, "clarify-freshness")).toHaveAttribute("open");
      await expect(main(page).getByText("P4 ml answer marker. Minutes.")).toBeVisible();
      await expect(disclosure(page, "deep-dive-labels")).not.toHaveAttribute("open");

      await summary(page, "deep-dive-labels").click();
      await expect(disclosure(page, "deep-dive-labels")).toHaveAttribute("open");
      await expect(main(page).getByText(textOf(ML.id, "deep-dive-labels"))).toBeVisible();
      await expect(disclosure(page, "clarify-freshness")).toHaveAttribute("open");
   });

   test("every disclosure exposes a native heading summary at a keyboard-sized target", async ({ page }) => {
      await page.goto(route);
      for (const id of ["clarify-freshness", "deep-dive-labels"]) {
         await expect(summary(page, id).locator("h3")).toHaveCount(1);
         const box = await summary(page, id).boundingBox();
         expect(box!.height).toBeGreaterThanOrEqual(44);
      }
   });

   test("a reload returns disclosures to closed, with nothing kept", async ({ page }) => {
      await page.goto(route);
      await summary(page, "deep-dive-labels").click();
      await expect(disclosure(page, "deep-dive-labels")).toHaveAttribute("open");
      await page.reload();
      await expect(disclosure(page, "deep-dive-labels")).not.toHaveAttribute("open");
      // RD-1: the init script seeds the depth preference as initial state; clear it before measuring,
      // so the pin keeps its exact meaning — the interactions themselves write nothing.
      await page.evaluate(() => window.localStorage.removeItem("in-depth"));
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie.includes("deep"), location.hash])).toEqual([0, 0, false, ""]);
   });
});

test.describe("without JavaScript", () => {
   test.use({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });

   test("starts with disclosures closed and each opens from the keyboard", async ({ page }) => {
      await page.goto(route);
      await expect(disclosure(page, "clarify-freshness")).not.toHaveAttribute("open");
      await expect(disclosure(page, "deep-dive-labels")).not.toHaveAttribute("open");
      await summary(page, "deep-dive-labels").focus();
      await page.keyboard.press("Space");
      await expect(disclosure(page, "deep-dive-labels")).toHaveAttribute("open");
      await expect(main(page).getByText(textOf(ML.id, "deep-dive-labels"))).toBeVisible();
      await expect(disclosure(page, "clarify-freshness")).not.toHaveAttribute("open");
   });
});

test.describe("deep links", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("a fragment naming a deep dive opens only that disclosure and focuses its section", async ({ page }) => {
      await page.goto(`${route}#deep-dive-labels`);
      await expect(disclosure(page, "deep-dive-labels")).toHaveAttribute("open");
      await expect(disclosure(page, "clarify-freshness")).not.toHaveAttribute("open");
      await expect(page.locator("#deep-dive-labels")).toBeFocused();
   });

   test("a hash written after load opens the matching disclosure without a reload", async ({ page }) => {
      await page.goto(route);
      await expect(disclosure(page, "deep-dive-labels")).not.toHaveAttribute("open");
      await page.evaluate(() => {
         window.location.hash = "#deep-dive-labels";
      });
      await expect(disclosure(page, "deep-dive-labels")).toHaveAttribute("open");
      await expect(page.locator("#deep-dive-labels")).toBeFocused();
   });

   test("a fragment naming a nested follow-up branch opens its ancestors and focuses the branch", async ({ page }) => {
      await page.goto(`${route}#follow-up-drift-branch`);
      await expect(disclosure(page, "follow-up-drift")).toHaveAttribute("open");
      await expect(disclosure(page, "follow-up-drift-branch")).toHaveAttribute("open");
      await expect(page.locator("#follow-up-drift-branch")).toBeFocused();
      await expect(disclosure(page, "deep-dive-labels")).not.toHaveAttribute("open");
   });

   test("a fragment naming a hint inside a follow-up branch opens its parent and sequence without forcing the branch answer open", async ({ page }) => {
      await page.goto(`${canonical(SD.id)}#hint-follow-up`);
      await expect(disclosure(page, "follow-up-lag")).toHaveAttribute("open");
      await expect(disclosure(page, "follow-up-lag-branch")).not.toHaveAttribute("open");
      await expect(hintDisclosure(page, "hint-follow-up")).toHaveAttribute("open");
      await expect(main(page).getByText(textOf(SD.id, "hint-follow-up"))).toBeVisible();
   });

   test("a fragment naming absent material opens nothing", async ({ page }) => {
      await page.goto(`${route}#not-in-this-problem`);
      await expect(disclosure(page, "deep-dive-labels")).not.toHaveAttribute("open");
      await expect(disclosure(page, "follow-up-drift")).not.toHaveAttribute("open");
   });
});

test.describe("withheld material", () => {
   const stages = canonical(STAGES.id);

   for (const identity of ["signed-out", "unentitled"] as const) {
      test.describe(identity, () => {
         test.use({ identity, viewport: { width: 1440, height: 900 } });

         test("keeps safe position-level lock notes and never sends withheld premium study secrets", async ({ page, request, traffic }) => {
            await page.goto(stages);
            // The general note never stacks on a disclosure: the named notes say the same thing more usefully, so it
            // renders only when the page has no locked-part block at all (design lane, 8088651075).
            await expect(main(page).getByText("Some material for this Problem is included with full access.")).toHaveCount(0);
            // X-3/R-04: each position's plain note is now the locked-part disclosure — the gold chip, the count and
            // approximate size, the disclosed authored titles and the one link to the plans, never any text.
            for (const [id, count] of [["study-requirements", "1 part"], ["study-high-level-design", "3 parts"], ["study-evaluation-scale", "1 part"], ["study-follow-ups", "1 part"], ["study-seniority", "1 part"]] as const) {
               const block = chapter(page, id).locator("[data-locked-parts]");
               await expect(block).toHaveCount(1);
               await expect(block).toHaveText(new RegExp(`${count} · about \\d+ words`));
               await expect(block.getByRole("link", { name: "See Premium plans" })).toHaveAttribute("href", "/pricing");
            }
            // The disclosed titles are the authored ones; a section without an authored title names nothing.
            await expect(chapter(page, "study-requirements").locator("[data-locked-parts]").getByRole("listitem")).toHaveText(["Non-functional requirements"]);
            // The fully withheld reference surface composes no chapter, and its entry is never dropped:
            // it renders once, outside any chapter, and never twice in the two design chapters.
            const blocks = main(page).locator("[data-locked-parts]");
            await expect(blocks).toHaveCount(6);
            // An entry outside its chapter names its public position, so it never reads as an unnamed count
            // and two such entries never look the same; an entry inside its chapter needs no name (integrator, 8087467208).
            const unplaced = main(page).locator("[data-locked-parts]", { hasText: "Reference solution" });
            await expect(unplaced).toHaveCount(1);
            for (const id of ["study-requirements", "study-high-level-design", "study-evaluation-scale", "study-follow-ups", "study-seniority"]) {
               await expect(chapter(page, id).locator("[data-locked-parts]")).not.toContainText("Reference solution");
            }
            for (const id of ["entities", "interfaces", "high-level-design"]) await expect(page.locator(`#${id}`)).toHaveCount(0);
            await expect(chapter(page, "study-problem").getByText(firstLine(STAGES.id, "prompt"), { exact: false })).toBeVisible();

            const html = await (await request.get(stages)).text();
            for (const id of ["non-functional", "entities", "interfaces", "high-level-design", "evaluation", "follow-up-secret", "reference-design", "level-expectations"]) {
               expect(html, id).not.toContain(`id="${id}"`);
               expect(html, id).not.toContain(textOf(STAGES.id, id));
            }
            expect(html).not.toContain("follow-up-secret");
            await expectNoCanary(page, traffic, stages, identity);
         });

         test("the disclosure's one action is a 44 px tap target at 375 px without changing how it reads", async ({ page }) => {
            await page.setViewportSize({ width: 375, height: 812 });
            await page.goto(stages);
            const link = main(page).locator("[data-locked-parts]").first().getByRole("link", { name: "See Premium plans" });
            await expect(link).toBeVisible();
            const box = await link.boundingBox();
            expect(box, "the link renders").not.toBeNull();
            // The hit area is vertical padding grown to 44 px with an equal negative margin: the measured box is
            // tall enough, and the text itself did not move (design lane, 8088651075).
            expect(box!.height).toBeGreaterThanOrEqual(44);
         });
      });
   }

   test.describe("entitled", () => {
      test.use({ identity: "entitled", viewport: { width: 1440, height: 900 } });

      test("reads the released study material with no lock note, and keeps transitional material closed", async ({ page }) => {
         await page.goto(stages);
         await expect(note(page)).toHaveCount(0);
         for (const id of ["non-functional", "entities", "interfaces", "high-level-design", "evaluation", "level-expectations"]) await visibleStudyText(page, STAGES.id, id);
         for (const id of ["hint-design-1", "hint-follow-up"]) {
            await expect(page.locator(`#${id}`), id).toHaveCount(1);
            await expect(hintDisclosure(page, id), id).not.toHaveAttribute("open");
         }
         for (const id of ["follow-up-secret", "reference-design", "common-mistakes"]) {
            await expect(page.locator(`#${id}`), id).toHaveCount(1);
            await expect(disclosure(page, id), id).not.toHaveAttribute("open");
         }
      });
   });
});

test.describe("compatibility and unknowns", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("keeps unknown non-practice material without inventing a chapter for an unknown spine position", async ({ page }) => {
      await page.goto(canonical(UNKNOWN.id));
      await expect(chapterHeadings(page)).toHaveText(["Problem statement", "Low-level design", "Follow-ups", "Additional material"]);
      const low = chapter(page, "study-low-level-design");
      await expect(low.getByRole("heading", { level: 3, name: "Additional low-level design" })).toBeVisible();
      await expect(low.getByText(textOf(UNKNOWN.id, "future-unit"))).toBeVisible();
      await expect(low.getByText(textOf(UNKNOWN.id, "future-untitled"))).toBeVisible();
      const additional = chapter(page, "study-additional-material");
      await expect(additional.getByText(textOf(UNKNOWN.id, "future-zone"))).toBeVisible();
      await expect(additional.getByText(textOf(UNKNOWN.id, "no-position"))).toBeVisible();
      await expect(main(page).getByText(textOf(UNKNOWN.id, "hint-future"))).toHaveCount(0);
   });

   test("withheld unknown material is absent rather than merely hidden", async ({ page, request }) => {
      await page.goto(canonical(UNKNOWN.id));
      await expect(main(page).getByText(/Hidden future unit/)).toHaveCount(0);
      const html = await (await request.get(canonical(UNKNOWN.id))).text();
      expect(html).not.toContain("Hidden future unit");
   });
});

test.describe("the legacy no-spine frame of a Problem", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("is server-rendered as a worked design with the first and last sections in the HTML", async ({ request }) => {
      const html = await (await request.get(rich)).text();
      for (const text of [RICH.title, "T8 prompt marker.", "T8 unknown-type marker."]) expect(html, text).toContain(text);
      expect(html).toContain("T8 reference marker.");
   });

   test("uses canonical type fallback ordering and keeps unknown material visible without dropping it", async ({ page }) => {
      await page.goto(rich);
      await expect(chapterHeadings(page)).toHaveText([
         "Problem statement",
         "Requirements",
         "High-level design",
         "Low-level design",
         "ML reasoning",
         "Evaluation and scale",
         "Deep dives",
         "Trade-offs",
         "Reference solution",
         "Additional material",
      ]);
      await expect(chapter(page, "study-additional-material").getByText(/T8 unknown-type marker/)).toBeVisible();
      await expect(chapter(page, "study-reference-solution")).toBeVisible();
      await expect(disclosure(page, "reference")).not.toHaveAttribute("open");
   });

   test("lays out row-shaped functional and non-functional requirements side by side at desktop width, each row carrying its id", async ({ page }) => {
      await page.goto(rich);
      const requirements = chapter(page, "study-requirements");
      await expect(requirements.getByText("FR-1", { exact: true })).toBeVisible();
      await expect(requirements.getByText("NFR-LAT", { exact: true })).toBeVisible();
      await expect(requirements.getByText(/T8 functional marker\./)).toBeVisible();
      await expect(requirements.getByText(/T8 non-functional marker\./)).toBeVisible();
      await expect(requirements.locator("code").filter({ hasText: "candidate list" })).toBeVisible();
      await expect(requirements, "inline markdown never shows its source characters").not.toContainText("`");
      const functional = requirements.getByRole("heading", { name: "Functional requirements", exact: true });
      const nonFunctional = requirements.getByRole("heading", { name: "Non-functional requirements", exact: true });
      const [frBox, nfrBox] = [await functional.boundingBox(), await nonFunctional.boundingBox()];
      expect(Math.abs(frBox!.y - nfrBox!.y), "the two requirement groups share one row at 1440 px").toBeLessThan(8);
      expect(nfrBox!.x, "non-functional sits to the right of functional").toBeGreaterThan(frBox!.x + frBox!.width);
      expect(await overflows(page)).toBe(false);
   });

   test("stacks the requirement columns below desktop width", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(rich);
      const requirements = chapter(page, "study-requirements");
      const functional = requirements.getByRole("heading", { name: "Functional requirements", exact: true });
      const nonFunctional = requirements.getByRole("heading", { name: "Non-functional requirements", exact: true });
      const [frBox, nfrBox] = [await functional.boundingBox(), await nonFunctional.boundingBox()];
      expect(nfrBox!.y, "non-functional stacks below functional at 390 px").toBeGreaterThan(frBox!.y + 20);
      expect(await overflows(page)).toBe(false);
   });

   for (const scheme of ["light", "dark"] as const) {
      for (const width of [390, 768, 1440]) {
         test(`FE-3R requirements presentation is readable in ${scheme} at ${width}`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await page.emulateMedia({ colorScheme: scheme });
            await page.goto(rich);
            const requirements = chapter(page, "study-requirements");
            await requirements.scrollIntoViewIfNeeded();
            await expect(requirements.getByText("FR-1", { exact: true })).toBeVisible();
            await expect(requirements.getByText("NFR-LAT", { exact: true })).toBeVisible();
            const rows = await requirements.locator("ul li").count();
            expect(rows, "the structured requirement rows render").toBeGreaterThanOrEqual(4);
            expect(await overflows(page)).toBe(false);
            await requirements.screenshot({ path: `test-results/requirements-${scheme}-${width}.png` });
         });
      }
   }

   test("renders its callouts as notes, its tables, its code and its diagram", async ({ page }) => {
      await page.goto(rich);
      await expect(main(page).locator("[data-callout]")).toHaveCount(2);
      await expect(main(page).getByRole("table")).toHaveCount(2);
      await expect(main(page).locator("pre")).toHaveCount(3);
      await main(page).locator("figure").first().scrollIntoViewIfNeeded();
      await expect(main(page).locator("figure svg")).toHaveCount(1);
      expect(await overflows(page)).toBe(false);
   });

   test("leads with difficulty and level, then category, Track context and quiet topics", async ({ page }) => {
      await page.goto(rich);
      const facts = main(page).locator("dl");
      await expect(facts.getByText("Difficulty")).toBeVisible();
      await expect(facts.locator("dd")).toHaveText(["Hard", "Advanced"]);
      const hard = await facts.locator("dd").first().evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      const category = await main(page).getByText(/^Category: ML system design$/).evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
      expect(hard, "difficulty is larger than the category").toBeGreaterThan(category);
      await expect(main(page).getByText("Topics: walkthrough · layout-check")).toBeVisible();
      await expect(main(page).getByText(/^Part of/)).toContainText(`${WALKTHROUGHS.title} / ${WALKTHROUGHS.modules[1].title}`);
      const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
      await expect(breadcrumb.getByRole("link", { name: WALKTHROUGHS.title })).toHaveAttribute("href", canonical(WALKTHROUGHS.id));
      await expect(breadcrumb.getByRole("link", { name: WALKTHROUGHS.modules[1].title })).toHaveAttribute("href", `${canonical(WALKTHROUGHS.id)}/modules/${WALKTHROUGHS.modules[1].key}`);
   });
});

test.describe("preparation and neighbours", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("'Before you start' groups what the API already related, in its order, with premium marked and nothing prefetched", async ({ page, traffic }) => {
      await page.goto(rich);
      const prep = main(page).getByRole("region", { name: "Before you start" });
      await expect(prep.getByRole("heading", { level: 3 })).toHaveText(["Prerequisites", "Knowledge applied"]);
      const links = prep.getByRole("link");
      await expect(links).toHaveText(PREPARATION.map((id) => item(id).title));
      for (const [index, id] of PREPARATION.entries()) await expect(links.nth(index)).toHaveAttribute("href", canonical(id));
      await expect(prep.getByText("Premium", { exact: true })).toHaveCount(1);
      await page.waitForLoadState("networkidle");
      const paths = traffic.requests.map((url) => new URL(url).pathname);
      for (const id of PREPARATION) expect(paths, `${id} was prefetched`).not.toContain(canonical(id));
      await links.first().click();
      await expect(page).toHaveURL(canonical("lesson.p2-t5-primer"));
   });

   test("ends with related Knowledge, Problems and Lessons, and no previous or next in a Track with no Lesson", async ({ page }) => {
      await page.goto(rich);
      await expect(main(page).getByRole("region", { name: "Related Knowledge" }).getByRole("link")).toHaveAttribute("href", canonical("knowledge.p2-t6-vector-index"));
      await expect(main(page).getByRole("region", { name: "Related Problems" }).getByRole("link")).toHaveAttribute("href", canonical(SERVICE.id));
      await expect(main(page).getByRole("region", { name: "Related Lessons" }).getByRole("link")).toHaveAttribute("href", canonical("lesson.p2-t5-long"));
      await expect(page.getByRole("navigation", { name: `Previous and next in ${WALKTHROUGHS.title}` })).toHaveCount(0);
   });

   test("inside a Track, names the previous and next Lesson and never another Problem", async ({ page }) => {
      await page.goto(canonical("problem.p3-seq-drill-2"));
      const steps = page.getByRole("navigation", { name: `Previous and next in ${track("p3-sequence").title}` });
      const previous = steps.getByRole("link", { name: `Previous lesson: ${item("lesson.p3-seq-three").title}` });
      const next = steps.getByRole("link", { name: `Next lesson: ${item("lesson.p3-seq-four").title}` });
      await expect(previous).toHaveAttribute("href", canonical("lesson.p3-seq-three"));
      await expect(next).toHaveAttribute("href", canonical("lesson.p3-seq-four"));
      await expect(steps.getByRole("link")).toHaveCount(2);
      await next.click();
      await expect(page).toHaveURL(canonical("lesson.p3-seq-four"));
   });

   test("a Problem with no preparation relations shows no empty block", async ({ page }) => {
      await page.goto(canonical(SERVICE.id));
      await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(SERVICE.title);
      await expect(page.getByText("Before you start")).toHaveCount(0);
      await expect(main(page).getByText(/^Category: System design$/)).toBeVisible();
   });
});

test.describe("reader chrome, themes and motion", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("uses the paper reading surface and exposes text size in Read mode", async ({ page }) => {
      await page.goto(route);
      await expect(page.locator("[data-reader]")).toHaveAttribute("data-reader-surface", "paper");
      await page.getByRole("button", { name: "Reading preferences" }).click();
      await page.getByRole("radio", { name: "Read" }).click();
      await expect(page.getByRole("radiogroup", { name: "Text size" })).toBeVisible();
      await expect(page.getByRole("radio", { name: "Larger text" })).toBeVisible();
   });

   for (const theme of ["light", "dark"] as const) {
      test(`keeps the reader legible in ${theme}`, async ({ page }) => {
         await page.emulateMedia({ colorScheme: theme });
         await page.goto(route);
         const background = await page.locator("[data-reader]").evaluate((element) => getComputedStyle(element).backgroundColor);
         const foreground = await main(page).getByRole("heading", { level: 1 }).evaluate((element) => getComputedStyle(element).color);
         expect(background).not.toBe(foreground);
         await expect(sectionLinks(page)).toBeVisible();
      });
   }

   test("the section strip scrolls natively when it overflows and never makes the page sideways-scrolling", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(route);
      const strip = sectionLinks(page).locator(":scope > div");
      const metrics = await strip.evaluate((element) => ({ overflow: getComputedStyle(element).overflowX, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth }));
      expect(metrics.overflow).toBe("auto");
      expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
      expect(await overflows(page)).toBe(false);
   });

   test("reduced motion removes the disclosure chevron transition", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(route);
      const transition = await summary(page, "deep-dive-labels").locator("svg").evaluate((element) => getComputedStyle(element).transitionDuration);
      expect(parseFloat(transition), "reduced motion is at most the global 0.01ms contract").toBeLessThanOrEqual(0.01);
   });
});

test.describe("a free Problem with withheld sections, from a backend with no spine", () => {
   const gated = canonical(GATED.id);

   for (const identity of ["signed-out", "unentitled"] as const) {
      test.describe(identity, () => {
         test.use({ identity, viewport: { width: 1440, height: 900 } });

         test("shows the released worked design, says once that material is withheld, and leaks nothing", async ({ page, request, traffic }) => {
            await page.goto(gated);
            await page.waitForLoadState("networkidle");
            await expectNoCanary(page, traffic, gated, identity);
            await expect(note(page)).toHaveCount(1);
            await expect(note(page)).toHaveText("Some material for this Problem is included with full access.");
            for (const text of ["T8 gated prompt marker.", "T8 gated functional marker.", "T8 gated design marker.", "T8 gated trade-offs marker."]) {
               await expect(main(page).getByText(text, { exact: false })).toBeVisible();
            }
            await expect(chapter(page, "study-reference-solution")).toHaveCount(0);
            await expect(main(page).getByText(/T8 gated follow-ups/)).toHaveCount(0);
            const html = await (await request.get(gated)).text();
            expect(html).not.toContain("T8 gated reference design");
            expect(html).not.toContain("T8 gated follow-ups");
         });
      });
   }

   test.describe("entitled", () => {
      test.use({ identity: "entitled", viewport: { width: 1440, height: 900 } });

      test("keeps released premium reference and follow-up material available but closed on the entitled Study page", async ({ page, traffic }) => {
         await page.goto(gated);
         await expect(note(page)).toHaveCount(0);
         await expect(chapter(page, "study-reference-solution")).toBeVisible();
         for (const id of ["reference-design", "follow-ups"]) await expect(disclosure(page, id), id).not.toHaveAttribute("open");
         await expect(main(page).getByText(CANARY)).toHaveCount(2);
         expect((await exposures(page, await traffic.responses(), CANARY)).length).toBeGreaterThan(0);
      });
   });
});

test.describe("a fully locked Problem", () => {
   for (const identity of ["signed-out", "unentitled"] as const) {
      test.describe(identity, () => {
         test.use({ identity, viewport: { width: 1440, height: 900 } });

         test("shows the public header and lock state, and no body, Track or relations", async ({ page, traffic }) => {
            await page.goto(canonical(LOCKED.id));
            await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(LOCKED.title);
            await expect(main(page).getByRole("status")).toBeVisible();
            await expect(main(page).getByText(/prompt marker/)).toHaveCount(0);
            await expect(page.getByRole("navigation", { name: "Track contents" })).toHaveCount(0);
            await expect(page.getByText("Before you start")).toHaveCount(0);
            await expect(page.getByRole("navigation", { name: "Worked design sections" })).toHaveCount(0);
            await expectNoCanary(page, traffic, canonical(LOCKED.id), identity);
         });
      });
   }
});

test.describe("a preview deployment", () => {
   test.use({ baseURL: PREVIEW_ORIGIN, viewport: { width: 1440, height: 900 } });
   const log = async (request: APIRequestContext) => (await (await request.get(`${PREVIEW_API_ORIGIN}/__catalog-log`)).json()) as { path: string }[];

   test("marks and de-indexes a Problem, and every link stays on the deployment", async ({ page }) => {
      await page.goto(rich);
      await expect(page.getByRole("complementary", { name: "Preview" })).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
      for (const href of await main(page).locator("a[href]").evaluateAll((links) => links.map((link) => link.getAttribute("href")!))) {
         expect(href, `${href} leaves the deployment`).toMatch(/^(\/(?!\/)|#)/);
      }
   });

   test("a locked Problem attempts its bundled page and reads public metadata only: no ordinary item, relations or Track", async ({ page, request }) => {
      const since = (await log(request)).length;
      await page.goto(canonical(LOCKED.id));
      await expect(main(page).getByRole("status")).toBeVisible();
      const reads = (await log(request)).slice(since).map(({ path }) => path).filter((path) => path.includes("catalog-t8-"));
      expect(reads.sort()).toEqual([`/catalog/items/problem/${LOCKED.slug}/page`, `/catalog/items/problem/${LOCKED.slug}/meta`].sort());
   });
});

test.describe("nothing is remembered", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("opening disclosures and using the section links writes no storage, cookie or query", async ({ page }) => {
      await page.goto(route);
      await summary(page, "deep-dive-labels").click();
      await sectionLinks(page).getByRole("link", { name: "4. Low-level design" }).click();
      await expect(page).toHaveURL(/#study-low-level-design$/);
      // RD-1: same seed-clearing as above; the pin measures what the interactions write, not initial state.
      await page.evaluate(() => window.localStorage.removeItem("in-depth"));
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie, window.location.search])).toEqual([0, 0, "", ""]);
   });
});

test.describe("the practice rail while the Track sidebar is open below 1280 px", () => {
   // Design review nit on #243: while the sidebar is open from 1024 to 1279 px the reading column is too
   // narrow for the card beside it, so the rail sits under the title exactly as it does below 1024 px.
   // The fold is the stored one-state-everywhere cookie (N2); 1100 px is inside the band.
   test.use({ viewport: { width: 1100, height: 900 } });

   const railBox = async (page: Page) => {
      const rail = page.locator("[data-practice-rail]");
      await expect(rail).toBeVisible();
      return rail.boundingBox();
   };
   const titleBox = async (page: Page) => {
      const title = main(page).getByRole("heading", { level: 1 });
      await expect(title).toBeVisible();
      return title.boundingBox();
   };
   const prefs = (page: Page, fold: string) =>
      page.context().addCookies([{ name: "in_reader_prefs", value: `v1.study.auto.${fold}`, url: new URL("/", test.info().project.use.baseURL!).href }]);

   test("with the sidebar open the rail sits under the title, beside it when the sidebar is closed", async ({ page }) => {
      // A Problem placed in a Track, so the sidebar is on the page: the collapse answers its presence.
      const tracked = canonical(item("problem.p2-t4-practice").id);
      await prefs(page, "open");
      await page.goto(tracked);
      await expect(page.getByRole("complementary", { name: "Track navigation" })).toBeVisible();
      const [title, rail] = [await titleBox(page), await railBox(page)];
      // One flow: the rail starts below the title's bottom, beside nothing.
      expect(rail!.y).toBeGreaterThanOrEqual(title!.y + title!.height - 4);
      expect(await overflows(page)).toBe(false);

      await page.context().clearCookies();
      await prefs(page, "closed");
      await page.goto(tracked);
      const [titleClosed, railClosed] = [await titleBox(page), await railBox(page)];
      // Two columns: the rail stands beside the header, clearly to the reading column's right.
      expect(railClosed!.x - titleClosed!.x).toBeGreaterThan(400);
      expect(railClosed!.y).toBeLessThanOrEqual(titleClosed!.y + titleClosed!.height);
      expect(await overflows(page)).toBe(false);
   });

   test("a Problem without a Track keeps the rail beside the title even with the fold stored open", async ({ page }) => {
      // The collapse exists because the open sidebar narrows the reading column; a Problem placed in no
      // Track renders no sidebar, so nothing may collapse there (design lane measurement on #244).
      await prefs(page, "open");
      await page.goto(canonical(item("problem.p4-ml-complete").id));
      const title = main(page).getByRole("heading", { level: 1 });
      await expect(title).toBeVisible();
      const rail = page.locator("[data-practice-rail]");
      await expect(rail).toBeVisible();
      // No sidebar on the page at all.
      await expect(page.getByRole("complementary", { name: "Track navigation" })).toHaveCount(0);
      const [titleBox, railBox] = [await title.boundingBox(), await rail.boundingBox()];
      expect(railBox!.x - titleBox!.x).toBeGreaterThan(400);
      expect(railBox!.y).toBeLessThanOrEqual(titleBox!.y + titleBox!.height);
      expect(await overflows(page)).toBe(false);
   });
});
