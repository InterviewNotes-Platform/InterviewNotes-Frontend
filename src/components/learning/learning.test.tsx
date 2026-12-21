import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { architectureView } from "./architectureView";
import { withoutFirstMermaid } from "./withoutFirstMermaid";
import { sceneTextDescription } from "./sceneTypes";
import { SectionSnapshot } from "./SectionSnapshot";
import type { Scene } from "./sceneTypes";

/** A small synthetic scene, deliberately not any real design: two lanes, three nodes, two edges. */
export const SYNTHETIC_SCENE: Scene = {
   lanes: [
      { lane_id: "client", label: "Client", order: 1 },
      { lane_id: "serving", label: "Serving", order: 2 },
   ],
   nodes: [
      { node_id: "alpha", label: "Alpha client", lane_id: "client", kind: "actor", initial_state: "normal" },
      { node_id: "beta", label: "Beta admission", lane_id: "serving", kind: "component", initial_state: "normal" },
      { node_id: "gamma", label: "Gamma store", lane_id: "serving", kind: "data_store", initial_state: "normal" },
   ],
   edges: [
      { edge_id: "alpha-beta", source: "alpha", target: "beta", direction: "forward", semantics: "data", label: "synthetic request" },
      { edge_id: "beta-gamma", source: "beta", target: "gamma", direction: "forward", semantics: "control", label: "synthetic lookup" },
   ],
};

const SERVED = {
   schema: "educational-interaction@1",
   kind: "architecture_flow",
   kind_version: 1,
   title: "Synthetic architecture",
   summary: "Synthetic summary for tests only.",
   capabilities: { static_diagram: true, requirement_highlighting: true, walkthrough: false, what_if: false, decision_pins: false, component_inspector: false, comparisons: false, keep_in_view: false, depth_notes: false },
   scene: SYNTHETIC_SCENE,
   requirement_map: [{ requirement_id: "FR-1", component_ids: ["alpha", "beta"], trace_note: "Synthetic trace note for the test requirement." }],
   section_focus: { requirements: { component_ids: ["beta"], caption: "Beta is central to this synthetic section." } },
};

describe("architectureView", () => {
   it("accepts a well-formed served payload", () => {
      const view = architectureView(SERVED);
      expect(view?.title).toBe("Synthetic architecture");
      expect(view?.scene?.nodes).toHaveLength(3);
      expect(view?.capabilities.static_diagram).toBe(true);
   });

   it("treats absent, malformed and wrong-version payloads as absent", () => {
      expect(architectureView(null)).toBeNull();
      expect(architectureView({})).toBeNull();
      expect(architectureView({ ...SERVED, schema: "other@2" })).toBeNull();
      expect(architectureView({ ...SERVED, kind_version: 2 })).toBeNull();
      expect(architectureView({ ...SERVED, kind: "other_kind" })).toBeNull();
   });

   it("rejects a scene with a dangling edge endpoint rather than rendering a partial lie", () => {
      const bad = { ...SERVED, scene: { ...SYNTHETIC_SCENE, edges: [{ edge_id: "x", source: "alpha", target: "nowhere", direction: "forward", semantics: "data" }] } };
      expect(architectureView(bad)?.scene).toBeUndefined();
   });

   it("reads missing capabilities as false, never open", () => {
      const view = architectureView({ ...SERVED, capabilities: {} });
      expect(view?.capabilities.requirement_highlighting).toBe(false);
   });
});

describe("withoutFirstMermaid", () => {
   it("removes the first complete mermaid fence and keeps the rest of the text", () => {
      const text = "before\n```mermaid caption=\"x\"\ngraph LR\n```\nafter\n```mermaid\ngraph TD\n```\nend";
      const out = withoutFirstMermaid(text);
      expect(out).not.toContain("graph LR");
      expect(out).toContain("before");
      expect(out).toContain("after");
      expect(out).toContain("graph TD");
   });

   it("returns the input unchanged when there is no mermaid fence or the fence never closes", () => {
      expect(withoutFirstMermaid("plain")).toBe("plain");
      expect(withoutFirstMermaid("```mermaid\ngraph LR\nnever closed")).toContain("graph LR");
   });
});

describe("sceneTextDescription", () => {
   it("names lanes in ascending order, nodes in array order, then flows", () => {
      const text = sceneTextDescription(SYNTHETIC_SCENE);
      expect(text.indexOf("Client:")).toBeLessThan(text.indexOf("Serving:"));
      expect(text.indexOf("Beta admission")).toBeLessThan(text.indexOf("Gamma store"));
      expect(text).toContain("Alpha client to Beta admission");
   });
});

describe("SectionSnapshot", () => {
   it("is not in the tab order, names the highlighted components and links to the walkthrough", () => {
      render(<SectionSnapshot scene={SYNTHETIC_SCENE} focus={{ component_ids: ["beta"], caption: "Beta is central." }} walkthroughHref="#architecture-card" />);
      expect(screen.getByText(/Beta is central/)).toBeTruthy();
      expect(screen.getByText(/Highlighted: Beta admission/)).toBeTruthy();
      const link = screen.getByRole("link", { name: "Open the walkthrough" });
      expect(link.getAttribute("href")).toBe("#architecture-card");
      // Nothing inside the snapshot is focusable besides the one link.
      expect(document.querySelectorAll("figure button").length).toBe(0);
   });
});
