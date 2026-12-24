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
      expect(screen.getByText(/Many Lessons end with a short quiz/)).toBeTruthy();
      expect(document.querySelector("main")?.textContent).not.toMatch(/end to end|founder|customers|\d+ Lessons/i);
   });

   it("links Browse Tracks to the Tracks index and Help and contact to /help", () => {
      render(<AboutPage />);
      expect(screen.getByRole("link", { name: "Browse Tracks" })).toHaveAttribute("href", "/tracks");
      expect(screen.getByRole("link", { name: "Help and contact" })).toHaveAttribute("href", "/help");
   });

   it("presents the five steps as a real ordered list in order", () => {
      render(<AboutPage />);
      const list = document.querySelector("ol");
      expect(list).not.toBeNull();
      const names = [...list!.querySelectorAll("li")].map((li) => li.textContent);
      expect(names).toHaveLength(5);
      expect(names[0]).toContain("Track");
      expect(names[1]).toContain("Module");
      expect(names[2]).toContain("Lesson");
      expect(names[3]).toContain("Quiz");
      expect(names[4]).toContain("Problem");
      expect(names[0]).toContain("A path through one interview type");
      expect(names[4]).toContain("Practise it like the interview");
   });

   it("marks no tab current on the phone tab bar", () => {
      render(<AboutPage />);
      expect(document.querySelector("[data-bottom-tabs]")).not.toBeNull();
      expect(document.querySelectorAll('[data-bottom-tabs] [aria-current="page"]')).toHaveLength(0);
   });
});
