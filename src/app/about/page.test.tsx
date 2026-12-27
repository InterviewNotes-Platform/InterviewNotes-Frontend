import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/about" }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false }) }));

import AboutPage from "./page";

describe("the About page (design About B)", () => {
   it("carries the kicker, one h1, the lead and the body copy, and no Track names or counts", () => {
      render(<AboutPage />);
      expect(document.querySelector("main")?.textContent).toContain("About");
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getByRole("heading", { level: 1, name: "Interview prep you can read" })).toBeTruthy();
      expect(screen.getByText(/teaches ML and AI engineering interviews as written Lessons/)).toBeTruthy();
      // No quiz is published and the setting is off, so the page promises none until they are live (SEO audit 2026-12-25).
      expect(document.querySelector('main')?.textContent).not.toMatch(/quiz/i);
      expect(document.querySelector("main")?.textContent).not.toMatch(/end to end|founder|customers|\d+ Lessons/i);
   });

   it("links Browse Tracks to the Tracks index and Help and contact to /help", () => {
      render(<AboutPage />);
      expect(screen.getByRole("link", { name: "Browse Tracks" })).toHaveAttribute("href", "/tracks");
      expect(screen.getByRole("link", { name: "Help and contact" })).toHaveAttribute("href", "/help");
   });

   it("presents the steps as a real ordered list in order, with no Quiz step while none is live", () => {
      render(<AboutPage />);
      const list = document.querySelector("ol");
      expect(list).not.toBeNull();
      const names = [...list!.querySelectorAll("li")].map((li) => li.textContent);
      expect(names).toHaveLength(4);
      expect(names[0]).toContain("Track");
      expect(names[1]).toContain("Module");
      expect(names[2]).toContain("Lesson");
      expect(names[3]).toContain("Problem");
      expect(names[0]).toContain("A path through one interview type");
      expect(names[3]).toContain("Practise it like the interview");
   });

   it("carries no tab bar of its own: the bar is placed once in the shell (owner decision 2026-12-27), and /about marks no tab current there — pinned in BottomTabBar.test.tsx", () => {
      render(<AboutPage />);
      expect(document.querySelector("[data-bottom-tabs]")).toBeNull();
   });
});
