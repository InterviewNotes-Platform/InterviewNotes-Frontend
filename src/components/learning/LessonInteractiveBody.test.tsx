import { render, screen } from "@testing-library/react";
import { ReaderToolStoreProvider } from "@/components/reader/readerState";
import { describe, expect, it, vi } from "vitest";
import { LessonInteractiveBody } from "./LessonInteractiveBody";
import type { CatalogItem } from "@/lib/catalog/types";
import type { ArchitectureInteractionView } from "./sceneTypes";

// The figure enhancement is an async server component in the real tree — the layout computation awaits
// elkjs — and jsdom cannot render async components. These tests pin the wiring (anchor placement, prose
// preservation, heading ids), so the boundary is stubbed synchronously with the view's own data; the
// diagram itself is pinned in src/lib/flow and in the browser suite.
vi.mock("@/components/learning/flow/FlowDiagramServer", () => ({
   FlowDiagramServer: ({ view }: { view: ArchitectureInteractionView }) => (
      <section data-flow-diagram-stub="">
         <h3>{view.title}</h3>
         {(view.scene?.nodes ?? []).map((node) => (
            <span key={node.node_id}>{node.label}</span>
         ))}
      </section>
   ),
}));

/**
 * The Lesson-surface wiring: enhancement exactly at the contract fallback anchor, everything else byte-for-byte
 * as authored, and absence/malformation meaning static Markdown only.
 */

const BODY = [
   "Opening prose.",
   "",
   "## The loop {#the-loop}",
   "",
   "Prose before the figure.",
   "",
   "| head | other |",
   "| --- | --- |",
   "| a | b |",
   "",
   "```mermaid",
   "graph LR",
   "  client-->server",
   "```",
   "",
   "Prose after the figure.",
   "",
   "## Another chapter {#another}",
   "",
   "| second | table |",
   "| --- | --- |",
   "| c | d |",
   "",
   "Closing prose.",
].join("\n");

const PAYLOAD = {
   schema: "educational-interaction@1",
   kind: "concept_flow",
   kind_version: 1,
   interaction_id: "interaction.lesson.demo.figure-a",
   title: "The demo loop",
   summary: "A demo figure.",
   owning_section_id: "the-loop",
   fallback: { section_id: "the-loop", mermaid_index: 0 },
   scene: {
      layout: "graph",
      lanes: [{ lane_id: "lane-a", label: "Lane", order: 1 }],
      nodes: [
         { node_id: "client", label: "Demo client", lane_id: "lane-a" },
         { node_id: "server", label: "Demo server", lane_id: "lane-a" },
      ],
      edges: [{ edge_id: "e1", source: "client", target: "server" }],
   },
};

function itemWith(interactions: unknown): CatalogItem {
   return {
      id: "lesson.demo",
      type: "lesson",
      slug: "demo",
      title: "Demo",
      summary: "Demo.",
      tags: [],
      difficulty: null,
      level: "foundational",
      access: "free",
      body: { format: "markdown@1", text: BODY },
      headings: [
         { id: "the-loop", level: 2, text: "The loop", authored: true },
         { id: "another", level: 2, text: "Another chapter", authored: true },
      ],
      sections: [],
      sections_withheld: false,
      ...(interactions !== undefined ? { educational_interactions: interactions } : {}),
   } as unknown as CatalogItem;
}

describe("LessonInteractiveBody", () => {
   it("gives every rendered chapter heading its server id across the fragments", () => {
      const { container } = render(
         <ReaderToolStoreProvider>
            <LessonInteractiveBody item={itemWith([PAYLOAD])} stayOnDeployment={false} reading={{ headings: itemWith([PAYLOAD]).headings, exhibits: true }} />
         </ReaderToolStoreProvider>,
      );
      expect(container.querySelector("#the-loop")).not.toBeNull();
      expect(container.querySelector("#another")).not.toBeNull();
   });
   it("scopes exhibit anchors uniquely across fragments at identical fragment-relative positions", () => {
      // Two chapters of identical shape: each table sits at the same offset within its fragment, so only a
      // per-fragment exhibit scope keeps the anchors apart (the pin key derives from the anchor).
      const twinBody = [
         "Intro.",
         "",
         "## Alpha ch {#alpha-ch}",
         "",
         "| h | o |",
         "| --- | --- |",
         "| x | y |",
         "",
         "```mermaid",
         "graph LR",
         "  client-->server",
         "```",
         "",
         "## Omega ch {#omega-ch}",
         "",
         "| h | o |",
         "| --- | --- |",
         "| x | y |",
      ].join("\n");
      const item = itemWith([PAYLOAD]);
      const twinItem = {
         ...item,
         body: { format: "markdown@1", text: twinBody },
         headings: [
            { id: "alpha-ch", level: 2, text: "Alpha ch", authored: true },
            { id: "omega-ch", level: 2, text: "Omega ch", authored: true },
         ],
      } as unknown as CatalogItem;
      const { container } = render(
         <ReaderToolStoreProvider>
            <LessonInteractiveBody item={twinItem} stayOnDeployment={false} reading={{ headings: twinItem.headings, exhibits: true }} />
         </ReaderToolStoreProvider>,
      );
      const ids = [...container.querySelectorAll("[id^=exhibit-]")].map((node) => node.id);
      expect(ids.length).toBeGreaterThanOrEqual(2);
      expect(new Set(ids).size).toBe(ids.length);
   });
   it("renders the figure card at the anchor with the prose around it intact", () => {
      render(<LessonInteractiveBody item={itemWith([PAYLOAD])} stayOnDeployment={false} />);
      expect(screen.getByText("The demo loop")).toBeInTheDocument();
      expect(screen.getByText("Demo client")).toBeInTheDocument();
      expect(screen.getByText("Prose before the figure.")).toBeInTheDocument();
      expect(screen.getByText("Prose after the figure.")).toBeInTheDocument();
      expect(screen.getByText("Opening prose.")).toBeInTheDocument();
      expect(screen.getByText("Closing prose.")).toBeInTheDocument();
      // The static fallback is not duplicated.
      expect(document.body.textContent).not.toContain("client-->server");
   });
   it("renders byte-for-byte static markdown when the array is absent, empty or malformed", () => {
      for (const interactions of [undefined, [], [{ garbage: true }], "not-an-array"]) {
         const { unmount } = render(<LessonInteractiveBody item={itemWith(interactions)} stayOnDeployment={false} />);
         expect(screen.queryByText("The demo loop")).not.toBeInTheDocument();
         expect(screen.getByText("Prose before the figure.")).toBeInTheDocument();
         unmount();
      }
   });
   it("a payload whose anchor does not resolve leaves the figure static", () => {
      const stale = { ...PAYLOAD, fallback: { section_id: "the-loop", mermaid_index: 4 } };
      render(<LessonInteractiveBody item={itemWith([stale])} stayOnDeployment={false} />);
      expect(screen.queryByText("The demo loop")).not.toBeInTheDocument();
      expect(screen.getByText("Prose before the figure.")).toBeInTheDocument();
   });
   it("a payload anchored to a section the lesson does not have renders nowhere", () => {
      const orphaned = { ...PAYLOAD, owning_section_id: "missing", fallback: { section_id: "missing", mermaid_index: 0 } };
      render(<LessonInteractiveBody item={itemWith([orphaned])} stayOnDeployment={false} />);
      expect(screen.queryByText("The demo loop")).not.toBeInTheDocument();
   });
});
