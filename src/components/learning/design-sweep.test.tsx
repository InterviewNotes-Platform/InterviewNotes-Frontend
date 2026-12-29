import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { ComponentInspector } from "./WhatIfExplorer";
import type { Scene } from "./sceneTypes";

/** A small synthetic scene, deliberately not any real design. */
const scene: Scene = {
   lanes: [
      { lane_id: "client", label: "Client", order: 1 },
      { lane_id: "serving", label: "Serving", order: 2 },
   ],
   nodes: [
      { node_id: "alpha", label: "Alpha client", lane_id: "client", kind: "actor", initial_state: "normal" },
      { node_id: "beta", label: "Beta admission", lane_id: "serving", kind: "component", initial_state: "normal" },
   ],
   edges: [{ edge_id: "alpha-beta", source: "alpha", target: "beta", direction: "forward", semantics: "data", label: "synthetic request" }],
};

/** Design acceptance sweep corrections: canvas role semantics and inspector Escape. */
describe("canvas role semantics", () => {
   it("a selectable canvas is a group, never an image flattening its buttons", () => {
      render(<ArchitectureCanvas scene={scene} onSelectNode={() => {}} ariaLabel="scene" />);
      expect(screen.getByRole("group", { name: "scene" })).toBeInTheDocument();
      expect(screen.queryByRole("img")).toBeNull();
      // The component buttons remain reachable inside the group.
      expect(screen.getByRole("button", { name: /Alpha client/ })).toBeInTheDocument();
   });
   it("a read-only canvas keeps role img", () => {
      render(<ArchitectureCanvas scene={scene} ariaLabel="scene" />);
      expect(screen.getByRole("img", { name: "scene" })).toBeInTheDocument();
   });
});

describe("inspector Escape", () => {
   const row = { node_id: "client", responsibility: "x", interfaces: [], failure_modes: [], linked_decision_ids: [] };
   it("Escape closes the inspector through the same path as Close", () => {
      const onClose = vi.fn();
      render(<ComponentInspector row={row} decisions={[]} nodeLabel={(id) => id} onClose={onClose} />);
      fireEvent.keyDown(document, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(1);
   });
   it("other keys do not close it", () => {
      const onClose = vi.fn();
      render(<ComponentInspector row={row} decisions={[]} nodeLabel={(id) => id} onClose={onClose} />);
      fireEvent.keyDown(document, { key: "Enter" });
      expect(onClose).not.toHaveBeenCalled();
   });
});
