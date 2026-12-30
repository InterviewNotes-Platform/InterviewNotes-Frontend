import { describe, expect, it, vi, afterEach } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({ usePathname: () => "/progress" }));
// The catalog read is the framework's own concern; the shell's tests never wait on a backend.
vi.mock("@/app/prepare/itemTitles", () => ({ loadItemTitles: async () => null }));

import ProgressPage, { metadata } from "./page";

/** The page is an async server component now: render what it resolves to, the way the framework would. */
async function renderPage(): Promise<string> {
   return renderToString(await ProgressPage());
}

describe("the /progress page (design ruling 8104874391)", () => {
   afterEach(() => {
      vi.unstubAllEnvs();
   });

   it("is exactly what dev carries while the preparation flag is off: the universal not-switched-on state", async () => {
      const html = await renderPage();
      expect(html).toContain("Your plan, what is due and your notes will show here once Progress opens.");
   });

   it("is never indexed and never a 404", async () => {
      expect(metadata.robots).toMatchObject({ index: false, follow: false });
      await expect(renderPage()).resolves.not.toThrow();
   });

   it("with the flag on, the shell still renders no learner figure: the preparation island is client-side", async () => {
      vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "true");
      const html = await renderPage();
      // The island renders its checking state in the shell — never a number, never a fabricated row.
      expect(html).not.toContain("Progress is not switched on yet");
      expect(html).not.toMatch(/\d+ of \d+/);
   });
});
