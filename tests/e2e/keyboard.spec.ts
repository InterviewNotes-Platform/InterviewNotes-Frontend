import { expect, test } from "@playwright/test";

test("plain links show a visible keyboard focus outline", async ({ page }) => {
    await page.goto("/login");
    await page.keyboard.press("Tab"); // skip link
    await page.keyboard.press("Tab");

    const logo = page.getByRole("banner").getByRole("link", { name: "InterviewNotes" });
    await expect(logo).toBeFocused();
    await expect(logo).not.toHaveCSS("outline-style", "none");
});

test.describe("the phone Account sheet", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    // Below 768 px the header's menu button is hidden and the Account sheet takes over everything only the
    // menu held (owner decision 2026-12-27): the keyboard operability this suite pins moves with it.
    test("opens, closes and restores focus from the keyboard", async ({ page }) => {
        await page.goto("/login");
        const trigger = page.getByRole("button", { name: "Account" }).first();

        // The bar sits in the tab order at the document's end: tab round the page until the Account tab
        // has focus, exactly as a keyboard reader reaches it.
        let reached = false;
        for (let stop = 0; stop < 160 && !reached; stop++) {
            await page.keyboard.press("Tab");
            reached = await trigger.evaluate((element) => element === document.activeElement);
        }
        expect(reached, "the Account tab is reachable by keyboard").toBe(true);

        await page.keyboard.press("Enter");
        const sheet = page.getByRole("dialog", { name: "Account" });
        await expect(sheet).toBeVisible();
        // Focus moves inside the open sheet.
        await expect.poll(async () => page.evaluate(() => document.activeElement?.closest("[role='dialog']") !== null)).toBe(true);

        await page.keyboard.press("Escape");
        await expect(sheet).toHaveCount(0);
        await expect(trigger).toBeFocused();
    });
});
