import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ChapterBar, LessonStepBar, OnThisPage, PlaceChip } from "./ReadingPosition";

vi.mock("next/navigation", () => ({ usePathname: () => "/lessons/a", useRouter: () => ({ push: vi.fn() }) }));

const CONTENTS = [{ id: "one", level: 2 as const, text: "One" }];
const neighbour = (title: string) => ({ href: `/lessons/${title}`, title, premium: false });

describe("LessonStepBar", () => {
   it("steps to the first chapter before it, and back to the previous item", () => {
      render(<LessonStepBar entries={CONTENTS} previous={neighbour("before")} next={neighbour("after")} />);
      expect(screen.getByRole("link", { name: "Next: chapter 1" })).toHaveAttribute("href", "#one");
      expect(screen.getByRole("link", { name: "Previous: before" })).toHaveAttribute("href", "/lessons/before");
   });

   it("leaves the link pointing where it was clicked until the browser has followed it", async () => {
      const two = [...CONTENTS, { id: "two", level: 2 as const, text: "Two" }];
      render(<LessonStepBar entries={two} previous={null} next={null} />);
      fireEvent.click(screen.getByRole("link", { name: "Next: chapter 1" }));
      expect(screen.getByRole("link", { name: "Next: chapter 1" })).toHaveAttribute("href", "#one");
      expect(await screen.findByRole("link", { name: "Next: chapter 2" })).toHaveAttribute("href", "#two");
   });

   it("offers the next item where there is no further chapter", () => {
      render(<LessonStepBar entries={[]} previous={null} next={neighbour("after")} />);
      expect(screen.getByRole("link", { name: "Next: after" })).toHaveAttribute("href", "/lessons/after");
   });

   it("is absent with nowhere to go", () => {
      const { container } = render(<LessonStepBar entries={[]} previous={null} next={null} />);
      expect(container).toBeEmptyDOMElement();
   });
});

describe("PlaceChip (FE-3 §7.6)", () => {
   const chip = () => document.querySelector('[data-slot="place-chip"]')!;

   it("names the Track and the Module, and no chapter before the first heading (FE-3L R4: one model with the step bar)", () => {
      render(<PlaceChip entries={[...CONTENTS, { id: "two", level: 2, text: "Two" }]} track="GenAI" module={3} />);
      expect(chip()).toHaveTextContent("GenAI · Module 3");
      expect(chip()).not.toHaveTextContent("chapter");
      expect(chip()).toHaveClass("md:hidden");
   });

   it("names no chapter for a Lesson without any", () => {
      render(<PlaceChip entries={[]} track="GenAI" module={1} />);
      expect(chip().textContent).toBe("GenAI · Module 1");
   });
});

// N5: no chapter count may ever render a zero total, whatever the contents' shape — a one-chapter Lesson,
// a Lesson whose headings are all sections, or one with no contents at all (specs#479).
describe("chapter counts never name a zero total (N5)", () => {
   const shapes: [string, { id: string; level: 2 | 3; text: string }[]][] = [
      ["no contents", []],
      ["one chapter", [{ id: "only", level: 2, text: "Only" }]],
      ["sections only", [
         { id: "a", level: 3, text: "A" },
         { id: "b", level: 3, text: "B" },
      ]],
   ];
   for (const [label, entries] of shapes) {
      it(`${label}: OnThisPage, ChapterBar, PlaceChip and the step bar are free of any zero total`, () => {
         const { container } = render(
            <>
               <OnThisPage entries={entries} />
               <ChapterBar entries={entries} />
               <PlaceChip entries={entries} track="GenAI" module={1} />
               <LessonStepBar entries={entries} previous={null} next={null} />
            </>
         );
         expect(container.textContent).not.toMatch(/of 0|\/ 0/);
         for (const node of container.querySelectorAll("[aria-label]")) expect(node.getAttribute("aria-label")).not.toMatch(/of 0/);
      });
   }
});
