import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ComponentInspector } from "./WhatIfExplorer";

/** The concept_flow inspector rendering: scales_with instead of interfaces, never both (contract v0 §6.1). */
describe("ComponentInspector concept_flow shape", () => {
   const row = {
      node_id: "client",
      responsibility: "The asking concept.",
      interfaces: [],
      failure_modes: ["misreading the loop"],
      linked_decision_ids: [],
      scales_with: ["request rate", "payload size"],
   };
   it("renders Scales with and no Interfaces section", () => {
      render(<ComponentInspector row={row} decisions={[]} nodeLabel={(id) => id} onClose={() => {}} />);
      expect(screen.getByText("Scales with")).toBeInTheDocument();
      expect(screen.getByText("request rate")).toBeInTheDocument();
      expect(screen.queryByText("Interfaces")).not.toBeInTheDocument();
      expect(screen.getByText("misreading the loop")).toBeInTheDocument();
   });
   it("the architecture_flow shape keeps Interfaces and never shows Scales with", () => {
      render(<ComponentInspector row={{ ...row, interfaces: ["accepts requests"], scales_with: undefined }} decisions={[]} nodeLabel={(id) => id} onClose={() => {}} />);
      expect(screen.getByText("Interfaces")).toBeInTheDocument();
      expect(screen.queryByText("Scales with")).not.toBeInTheDocument();
   });
});
