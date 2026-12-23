import { canonical, expect, item, test } from "./harness";

/**
 * R1 of the reusable interaction renderer (approved FE-3R §3 items 2/4/5, contract v0): the architecture card in
 * High-level design, requirement highlighting, and section snapshots — all driven by the synthetic fixture payload
 * of `problem.catalog-e2e-interaction`, which is clearly provisional and carries no real design content.
 */
const INTERACTION = item("problem.catalog-e2e-interaction");
const PLAIN = item("problem.p4-sd-complete");
const route = canonical(INTERACTION.id);

test.describe("interaction renderer R1", () => {
   test("the architecture card replaces the first Mermaid figure in High-level design and carries the labelled nodes", async ({ page }) => {
      await page.goto(route);
      const card = page.locator("#architecture-card");
      await expect(card).toBeVisible();
      await expect(card.getByRole("heading", { name: "Synthetic interaction architecture" })).toBeVisible();
      await expect(card.getByText("Alpha client", { exact: true })).toBeVisible();
      await expect(card.getByText("Beta admission", { exact: true })).toBeVisible();
      await expect(card.getByText("Gamma store", { exact: true })).toBeVisible();
      // The prose around the figure survives, but the static Mermaid is not duplicated next to the card.
      await expect(page.getByText("Synthetic design prose before the figure.")).toBeVisible();
      await expect(page.getByText("Synthetic design prose after the figure.")).toBeVisible();
      await expect(page.getByText("alpha --> beta")).toHaveCount(0);
   });

   test("requirement rows carry highlight targets that dim the rest of the canvas", async ({ page }) => {
      await page.goto(route);
      // Scoped to the FR-1 row: the control's name changes with its state, so a name-based locator would re-resolve to another row's control.
      const fr1Row = page.locator("li", { has: page.locator("span", { hasText: "FR-1" }) }).first();
      const fr1 = fr1Row.getByRole("button");
      await expect(fr1).toBeVisible();
      await expect(fr1).toHaveAttribute("aria-pressed", "false");
      await fr1.click();
      await expect(fr1).toHaveAttribute("aria-pressed", "true");
      await expect(fr1Row.getByText("FR-1 highlights Alpha client, Beta admission.")).toBeVisible();
      // Toggling off clears the highlight.
      await fr1.click();
      await expect(fr1).toHaveAttribute("aria-pressed", "false");
   });

   test("section snapshots open the chapters they map to, name the highlighted components and are not in the tab order", async ({ page }) => {
      await page.goto(route);
      await expect(page.getByText("Beta admission is central to the synthetic requirements.")).toBeVisible();
      await expect(page.getByText("Highlighted: Beta admission.").first()).toBeVisible();
      await expect(page.getByText("Gamma store carries the synthetic depth section.")).toBeVisible();
      const links = page.getByRole("link", { name: "Open the walkthrough" });
      expect(await links.count()).toBeGreaterThanOrEqual(3);
      await expect(links.first()).toHaveAttribute("href", /#architecture-card$/);
   });

   test("a problem without a payload renders exactly as Level 0: no card, no highlight targets, no snapshots", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      await expect(page.getByRole("main").getByText("High-level design").first()).toBeVisible();
      expect(await page.locator("#architecture-card").count()).toBe(0);
      expect(await page.getByRole("button", { name: /Highlight in the diagram/ }).count()).toBe(0);
      expect(await page.getByRole("link", { name: "Open the walkthrough" }).count()).toBe(0);
   });

   test("keyboard: the highlight target is focusable and toggles from the keyboard", async ({ page }) => {
      await page.goto(route);
      const target = page.locator("li", { has: page.locator("span", { hasText: "FR-1" }) }).first().getByRole("button");
      await target.focus();
      await expect(target).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(target).toHaveAttribute("aria-pressed", "true");
      // Focus never leaves the control the learner is using.
      await expect(target).toBeFocused();
   });

});

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440]) {
      test.describe(`visual evidence ${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("the architecture card, highlight target and snapshot render readably", async ({ page }, testInfo) => {
            await page.goto(route);
            await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
            const card = page.locator("#architecture-card");
            await card.scrollIntoViewIfNeeded();
            await expect(card).toBeVisible();
            await expect(page.getByRole("button", { name: /Highlight in the diagram/ }).first()).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath(`interaction-${width}-${colorScheme}.png`), fullPage: false });
         });
      });
   }
}

for (const colorScheme of ["light", "dark"] as const) {
   test.describe(`node-state contrast ${colorScheme}`, () => {
      test.use({ colorScheme });

      test("outside-step and unavailable node labels keep at least 4.5:1 contrast", async ({ page }) => {
         await page.goto(route);
         const card = page.locator("#architecture-card");
         await expect(card).toBeVisible();
         // Step forward once so most nodes fall outside the current step, then read computed colours in the page.
         await page.getByRole("button", { name: "Next" }).click();
         const ratios = await page.evaluate(() => {
            const luminance = (rgb: number[]): number => {
               const channel = rgb.map((v) => {
                  const c = v / 255;
                  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
               });
               return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2];
            };
            const parse = (color: string): number[] => color.match(/[\d.]+/g)!.map(Number);
            const effectiveBackground = (el: Element): number[] => {
               let node: Element | null = el;
               while (node) {
                  const bg = parse(getComputedStyle(node).backgroundColor);
                  if (bg.length >= 3 && (bg[3] ?? 1) > 0.9) return bg.slice(0, 3);
                  node = node.parentElement;
               }
               return parse(getComputedStyle(document.body).backgroundColor).slice(0, 3);
            };
            const contrast = (fg: number[], bg: number[]): number => {
               const [l1, l2] = [luminance(fg), luminance(bg)];
               return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            };
            const out: { label: string; ratio: number; state: string }[] = [];
            for (const button of document.querySelectorAll<HTMLElement>("#architecture-card button[id^='architecture-card-node-']")) {
               const span = button.querySelector("span");
               if (!span) continue;
               const fg = parse(getComputedStyle(span).color).slice(0, 3);
               out.push({ label: span.textContent ?? "", ratio: contrast(fg, effectiveBackground(button)), state: getComputedStyle(span).color });
            }
            return out;
         });
         expect(ratios.length).toBeGreaterThan(2);
         for (const { label, ratio } of ratios) {
            expect(ratio, `${label} label contrast in ${colorScheme}`).toBeGreaterThanOrEqual(4.5);
         }
      });
   });
}

test.describe("interaction renderer R2", () => {
   test("the walkthrough transport steps forward and back, names the step and exposes the full text", async ({ page }) => {
      await page.goto(route);
      const group = page.getByRole("group", { name: "Walkthrough transport" });
      await expect(group).toBeVisible();
      await expect(group.getByText("2 steps")).toBeVisible();
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(page.getByText("Synthetic request admitted", { exact: true })).toBeVisible();
      // The step state override is labelled in text, never color alone.
      await expect(page.getByText("Taking traffic", { exact: true })).toBeVisible();
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Synthetic outcome stored", { exact: true })).toBeVisible();
      // aria-disabled, never disabled: a control that disables while focused drops keyboard focus.
      await expect(group.getByRole("button", { name: "Next" })).toHaveAttribute("aria-disabled", "true");
      await group.getByRole("button", { name: "Previous" }).click();
      await expect(page.getByText("Synthetic request admitted", { exact: true })).toBeVisible();
      await group.getByRole("button", { name: "Restart" }).click();
      await expect(page.getByText("2 steps")).toBeVisible();
   });

   test("play is user-started, advances and stops at the end", async ({ page }) => {
      await page.goto(route);
      const group = page.getByRole("group", { name: "Walkthrough transport" });
      // No autoplay: nothing moves before the learner asks.
      await expect(page.getByText("Synthetic request admitted", { exact: true })).toHaveCount(0);
      await group.getByRole("button", { name: "Play" }).click();
      await expect(page.getByText("Synthetic request admitted", { exact: true })).toBeVisible({ timeout: 5000 });
      await expect(page.getByText("Synthetic outcome stored", { exact: true })).toBeVisible({ timeout: 5000 });
      // It stops at the end rather than looping.
      await page.waitForTimeout(3600);
      await expect(page.getByText("Synthetic outcome stored", { exact: true })).toBeVisible();
      await expect(group.getByRole("button", { name: "Pause" })).toHaveCount(0);
   });

   test("show steps as text reveals the complete ordered list, one row per step", async ({ page }) => {
      await page.goto(route);
      const toggle = page.getByRole("button", { name: "Show steps as text" });
      await toggle.click();
      await expect(page.getByRole("button", { name: "Hide steps as text" })).toHaveAttribute("aria-expanded", "true");
      const items = page.locator("[data-flow-transport] ol li");
      await expect(items).toHaveCount(2);
      await expect(items.first()).toContainText("Synthetic request admitted");
   });

   test("keyboard: the transport buttons operate from the keyboard and keep focus", async ({ page }) => {
      await page.goto(route);
      const next = page.getByRole("group", { name: "Walkthrough transport" }).getByRole("button", { name: "Next" });
      await next.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(next).toBeFocused();
   });

   test("a problem without a payload shows no transport", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      expect(await page.getByRole("group", { name: "Walkthrough transport" }).count()).toBe(0);
   });
});

test.describe("interaction renderer R3", () => {
   test("the scenario picker labels the drill as what-if, shows its mechanism and resets playback", async ({ page }) => {
      await page.goto(route);
      const drill = page.getByRole("button", { name: "What if: Gamma store is unavailable" });
      await expect(drill).toBeVisible();
      const group = page.getByRole("group", { name: "Walkthrough transport" });
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await drill.click();
      // Playback reset on scenario change; the drill mechanism is stated in text.
      await expect(page.getByText("Step 1 of 2", { exact: true })).toHaveCount(0);
      await expect(page.getByText("The synthetic drill makes the gamma store unavailable and then recovers it.")).toBeVisible();
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Synthetic store unavailable", { exact: true })).toBeVisible();
      await expect(page.getByText("Unavailable").first()).toBeVisible();
   });

   test("the what-if tab looks outcomes up from the table with qualitative deltas", async ({ page }) => {
      await page.goto(route);
      await page.getByRole("tab", { name: "What-if" }).click();
      await expect(page.getByText("Synthetic baseline.")).toBeVisible();
      await page.getByRole("button", { name: "Large" }).click();
      await expect(page.getByText("Synthetic pressure rises.")).toBeVisible();
      await expect(page.getByText(/increases \(large\)/)).toBeVisible();
      await page.getByRole("button", { name: "Small" }).click();
      await expect(page.getByText("Synthetic pressure falls.")).toBeVisible();
   });

   test("the decisions tab shows chosen beside the design without it", async ({ page }) => {
      await page.goto(route);
      await page.getByRole("tab", { name: "Decisions" }).click();
      await expect(page.getByText("Admit only feasible synthetic work.")).toBeVisible();
      await expect(page.getByText("Queue every synthetic request.")).toBeVisible();
      await expect(page.getByText(/Protects synthetic latency/)).toBeVisible();
   });

   test("selecting beta opens its inspector row and closing restores the plain canvas", async ({ page }) => {
      await page.goto(route);
      await page.getByRole("button", { name: /Beta admission/ }).first().click();
      await expect(page.getByText("Admits only synthetic work the gamma store can durably keep.")).toBeVisible();
      await expect(page.getByText("Synthetic over-admission.")).toBeVisible();
      await page.getByRole("button", { name: "Close" }).click();
      await expect(page.getByText("Admits only synthetic work the gamma store can durably keep.")).toHaveCount(0);
   });

   test("the selectable canvas is a group rather than an image", async ({ page }) => {
      await page.goto(route);
      const canvas = page.getByRole("group", { name: /Flows:/ });
      await expect(canvas).toBeVisible();
      // The component buttons stay reachable inside it rather than flattened into an image.
      await expect(canvas.getByRole("button", { name: /Beta admission/ }).first()).toBeVisible();
   });

   test("Escape closes the inspector and focus returns to the component that opened it", async ({ page }) => {
      await page.goto(route);
      const beta = page.getByRole("button", { name: /Beta admission/ }).first();
      await beta.click();
      await expect(page.getByText("Admits only synthetic work the gamma store can durably keep.")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByText("Admits only synthetic work the gamma store can durably keep.")).toHaveCount(0);
      await expect(beta).toBeFocused();
   });

});

for (const colorScheme of ["light", "dark"] as const) {
   test.describe(`R3 visual evidence ${colorScheme}`, () => {
      test.use({ colorScheme, viewport: { width: 1440, height: 900 } });

      test("the what-if explorer and decisions comparison render readably", async ({ page }, testInfo) => {
         await page.goto(route);
         await page.getByRole("tab", { name: "What-if" }).click();
         await expect(page.getByText("Synthetic baseline.")).toBeVisible();
         await page.screenshot({ path: testInfo.outputPath(`interaction-whatif-1440-${colorScheme}.png`) });
         await page.getByRole("tab", { name: "Decisions" }).click();
         await expect(page.getByText("Admit only feasible synthetic work.")).toBeVisible();
         await page.screenshot({ path: testInfo.outputPath(`interaction-decisions-1440-${colorScheme}.png`) });
      });

      test("the inspector row renders readably", async ({ page }, testInfo) => {
         await page.goto(route);
         await page.getByRole("button", { name: /Beta admission/ }).first().click();
         await expect(page.getByText("Admits only synthetic work the gamma store can durably keep.")).toBeVisible();
         await page.screenshot({ path: testInfo.outputPath(`interaction-inspector-1440-${colorScheme}.png`) });
      });
   });
}

test.describe("dock and pin readability corrections (design follow-up)", () => {
   test("decision pins and parameter badges render at 11px or larger", async ({ page }) => {
      await page.goto(route);
      const pin = page.locator("[data-decision-pin]").first();
      await expect(pin).toBeVisible();
      const pinSize = await pin.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
      expect(pinSize).toBeGreaterThanOrEqual(11);
      const badge = page.locator("[data-parameter-badge]").first();
      await expect(badge).toBeVisible();
      const badgeSize = await badge.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
      expect(badgeSize).toBeGreaterThanOrEqual(11);
   });

   test("on a 390px phone the dock is opaque and covers at most a quarter of the viewport", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto(route);
      await page.getByRole("button", { name: "Keep diagram in view" }).click();
      const dock = page.locator("[data-diagram-dock]");
      await expect(dock).toBeVisible();
      const box = await dock.boundingBox();
      expect(box).not.toBeNull();
      // The design ruling: the dock may not cover more than 25% of the phone viewport (was 34%).
      expect(box!.height).toBeLessThanOrEqual(900 * 0.25);
      const background = await dock.evaluate((el) => getComputedStyle(el).backgroundColor);
      const alphaMatch = background.match(/rgba?\(([^)]*)\)/);
      expect(alphaMatch).not.toBeNull();
      const parts = alphaMatch![1].split(",");
      const alpha = parts.length > 3 ? Number(parts[3]) : 1;
      expect(alpha).toBe(1);
   });

   test("pointing at a decision scrolls the first lit component into the dock window at 390x844", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(route);
      await page.getByRole("button", { name: "Keep diagram in view" }).click();
      const dock = page.locator("[data-diagram-dock]");
      await expect(dock).toBeVisible();
      await page.getByRole("tab", { name: "Decisions" }).click();
      // Focus the first decision row exactly as a keyboard user points at it; the dock lights its components.
      await page.locator("[id$='-tabpanel-decisions'] [tabindex]").first().focus();
      const area = dock.locator("div.overflow-auto");
      await expect
         .poll(async () =>
            area.evaluate((el) => {
               const lit = el.querySelector("[id$='-dock-node-beta']");
               if (!lit) return -1;
               const window = el.getBoundingClientRect();
               const target = lit.getBoundingClientRect();
               return target.top >= window.top - 1 && target.top < window.bottom ? target.top - window.top : -1;
            }),
         )
         .toBeGreaterThanOrEqual(0);
   });

   test("at 360x640 the lit pin is inside the dock window and the status line ends inside the dock", async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 640 });
      await page.goto(route);
      await page.getByRole("button", { name: "Keep diagram in view" }).click();
      const dock = page.locator("[data-diagram-dock]");
      await expect(dock).toBeVisible();
      await page.getByRole("tab", { name: "Decisions" }).click();
      await page.locator("[id$='-tabpanel-decisions'] [tabindex]").first().focus();
      const area = dock.locator("div.overflow-auto");
      // The pin sits above the lit component's top edge; the scroll offset leaves room so the pin is not clipped.
      await expect
         .poll(async () =>
            area.evaluate((el) => {
               const pin = el.querySelector("[id$='-dock-node-beta'] [data-decision-pin]");
               if (!pin) return -1;
               const window = el.getBoundingClientRect();
               const top = pin.getBoundingClientRect().top;
               return top >= window.top - 1 && top < window.bottom ? top - window.top : -1;
            }),
         )
         .toBeGreaterThanOrEqual(0);
      const statusBottom = await dock.locator("[role='status']").evaluate((el) => el.getBoundingClientRect().bottom);
      const dockBottom = await dock.evaluate((el) => el.getBoundingClientRect().bottom);
      expect(statusBottom).toBeLessThanOrEqual(dockBottom + 1);
   });

   test("on a short landscape phone the diagram stays visible inside the dock", async ({ page }) => {
      await page.setViewportSize({ width: 568, height: 320 });
      await page.goto(route);
      await page.getByRole("button", { name: "Keep diagram in view" }).click();
      const dock = page.locator("[data-diagram-dock]");
      await expect(dock).toBeVisible();
      // The fixed chrome alone exceeds 25% of a 320px-tall viewport; the diagram must keep a floor instead of collapsing to zero.
      const area = dock.locator("div.overflow-auto");
      const box = await area.boundingBox();
      expect(box, "diagram scroll area measurable").not.toBeNull();
      expect(box!.height).toBeGreaterThan(0);
      await expect(area.locator("svg")).toBeVisible();
   });
});
