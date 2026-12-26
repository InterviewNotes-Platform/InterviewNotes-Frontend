import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LockedParts } from "./LockedParts";
import type { CatalogLockedParts } from "@/lib/catalog/types";

const entry = (overrides: Partial<CatalogLockedParts> = {}): CatalogLockedParts => ({
   spine_position: "reference_solution",
   section_count: 2,
   approx_words: 700,
   section_titles: ["Reference design", "Alternative: keep the model synchronous"],
   ...overrides,
});

describe("LockedParts", () => {
   it("renders the chip, the count and size, the disclosed titles in order and the one plans link", () => {
      render(<LockedParts entries={[entry()]} />);
      expect(screen.getByText("Premium")).toBeInTheDocument();
      expect(screen.getByText("2 parts · about 700 words")).toBeInTheDocument();
      const items = screen.getAllByRole("listitem");
      expect(items.map((item) => item.textContent)).toEqual(["Reference design", "Alternative: keep the model synchronous"]);
      expect(screen.getByRole("link", { name: "See Premium plans" })).toHaveAttribute("href", "/pricing");
   });

   it("shows the count without the list when no disclosed title exists", () => {
      render(<LockedParts entries={[entry({ section_count: 1, section_titles: [null] })]} />);
      expect(screen.getByText("1 part · about 700 words")).toBeInTheDocument();
      expect(screen.queryByRole("list")).not.toBeInTheDocument();
   });

   it("a null title is absent from the list, never replaced by a type label", () => {
      render(<LockedParts entries={[entry({ section_titles: ["Reference design", null] })]} />);
      const items = screen.getAllByRole("listitem");
      expect(items).toHaveLength(1);
      expect(items[0]).toHaveTextContent("Reference design");
   });

   it("renders nothing for no entries", () => {
      const { container } = render(<LockedParts entries={[]} />);
      expect(container).toBeEmptyDOMElement();
   });

   it("names the position of an entry outside its chapter, and stays unnamed inside it", () => {
      const { unmount } = render(<LockedParts entries={[entry()]} withPositionNames />);
      expect(screen.getByText("Reference solution")).toBeInTheDocument();
      expect(screen.getByText("2 parts · about 700 words")).toBeInTheDocument();
      unmount();
      render(<LockedParts entries={[entry()]} />);
      expect(screen.queryByText("Reference solution")).not.toBeInTheDocument();
   });

   it("names nothing for a null-position entry — Knowledge has no position to name", () => {
      render(<LockedParts entries={[entry({ spine_position: null })]} withPositionNames />);
      expect(screen.queryByText("Reference solution")).not.toBeInTheDocument();
      expect(screen.getByText("2 parts · about 700 words")).toBeInTheDocument();
   });

});
