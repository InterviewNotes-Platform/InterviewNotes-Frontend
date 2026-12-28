import type { ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
   permanentRedirect: (url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
   },
}));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { useLinkStatus: () => ({ pending: false }), default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
// The big card is a client island whose reads never resolve in jsdom: it renders its loading skeleton here.
vi.mock("@/components/next-step/AreaNextStep", async () => {
   const { createElement } = await import("react");
   return { PracticeNextStep: () => createElement("section", { "aria-label": "Your next step in Practice" }) };
});

import PracticePage, * as practiceModule from "./page";

describe("/practice (Design A)", () => {
   it("redirects an old filtered link to /problems with the same query, permanently", async () => {
      await expect(PracticePage({ searchParams: Promise.resolve({ tag: "ranking", difficulty: "hard" }) })).rejects.toThrow("NEXT_REDIRECT:/problems?tag=ranking&difficulty=hard");
   });

   it("redirects a paged link too, the cursor is a filter-key", async () => {
      await expect(PracticePage({ searchParams: Promise.resolve({ cursor: "problem.abc" }) })).rejects.toThrow("NEXT_REDIRECT:/problems?cursor=problem.abc");
   });

   it("keeps unknown parameters out of the redirect decision only when no filter key is present", async () => {
      await expect(PracticePage({ searchParams: Promise.resolve({ utter: "nonsense" }) })).resolves.toBeDefined();
   });

   it("with practice on the server always renders the first-visit parts — eyebrow, the H1's second half, the intro paragraph", async () => {
      process.env.NEXT_PUBLIC_PRACTICE_ENABLED = "true";
      try {
         const { container } = render(await PracticePage({ searchParams: Promise.resolve({}) }));
         const parts = container.querySelectorAll("[data-practice-intro]");
         // eyebrow + the H1's span + the paragraph: three carriers, and React never inserts or removes them
         expect(parts.length).toBe(3);
         expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Practice, one Problem at a time.");
         expect(container.textContent).toContain("clarify the requirements, sketch a design, then defend the trade-offs.");
      } finally {
         delete process.env.NEXT_PUBLIC_PRACTICE_ENABLED;
      }
   });

   it("a build with practice off omits the intro parts at the server, exactly as built (MO-1 v1.1 §4)", async () => {
      delete process.env.NEXT_PUBLIC_PRACTICE_ENABLED;
      const { container } = render(await PracticePage({ searchParams: Promise.resolve({}) }));
      expect(container.querySelectorAll("[data-practice-intro]").length).toBe(0);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Practice");
   });

   it("opens on the one big card: the area's single next step", async () => {
      render(await PracticePage({ searchParams: Promise.resolve({}) }));
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Practice");
      expect(screen.getByLabelText("Your next step in Practice")).toBeInTheDocument();
   });

   it("is rendered on demand and titles itself Practice", async () => {
      expect(practiceModule.dynamic).toBe("force-dynamic");
      expect(practiceModule.generateMetadata()).toMatchObject({ title: "Practice | InterviewNotes" });
   });
});
