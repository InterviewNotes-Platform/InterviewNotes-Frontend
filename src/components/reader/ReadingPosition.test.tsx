import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LessonStepBar } from "./ReadingPosition";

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
