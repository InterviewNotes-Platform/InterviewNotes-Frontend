import type { ComponentProps } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

import { CurriculumMap, type CurriculumMapSubdomain } from "./CurriculumMap";

const SUBDOMAINS: CurriculumMapSubdomain[] = [
   {
      key: "retrieval",
      title: "Retrieval and generation",
      designs: [
         { id: "problem.document-qa", href: "/problems/document-qa", title: "Document question answering", summary: "Ground answers in private documents.", access: "free" },
         { id: "problem.ticket-search", href: "/problems/ticket-search", title: "Ticket search", access: "premium" },
      ],
   },
   { key: "serving", title: "Serving", designs: [{ id: "problem.model-gateway", href: "/problems/model-gateway", title: "Model gateway", access: "free" }] },
];

describe("design-first curriculum map", () => {
   it("renders one column per subdomain with its design tiles in API order", () => {
      render(<CurriculumMap subdomains={SUBDOMAINS} />);
      expect(screen.getByRole("heading", { name: "Retrieval and generation 2 designs" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Serving 1 design" })).toBeInTheDocument();
      expect(screen.getAllByRole("button", { pressed: false }).map((button) => button.textContent)).toEqual([
         expect.stringContaining("Document question answering"),
         expect.stringContaining("Ticket search"),
         expect.stringContaining("Model gateway"),
      ]);
      expect(document.querySelectorAll('[data-slot="architecture-thumb"]')).toHaveLength(0);
   });

   it("selects a tile in place, then only the panel's explicit Open design action navigates", async () => {
      render(<CurriculumMap subdomains={SUBDOMAINS} />);
      const tile = screen.getByRole("button", { name: /Document question answering/ });
      fireEvent.click(tile);
      expect(tile).toHaveAttribute("aria-pressed", "true");
      const panel = screen.getByRole("complementary");
      expect(within(panel).getByRole("heading", { name: "Document question answering" })).toBeInTheDocument();
      expect(within(panel).getByText("Retrieval and generation")).toBeInTheDocument();
      expect(within(panel).getByText("Ground answers in private documents.")).toBeInTheDocument();
      expect(within(panel).getByRole("link", { name: "Open design" })).toHaveAttribute("href", "/problems/document-qa");
      expect(within(panel).getByRole("link", { name: "Open design" })).toHaveAttribute("data-prefetch", "false");
      fireEvent.click(tile);
      expect(tile).toHaveAttribute("aria-pressed", "false");
      expect(within(panel).getByText(/Columns are the Track’s subdomains/)).toBeInTheDocument();
      fireEvent.click(tile);
      expect(tile).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(within(panel).getByRole("button", { name: "Clear" }));
      expect(tile).toHaveAttribute("aria-pressed", "false");
      expect(within(panel).getByText(/Columns are the Track’s subdomains/)).toBeInTheDocument();
      await waitFor(() => expect(tile).toHaveFocus());
   });

   it("marks access honestly without inventing level, time, prerequisite or quiz metadata", () => {
      render(<CurriculumMap subdomains={SUBDOMAINS} />);
      const premium = screen.getByRole("button", { name: /Ticket search/ });
      expect(premium).toHaveTextContent("Premium");
      expect(premium).toHaveClass("border-dashed");
      expect(screen.getByRole("button", { name: /Document question answering/ })).not.toHaveTextContent("Premium");
      expect(document.body.textContent).not.toMatch(/SDE|\d+\s*min|quiz|Easier after|Leads to/i);
   });
});
