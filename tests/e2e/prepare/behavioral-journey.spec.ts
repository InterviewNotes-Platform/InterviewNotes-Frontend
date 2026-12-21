import { expect, test } from "../catalog/harness";
import { prepApi } from "./harness";
import { PREPARE_ORIGIN } from "./ports";

/*
 * Behavioral V2's signed-in core journey on the local fake: one path from Prepare through capture, import, job fit,
 * a company plan, text mock debrief, recall and the next step the plan recommends. No Behavioral network API is used;
 * the graph stays in this browser.
 */
test.use({ baseURL: PREPARE_ORIGIN, identity: "unentitled" });

test("a learner completes the Behavioral preparation journey from Prepare", async ({ page }) => {
   await prepApi().attach(page);
   await page.goto("/prepare");
   await page.getByRole("link", { name: "Behavioral prep" }).click();
   await expect(page).toHaveURL(/\/prepare\/behavioral$/);
   await expect(page.getByRole("heading", { level: 1, name: "The Interview Room" })).toBeVisible();
   await expect(page.getByRole("button", { name: "Start session" })).toBeVisible();
   await expect(page.getByRole("tab", { name: /Text mock/ })).toHaveCount(0);
   await expect(page.getByRole("button", { name: "Start empty" })).toHaveCount(0);

   await page.getByRole("tab", { name: "Data" }).click();
   await page.getByRole("button", { name: "Start empty" }).click();
   await page.getByRole("button", { name: "Erase and start empty" }).click();
   await expect(page.getByRole("heading", { name: "Start with one experience" })).toBeVisible();

   await page.getByRole("button", { name: "Add an experience" }).press("Enter");
   const cancelledAddForm = page.getByRole("form", { name: "Add an experience" });
   await expect(cancelledAddForm).toBeVisible();
   await expect(cancelledAddForm.getByLabel(/^Title/)).toBeFocused();
   const cancelAdd = cancelledAddForm.getByRole("button", { name: "Cancel" });
   await cancelAdd.focus();
   await page.keyboard.press("Enter");
   await expect(page.getByRole("button", { name: "Add an experience" })).toBeFocused();

   await page.getByRole("button", { name: "Add an experience" }).press("Enter");
   await expect(page.getByRole("form", { name: "Add an experience" }).getByLabel(/^Title/)).toBeFocused();
   await expect(page.getByText("No experiences yet.")).toBeVisible();
   await page.getByLabel(/^Title/).fill("Billing engineer");
   await page.getByLabel(/^Organization/).fill("Northwind");
   await page.getByLabel(/^Started/).fill("2024-01");
   await page.getByRole("button", { name: "Add to timeline" }).click();
   await expect(page.getByRole("heading", { name: "Billing engineer" })).toBeVisible();

   const facts = page.getByRole("region", { name: "Facts for Billing engineer" });
   await facts.getByText("Import résumé or profile text").click();
   const importForm = facts.getByRole("form", { name: "Import text into Billing engineer" });
   await importForm.getByLabel(/^Pasted résumé or profile text/).fill("I owned migration project CODEXXYZ. Delivery improved by 40% after CODEXXYZ ended.");
   await importForm.getByRole("button", { name: "Extract facts to review" }).click();
   await expect(page.getByText(/2 facts added as unconfirmed/)).toBeVisible();
   await page.getByRole("button", { name: /Confirm: I owned migration project/ }).click();
   await page.getByRole("button", { name: /Confirm: Delivery improved by 40%/ }).click();

   await facts.getByText("Paste notes and split them into facts").click();
   await facts.getByLabel("Your notes").fill("I partnered with the payments team on the cutover plan.");
   await facts.getByRole("button", { name: "Suggest facts with AI" }).click();
   const captureSuggestions = page.getByRole("region", { name: /AI suggestions from your notes/ });
   await expect(captureSuggestions).toBeVisible();
   await captureSuggestions.getByRole("checkbox").first().check();
   await captureSuggestions.getByRole("button", { name: /Save .*selected as unconfirmed/ }).click();
   await page.getByRole("button", { name: /Confirm: I partnered with the payments team/ }).click();

   const experienceCard = page.getByRole("listitem", { name: "Billing engineer" });
   const correctFact = experienceCard.getByRole("button", { name: /Correct: I owned migration project/ });
   await expect(correctFact).toBeEnabled();
   await correctFact.focus();
   await page.keyboard.press("Enter");
   await expect(experienceCard.getByLabel(/Fact, in your words/)).toBeFocused();
   const factCancel = experienceCard.getByRole("button", { name: "Cancel" });
   await factCancel.focus();
   await page.keyboard.press("Enter");
   await expect(correctFact).toBeFocused();

   const editDetails = experienceCard.getByRole("button", { name: "Edit details" });
   await editDetails.press("Enter");
   const editForm = experienceCard.getByRole("form", { name: "Edit Billing engineer" });
   await expect(editForm.getByLabel(/^Title/)).toBeFocused();
   const cancelEdit = editForm.getByRole("button", { name: "Cancel" });
   await cancelEdit.focus();
   await page.keyboard.press("Enter");
   await expect(editDetails).toBeFocused();

   const deleteExperience = experienceCard.getByRole("button", { name: "Delete experience" });
   await deleteExperience.press("Enter");
   await expect(experienceCard.getByRole("button", { name: "Keep" })).toBeFocused();
   await page.keyboard.press("Enter");
   await expect(deleteExperience).toBeFocused();

   await page.getByRole("tab", { name: /Story map/ }).click();
   await page.getByRole("button", { name: "Draft with AI" }).click();
   const draft = page.getByRole("region", { name: "Draft a story with AI" });
   for (const box of await draft.getByRole("checkbox").all()) await box.check();
   await draft.getByLabel(/Title/).fill("Billing migration");
   await draft.getByRole("button", { name: "Preview draft" }).click();
   await draft.getByRole("button", { name: "Save as story" }).click();
   const story = page.getByRole("article", { name: "Billing migration" });
   await expect(story).toBeVisible();

   await story.getByRole("button", { name: "Suggest mappings with AI" }).click();
   await story.getByRole("button", { name: "Accept mapping: Ownership and accountability" }).click();
   await expect(story.getByText("Accepted").first()).toBeVisible();

   await page.getByRole("tab", { name: "Evidence Grid" }).click();
   await page.getByRole("button", { name: "Find stories for Navigating ambiguity" }).press("Enter");
   await expect(page.getByText("No story is mapped here yet.")).toBeVisible();
   await page.getByRole("button", { name: "Show all" }).press("Enter");
   const storiesHeading = page.getByRole("heading", { name: "Stories" });
   await expect(storiesHeading).toBeFocused();
   expect(await storiesHeading.evaluate((element) => getComputedStyle(element).boxShadow), "keyboard focus lands on a visibly ringed target").not.toBe("none");
   await page.getByRole("button", { name: "New story" }).press("Enter");
   await expect(page.getByRole("heading", { name: "New story" })).toBeVisible();
   await page.getByRole("button", { name: "Cancel" }).press("Enter");
   await expect(page.getByRole("button", { name: "New story" })).toBeFocused();
   await page.getByRole("tab", { name: "Evidence Grid" }).click();
   await page.getByLabel(/^Job description/).fill("You will own production service migrations, partner across cross-functional teams, and mentor engineers.");
   await page.getByRole("button", { name: "Check fit" }).click();
   await expect(page.getByText("Fit against your confirmed stories")).toBeVisible();
   await expect(page.getByText("Ownership and accountability").first()).toBeVisible();
   await expect(page.getByText("Collaboration").first()).toBeVisible();

   await page.getByRole("tab", { name: /Company plans/ }).click();
   await page.getByRole("button", { name: "Add a company plan" }).click();
   await page.getByRole("textbox", { name: "Company" }).fill("Acme");
   await page.getByRole("textbox", { name: "Role" }).fill("Senior backend engineer");
   await page.getByRole("checkbox", { name: "Ownership and accountability" }).check();
   await page.getByRole("checkbox", { name: "Collaboration" }).check();
   await page.getByRole("button", { name: "Add company plan" }).click();
   await expect(page.getByRole("heading", { name: "Acme" })).toBeVisible();
   await expect(page.getByText("Readiness by competency")).toBeVisible();

   await page.getByRole("tab", { name: "Room" }).click();
   await page.getByLabel(/^Company plan/).selectOption({ label: "Acme — Senior backend engineer" });
   await page.getByRole("button", { name: "Start session" }).click();
   await expect(page.getByRole("heading", { name: "Text mock session", exact: true })).toBeVisible();
   await page.getByLabel(/^Prompt shown to you/).fill("Tell me about a time you owned a migration.");
   await page.getByLabel(/^Your answer/).fill("At Northwind the billing migration was behind schedule. I owned the cutover plan and partnered with payments. Delivery improved by 40% after launch.");
   await expect(page).toHaveURL(/practice_session=/);
   const legacy = new URL(page.url());
   legacy.searchParams.set("view", "practice");
   await page.goto(legacy.toString());
   await expect(page.getByRole("tab", { name: "Room", selected: true })).toBeVisible();
   await page.reload();
   await expect(page.getByLabel(/^Prompt shown to you/)).toHaveValue("Tell me about a time you owned a migration.");
   await expect(page.getByLabel(/^Your answer/)).toHaveValue("At Northwind the billing migration was behind schedule. I owned the cutover plan and partnered with payments. Delivery improved by 40% after launch.");
   await page.getByRole("button", { name: "Add answer" }).click();
   await expect(page.getByText(/Prompt 1: Tell me about a time/)).toBeVisible();
   await page.getByRole("button", { name: "Get feedback" }).click();
   await expect(page.getByRole("heading", { name: "Generated feedback" })).toBeVisible();
   await expect(page.getByRole("heading", { name: "Saved feedback" })).toBeVisible();
   await page.getByLabel(/^Experience for saved facts/).selectOption({ label: "Billing engineer" });
   await page.getByRole("button", { name: "Save as suggestion" }).first().click();
   await expect(page.getByRole("button", { name: "Saved" }).first()).toBeVisible();

   const [discardWarning] = await Promise.all([
      page.waitForEvent("dialog").then(async (dialog) => {
         const message = dialog.message();
         await dialog.accept();
         return message;
      }),
      page.getByRole("tab", { name: /Recall/ }).click(),
   ]);
   expect(discardWarning).toContain("discard the unsaved fact suggestions");
   await page.getByLabel(/^Story/).selectOption({ label: "Billing migration" });
   await page.getByRole("button", { name: "Add recall card" }).click();
   await page.getByRole("button", { name: "Show story" }).click();
   await page.getByRole("button", { name: /Good: next review/ }).click();
   await expect(page.getByText("1 review completed")).toBeVisible();

   await page.getByRole("tab", { name: /Company plans/ }).click();
   await page.getByRole("button", { name: /Acme/ }).click();
   await expect(page.getByRole("heading", { name: "Next steps" })).toBeVisible();
   await page.getByRole("button", { name: "Billing migration" }).first().click();
   await expect(page.getByRole("article", { name: "Billing migration" })).toBeVisible();
});
test("typed delete-all submitted with Enter moves focus out of the field to the Your data heading", async ({ page }) => {
   await prepApi().attach(page);
   await page.goto("/prepare/behavioral");
   await page.getByRole("tab", { name: "Data" }).click();
   const field = page.getByLabel(/Type "delete" to confirm/);
   await field.click();
   await field.pressSequentially("delete");
   await field.press("Enter");
   await expect(page.getByRole("heading", { name: "Your data" })).toBeFocused();
});
