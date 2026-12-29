import { canonical, expect, item, test } from "./harness";

// §2.6 of the Low-Level Design amendment: no `low_level_design` item may publish to a target until the frontend
// accepts the category, the four new section types and the new stages. These pins are the acceptance evidence over
// one synthetic fixture Problem: the reader renders the full LLD spine, the new stage labels and the new section
// types — and the catalogue lists keep rendering while such an item exists.
const LLD = item("problem.p4-lld-complete");
const lld = canonical(LLD.id);

test.describe("the Low-Level Design category (amendment §2.6 acceptance)", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("the Problem page renders the full LLD spine with the new stage labels and section types", async ({ page }) => {
      // RD-1: the four LLD stages are Depth material by type, so the default Essentials choice hides them —
      // the full spine this pin accepts is what a reader who chose everything sees, exactly as the depth
      // control's own premise repairs establish (the stored preference is what the controller adopts).
      await page.addInitScript(() => {
         try {
            window.localStorage.setItem("in-depth", "reference");
         } catch {}
      });
      const response = await page.goto(lld);
      expect(response?.status()).toBe(200);
      const main = page.getByRole("main");
      // The prompt is the challenge-facing section: rendering it at all proves the page composed.
      await expect(main.getByText("Synthetic LLD prompt marker. Design a synthetic library circulation system.")).toBeVisible();
      // Every new interview stage is in the outline with its position label.
      for (const label of ["Object model", "Interfaces and contracts", "Behavior and state", "Verification"]) {
         await expect(main.getByRole("heading", { name: label }).first()).toBeVisible();
      }
      // The four additive section types render their bodies in their own stages.
      for (const type of ["object_model", "interface_contracts", "behavior_and_state", "verification"]) {
         await expect(main.getByText(`Synthetic ${type} marker for the low-level design acceptance fixture.`).first()).toBeAttached();
      }
   });

   test("the catalogue lists render while a low_level_design item exists (the §2.6 release-blocker scenario)", async ({ page }) => {
      const response = await page.goto("/problems?tag=lld-acceptance");
      expect(response?.status()).toBe(200);
      // The problems index reads the catalogue list: one row with the new category must not refuse the whole list.
      await expect(page.getByRole("main").getByText(LLD.title).first()).toBeVisible();
   });
});
