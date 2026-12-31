import { expect, B1_ORIGIN, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";
import { createMemoryDiagramFakeApi } from "../../../src/lib/memory-diagrams/fake";

/**
 * Draw-from-memory browser evidence on the practice-capable harness build. The catalog and interaction are synthetic,
 * and `/me/prep/preparation/memory-diagrams*` is the frontend's own in-memory contract double; no real service is reached.
 */

const CONTENT_ID = "problem.zz-memory-diagram-e2e";
const ROUTE = "/problems/zz-memory-diagram-e2e";
const cors = {
   "access-control-allow-origin": "*",
   "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
   "access-control-allow-headers": "authorization,content-type,idempotency-key",
};

async function installMemoryApi(page: import("@playwright/test").Page) {
   const api = createMemoryDiagramFakeApi({ contentId: CONTENT_ID, interactionId: "shape.main" });
   await page.route(`${ITEM_API_ORIGIN}/me/prep/preparation/memory-diagrams**`, async (route) => {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const response = await api.fetch(request.url(), {
         method: request.method(),
         headers: request.headers(),
         body: request.postData() ?? undefined,
      });
      return route.fulfill({
         status: response.status,
         headers: { ...cors, "content-type": response.headers.get("content-type") ?? "application/json" },
         body: await response.text(),
      });
   });
   return api;
}

test.describe("draw from memory flag-off", () => {
   test.use({ baseURL: READER_ORIGIN, identity: "unentitled" });
   test("is hidden when the compile-time feature is off", async ({ page }) => {
      await page.goto(ROUTE);
      await expect(page.getByRole("button", { name: "Alpha client" }).first()).toBeVisible();
      await expect(page.getByText("Draw this from memory")).toHaveCount(0);
   });

   test("the drawing addresses are absent when the feature is off", async ({ page, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the deliberate flag-off not-found reads this test performs", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
      expect((await page.goto("/progress/drawings"))?.status()).toBe(404);
      expect((await page.goto("/progress/drawings/00000000-0000-4000-8000-000000000001"))?.status()).toBe(404);
   });
});

test.describe("draw from memory", () => {
   test.describe("enabled harness build", () => {
      test.use({ baseURL: B1_ORIGIN, identity: "unentitled" });

      test("starts from the pinned study copy, draws empty, saves, finishes and compares without a score", async ({ page }) => {
         const api = await installMemoryApi(page);
         await page.goto(ROUTE);
         const entry = page.getByRole("button", { name: "Start" });
         await expect(entry).toBeVisible();
         await expect(page.getByText("practice only — not a score or a test")).toBeVisible();
         await entry.click();
         await expect(page).toHaveURL(/\/progress\/drawings\/[0-9a-f-]{36}$/);

         // The study surface is the pinned memory reference, not the catalog figure: its names are the double's
         // distinct Reader/API/Store names rather than the catalog's Alpha/Beta/Gamma names.
         await expect(page.getByRole("heading", { level: 1, name: "Synthetic request path" })).toBeVisible();
         await expect(page.getByText("Reader").first()).toBeVisible();
         await expect(page.getByText("Alpha client")).toHaveCount(0);
         await page.getByRole("button", { name: "Cover names" }).click();
         await expect(page.getByText("The step description is hidden while names are covered.")).toBeVisible();
         await page.getByRole("button", { name: "Hide it and draw" }).click();

         await expect(page.getByText("Only your own saved drawing is here. There is no peek at the diagram you studied.")).toBeVisible();
         await expect(page.getByText("Nothing drawn yet. Add a part on the canvas or in the Outline.")).toBeVisible();
         await page.getByRole("button", { name: "Outline", exact: true }).click();
         const outline = page.locator("section.pg-outline");
         const addForm = outline.locator("form", { has: page.getByRole("heading", { name: "Add a component" }) });
         await addForm.getByLabel("Name", { exact: true }).fill("Reader");
         await addForm.getByRole("button", { name: "Add component" }).click();
         await addForm.getByLabel("Name", { exact: true }).fill("API");
         await addForm.getByRole("button", { name: "Add component" }).click();
         const connectForm = outline.locator("form", { has: page.getByRole("heading", { name: "Connect two components" }) });
         await connectForm.getByLabel("From").selectOption({ label: "Reader" });
         await connectForm.getByLabel("To").selectOption({ label: "API" });
         await connectForm.getByRole("button", { name: "Connect", exact: true }).click();
         await page.waitForResponse((response) => response.url().includes("/me/prep/preparation/memory-diagrams/") && response.request().method() === "PUT" && response.ok(), { timeout: 10_000 });

         await page.getByRole("button", { name: "Finish", exact: true }).click();
         const confirm = page.getByRole("alertdialog");
         await expect(confirm).toContainText("You can't change it after that. You can still download your data or delete this drawing.");
         await confirm.getByRole("button", { name: "Finish", exact: true }).click();
         await expect(page.getByText("The one you studied is one way to draw it, not the answer. Shapes and words can differ.")).toBeVisible();
         await expect(page.getByText(/score|correct|incorrect|matched parts|missing parts/i)).toHaveCount(0);
         await expect(page.getByRole("group", { name: "Flip · Both at once · Part by part" })).toBeVisible();
         await expect(page.getByText("Reader").first()).toBeVisible();
         expect(api.calls().some((call) => call.method === "POST" && call.path.endsWith("/memory-diagrams"))).toBe(true);
      });

      test("a malformed attempt id is 404 before any memory-diagram backend read", async ({ page, traffic }) => {
         traffic.acknowledgeConsoleError({ reason: "the deliberate malformed-address not-found read this test performs", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
         const api = await installMemoryApi(page);
         const response = await page.goto("/progress/drawings/not-an-attempt-id");
         expect(response?.status()).toBe(404);
         expect(api.calls()).toEqual([]);
      });

      test("an active attempt reopened later goes straight to the saved drawing with no study or peek", async ({ page }) => {
         const api = await installMemoryApi(page);
         const row = api.seedAttempt({ content_id: CONTENT_ID, interaction_id: "shape.main" });
         await page.goto(`/progress/drawings/${row.id}`);
         await expect(page.getByText("Only your own saved drawing is here. There is no peek at the diagram you studied.")).toBeVisible();
         await expect(page.getByRole("button", { name: "Hide it and draw" })).toHaveCount(0);
         await expect(page.getByText("Nothing drawn yet. Add a part on the canvas or in the Outline.")).toBeVisible();
         expect(api.calls().some((call) => call.path.includes("/reference"))).toBe(false);
      });
   });
});
