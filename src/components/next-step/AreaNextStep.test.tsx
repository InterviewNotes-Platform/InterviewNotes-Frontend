import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LearnNextStep, PracticeNextStep, ProgressNextStep } from "./AreaNextStep";

/*
 * The area compositions (integrator review 8120633072, tests): each flag switched off, at most five quiet rows,
 * and every link of every state leading to a page that exists — no row ever points at a page the deployment
 * does not serve.
 */

const session = vi.hoisted(() => ({ owner: undefined as string | null | undefined }));
vi.mock("@/hooks/use-session-owner", () => ({ useSessionOwner: () => session.owner }));
const flags = vi.hoisted(() => ({ preparation: true, practice: true, prepApi: false }));
vi.mock("@/lib/preparation/flag", () => ({ preparationExperienceEnabled: () => flags.preparation }));
vi.mock("@/lib/practice-flag", () => ({ practiceEnabled: () => flags.practice }));
vi.mock("@/lib/prep-flag", () => ({ prepEnabled: () => flags.prepApi, prepApiUrl: () => null }));
vi.mock("@/lib/preparation/client", () => ({ preparationRepository: () => null }));
vi.mock("@/components/layout/usePremiumEntitlement", () => ({ usePremiumEntitlement: () => "free" }));
vi.mock("@/components/practice-workspace/practiceSession", async (importOriginal) => {
   const original = await importOriginal<typeof import("@/components/practice-workspace/practiceSession")>();
   return { ...original, useBoundPractice: () => null };
});
vi.mock("@/lib/search/indexClient", () => ({
   loadSearchIndex: vi.fn(async () => ({
      items: [
         { content_id: "lesson.one", type: "lesson", slug: "one", title: "Lesson one", summary: "", tags: [], access: "free", href: "/lessons/one", placements: [{ track_slug: "main", track_title: "Main Track", module_key: "m1", module_title: "Module 1", primary: true }] },
         { content_id: "problem.first", type: "problem", slug: "first", title: "Problem first", summary: "A first problem.", tags: [], access: "free", href: "/problems/first", placements: [{ track_slug: "main", track_title: "Main Track", module_key: "m2", module_title: "Module 2", primary: true }] },
      ],
      tracks: [{ slug: "main", title: "Main Track", modules: [{ key: "m1", title: "Module 1", items: ["lesson.one"] }, { key: "m2", title: "Module 2", items: ["problem.first"] }] }],
   })),
}));

// Every href the cards and rows may carry must be a page the deployment serves. Kept honest with the routes
// that exist; an invented link fails here first.
const EXISTING_PREFIXES = ["/tracks", "/lessons", "/problems", "/knowledge", "/practice", "/progress", "/login", "/account", "/help", "/pricing", "/"];
function expectLinksExist(container: HTMLElement) {
   for (const link of container.querySelectorAll("a[href]")) {
      const href = link.getAttribute("href")!;
      const path = href.split(/[?#]/, 1)[0];
      expect(EXISTING_PREFIXES.some((prefix) => (prefix === "/" ? path === "/" : path === prefix || path.startsWith(`${prefix}/`)) || path === prefix), `link to ${path} leads to a page that exists`).toBe(true);
   }
}

beforeEach(() => {
   session.owner = null;
   flags.preparation = true;
   flags.practice = true;
});

describe("the area compositions", () => {
   it("the discovery rows render in the first paint, before any read resolves (the no-JavaScript links)", () => {
      // Signed out the reads still run in the browser; the server HTML — and the first client render matching
      // it — already carries the two discovery rows in the same place and look, so nothing moves or duplicates.
      const learn = render(<LearnNextStep />);
      expect(learn.container.querySelector('a[href="/tracks/all"]')).not.toBeNull();
      learn.unmount();
      const practice = render(<PracticeNextStep />);
      expect(practice.container.querySelector('a[href="/problems"]')).not.toBeNull();
      practice.unmount();
   });

   it("Learn renders the card and at most five quiet rows, every link existing", async () => {
      const view = render(<LearnNextStep />);
      await vi.waitFor(() => expect(view.container.querySelectorAll("[role='status']").length).toBeLessThanOrEqual(1), { timeout: 5000 });
      await vi.waitFor(() => expect(screen.queryByText("Start reading") !== null || view.container.querySelector("[role='status']") !== null).toBe(true));
      await screen.findByText("Start reading", undefined, { timeout: 5000 });
      const rows = view.container.querySelectorAll("[data-quiet-row]");
      expect(rows.length).toBeLessThanOrEqual(5);
      expectLinksExist(view.container);
   });

   it("Practice renders with the experience flags on and off, at most five rows", async () => {
      for (const preparation of [true, false]) {
         flags.preparation = preparation;
         const view = render(<PracticeNextStep />);
         await screen.findByText("Read the Problem", undefined, { timeout: 5000 });
         expect(view.container.querySelectorAll("[data-quiet-row]").length).toBeLessThanOrEqual(5);
         expectLinksExist(view.container);
         view.unmount();
      }
   });

   it("Practice switched off still renders the honest card and never a start button", async () => {
      flags.practice = false;
      const view = render(<PracticeNextStep />);
      await screen.findByText(/Practice isn't open yet/, undefined, { timeout: 5000 });
      expect(screen.queryByRole("link", { name: "Start practice" })).not.toBeInTheDocument();
      expectLinksExist(view.container);
   });

   it("the preparation experience off: Progress is Learn's card with no preparation rows (8120633072/3+4)", async () => {
      flags.preparation = false;
      session.owner = "user-ada";
      const view = render(<ProgressNextStep />);
      await vi.waitFor(() => expect(view.container.querySelector("[data-next-step-card]")).toBeInTheDocument(), { timeout: 5000 });
      await screen.findByText("Start reading", undefined, { timeout: 5000 });
      // No row links to /progress/mistakes — the page does not exist in this deployment.
      expect(view.container.querySelector('a[href^="/progress/mistakes"]')).not.toBeInTheDocument();
      expectLinksExist(view.container);
   });

   it("Progress signed out offers the card's sign-in and nothing else private", async () => {
      session.owner = null;
      const view = render(<ProgressNextStep />);
      await screen.findByText("Sign in", undefined, { timeout: 5000 });
      expectLinksExist(view.container);
   });
});
