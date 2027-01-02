import { fireEvent, render, screen, within } from "@testing-library/react";
import { InteractionContext } from "@/components/learning/interactionContext";
import { beforeEach, describe, expect, it, vi } from "vitest";

// jsdom keeps sessionStorage across tests in one file, and the diagram restores its mode and scenario
// from it — without a reset a later test inherits the view an earlier one chose.
beforeEach(() => {
   window.sessionStorage.clear();
});
import { FlowDiagram } from "./FlowDiagram";
import type { FlowDiagramModel } from "@/lib/flow/model";
import type { BuildupModel } from "@/lib/learning/buildup";

/**
 * The interactive behaviour of the flow island (RD-1 §6b items 4-5), driven by a small synthetic model —
 * geometry itself is pinned in src/lib/flow; here the view switching, the transport invariants and the
 * keyboard operation.
 */

function makeModel(): FlowDiagramModel {
   return {
      width: 800,
      height: 200,
      rows: 1,
      unroutedEdgeIds: [],
   mainPathNodes: [],
   nodeCount: 3,
      stepCount: 2,
      boxes: [
         { nodeId: "a", label: "Client", labelLines: ["Client"], labelLineCaps: [null], kind: "actor", x: 0, y: 60, width: 156, height: 70 },
         { nodeId: "b", label: "Service", labelLines: ["Service"], labelLineCaps: [null], kind: "component", x: 300, y: 60, width: 156, height: 70 },
         { nodeId: "c", label: "Store", labelLines: ["Store"], labelLineCaps: [null], kind: "data_store", x: 600, y: 60, width: 156, height: 70 },
      ],
      edges: [
         {
            edgeId: "e-ab",
            source: "a",
            target: "b",
            label: "sends requests",
            shortLabel: null,
            control: false,
            twoWay: false,
            onMainPath: true,
            points: [
               { x: 156, y: 95 },
               { x: 300, y: 95 },
            ],
            cornerRadius: 0,
         },
      ],
      steps: [
         {
            stepId: "st1",
            title: "Request arrives",
            explanation: "The client asks.",
            litNodes: ["a", "b"],
            activeEdges: ["e-ab"],
            chips: [],
            whatMoves: [{ source: "a", target: "b", label: "sends requests" }],
            stateTags: [],
         },
         {
            stepId: "st2",
            title: "Write",
            explanation: "The service writes.",
            litNodes: ["b", "c"],
            activeEdges: [],
            chips: [],
            whatMoves: [],
            stateTags: [],
         },
      ],
      parts: {
         a: { nodeId: "a", name: "Client", responsibility: "Asks.", neighbours: ["b"], touchingEdges: ["e-ab"], chips: [] },
         b: { nodeId: "b", name: "Service", responsibility: "Serves the API.", neighbours: ["a", "c"], touchingEdges: ["e-ab"], chips: [] },
         c: { nodeId: "c", name: "Store", responsibility: null, neighbours: ["b"], touchingEdges: [], chips: [] },
      },
      decisions: [{ decisionId: "d1", title: "Why queues", summary: "A queue absorbs bursts.", litNodes: ["b"], comparison: null }],
      core: null,
      howItWorks: [],
      breaks: [],
      whatIf: null,
   };
}

describe("FlowDiagram interaction", () => {
   it("opens on step 1 with its kicker, title and explanation", () => {
      render(<FlowDiagram model={makeModel()} />);
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Request arrives" })).toBeInTheDocument();
      expect(within(screen.getByText("Step 1 of 2").parentElement!).getByText("The client asks.")).toBeInTheDocument();
   });

   it("steps forward and back with Previous and Next, aria-disabled at the ends but never disabled", () => {
      render(<FlowDiagram model={makeModel()} />);
      const previous = screen.getByRole("button", { name: "Previous" });
      const next = screen.getByRole("button", { name: "Next" });
      expect(previous).toHaveAttribute("aria-disabled", "true");
      // The product invariant: aria-disabled, never disabled — a control that disables while focused drops focus.
      expect(previous).not.toBeDisabled();
      fireEvent.click(next);
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      expect(next).toHaveAttribute("aria-disabled", "true");
      expect(next).not.toBeDisabled();
      // Clicking an aria-disabled control is inert.
      fireEvent.click(next);
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      fireEvent.click(previous);
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("opens the part view from a box with Enter, lights its connections copy, and reselecting returns to the step", () => {
      render(<FlowDiagram model={makeModel()} />);
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "Enter" });
      expect(service).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("heading", { name: "Service" })).toBeInTheDocument();
      expect(screen.getByText(/Serves the API/)).toBeInTheDocument();
      expect(screen.getByText(/It connects to 2 other parts/)).toBeInTheDocument();
      fireEvent.keyDown(service, { key: "Enter" });
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("shows the decision view from the key decisions list with the chosen summary", () => {
      render(<FlowDiagram model={makeModel()} />);
      fireEvent.click(screen.getByRole("button", { name: "Why queues" }));
      expect(screen.getByText("Key decision")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Why queues" })).toBeInTheDocument();
      expect(screen.getByText("A queue absorbs bursts.")).toBeInTheDocument();
   });

   it("toggles the all view on Show all parts with aria-pressed", () => {
      render(<FlowDiagram model={makeModel()} />);
      const toggle = screen.getByRole("button", { name: "Show all parts" });
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("heading", { name: "All 3 parts" })).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("changes the step on arrow keys inside the diagram block", () => {
      render(<FlowDiagram model={makeModel()} />);
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "ArrowRight" });
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      fireEvent.keyDown(service, { key: "ArrowLeft" });
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("opens the full screen dialog with focus on Close and returns focus on Escape", () => {
      render(<FlowDiagram model={makeModel()} />);
      const fullScreen = screen.getByRole("button", { name: "Full screen" });
      fireEvent.click(fullScreen);
      const dialog = screen.getByRole("dialog");
      expect(dialog).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(fullScreen).toHaveFocus();
   });

   it("opens on the core view for a revision-sheet arrival when the model carries one", () => {
      const model = { ...makeModel(), core: { litNodes: ["a", "b"], activeEdges: ["e-ab"] } };
      render(<FlowDiagram model={model} initialView="core" />);
      expect(screen.getByText("From your revision sheet")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "The 2 core parts" })).toBeInTheDocument();
   });

   it("renders the what-moves row for the current step, closed by default", () => {
      const { container } = render(<FlowDiagram model={makeModel()} />);
      const details = container.querySelector("[data-flow-what-moves]");
      expect(details).not.toBeNull();
      expect(details!.hasAttribute("open")).toBe(false);
      expect(screen.getByText("What moves in this step (1)")).toBeInTheDocument();
      expect(screen.getByText("Client → Service")).toBeInTheDocument();
   });
   it("does not move the reader's focus when the island mounts", () => {
      render(<FlowDiagram model={makeModel()} />);
      expect(document.activeElement).toBe(document.body);
   });

   it("closing a part view returns to the step the learner was on, not step 1", () => {
      render(<FlowDiagram model={makeModel()} />);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "Enter" });
      expect(screen.getByRole("heading", { name: "Service" })).toBeInTheDocument();
      fireEvent.keyDown(service, { key: "Enter" });
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
   });

   it("closing Show all parts returns to the step the learner was on", () => {
      render(<FlowDiagram model={makeModel()} />);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      const toggle = screen.getByRole("button", { name: "Show all parts" });
      fireEvent.click(toggle);
      expect(screen.getByRole("heading", { name: "All 3 parts" })).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
   });

   it("Next starts at step 1 from the all, part, decision and core views — never step 2", () => {
      render(<FlowDiagram model={makeModel()} />);
      // From all parts.
      fireEvent.click(screen.getByRole("button", { name: "Show all parts" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      // From a part.
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "Enter" });
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      // From a decision.
      fireEvent.click(screen.getByRole("button", { name: "Why queues" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("ArrowRight from a part view starts at step 1", () => {
      render(<FlowDiagram model={makeModel()} />);
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "Enter" });
      fireEvent.keyDown(service, { key: "ArrowRight" });
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("Play pressed on the last step starts over from step 1", () => {
      vi.useFakeTimers();
      try {
         render(<FlowDiagram model={makeModel()} />);
         fireEvent.click(screen.getByRole("button", { name: "Next" }));
         expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
         fireEvent.click(screen.getByRole("button", { name: "Play" }));
         // No dead wait: the restart happens on the press, before any timer fires.
         expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      } finally {
         vi.useRealTimers();
      }
   });

   it("the part view reads '1 other part' in the singular", () => {
      render(<FlowDiagram model={makeModel()} />);
      const store = screen.getByRole("button", { name: "Store" });
      fireEvent.keyDown(store, { key: "Enter" });
      expect(screen.getByText(/It connects to 1 other part,/)).toBeInTheDocument();
   });

});

describe("FlowDiagram — the §6c extras", () => {
   function modelWithDecisionCards(count: number): ReturnType<typeof makeModel> {
      const base = makeModel();
      const names = ["Decision one", "Decision two", "Decision three", "Decision four", "Decision five", "Decision six"];
      base.decisions = Array.from({ length: count }, (_, index) => ({
         decisionId: `d-card-${index}`,
         title: names[index] ?? `Decision ${index + 1}`,
         summary: `Chosen ${index}.`,
         litNodes: ["b"],
         comparison: {
            chosen: `Chosen option ${index}.`,
            alternative: `Alternative option ${index}.`,
            serves: `Serves ${index}.`,
            costs: `Costs ${index}.`,
            betterWhen: `Better when ${index}.`,
         },
      }));
      return base;
   }

   function modelWithExtras(): ReturnType<typeof makeModel> {
      const base = makeModel();
      base.howItWorks = [
         {
            scenarioId: "s-normal",
            title: "Normal flow",
            kind: "normal_flow",
            steps: base.steps,
         },
         {
            scenarioId: "s-second",
            title: "A second normal flow",
            kind: "normal_flow",
            steps: base.steps,
         },
      ];
      base.breaks = [
         {
            scenarioId: "s-drill",
            title: "The store is lost",
            kind: "failure_drill",
            steps: [
               {
                  stepId: "d1",
                  title: "The store falls over",
                  explanation: "It is gone.",
                  litNodes: ["b", "c"],
                  activeEdges: [],
                  chips: [],
                  whatMoves: [],
                  stateTags: [
                     { nodeId: "c", state: "unavailable", text: "down" },
                     { nodeId: "b", state: "overloaded", text: "overloaded" },
                  ],
               },
            ],
         },
      ];
      base.whatIf = {
         questions: [
            {
               parameterId: "p1",
               parameterLabel: "Consistency",
               stopId: "stop-strong",
               question: "What if reads were strongly consistent?",
               description: "How strongly the store orders reads.",
               badgeNodeIds: ["b", "c"],
               worse: [{ label: "Write latency", magnitude: "moderate" }],
               better: [{ label: "Stale reads", magnitude: "large" }],
               flatLabels: ["Read throughput"],
               outcome: "Reads never stale.",
            },
         ],
      };
      return base;
   }

   it("renders the switch in the fixed order with How it works selected by default", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      const group = screen.getByRole("group", { name: "Diagram views" });
      const labels = within(group).getAllByRole("button").map((button) => button.textContent);
      expect(labels).toEqual(["How it works", "When something breaks", "What if…"]);
      expect(within(group).getByRole("button", { name: "How it works" })).toHaveAttribute("aria-pressed", "true");
   });

   it("renders no switch when only How it works has content", () => {
      const model = makeModel();
      model.howItWorks = [{ scenarioId: "s", title: "Normal", kind: "normal_flow", steps: model.steps }];
      render(<FlowDiagram model={model} />);
      expect(screen.queryByRole("group", { name: "Diagram views" })).not.toBeInTheDocument();
   });

   it("the drill walkthrough rides the same steps and shows the state tags on its boxes", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      fireEvent.click(screen.getByRole("button", { name: "When something breaks" }));
      expect(screen.getByText("The store falls over")).toBeInTheDocument();
      expect(screen.getByText("down")).toBeInTheDocument();
      expect(screen.getByText("overloaded")).toBeInTheDocument();
      // The drill steps drive the transport: one step, so both walk buttons sit at their ends.
      expect(screen.getByRole("button", { name: "Next" })).toHaveAttribute("aria-disabled", "true");
   });

   it("What if hides the step controls, keeps Show all parts, and shows the authored single-stop answer", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Play" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Show all parts" })).toBeInTheDocument();
      expect(screen.getByText("Consistency")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "What if reads were strongly consistent?" })).toBeInTheDocument();
      expect(screen.getByText(/Write latency \(moderate\)/)).toBeInTheDocument();
      expect(screen.getByText(/Stale reads \(large\)/)).toBeInTheDocument();
      expect(screen.getByText("No change for the other 1")).toBeInTheDocument();
      expect(screen.getByText("The parts it touches are lit in the diagram.")).toBeInTheDocument();
      // The parameter's description sits plainly under the question (8079472619); absent when the
      // parameter carries none.
      expect(screen.getByText("How strongly the store orders reads.")).toBeInTheDocument();
   });

   it("renders no description line when the parameter carries none", () => {
      const model = modelWithExtras();
      model.whatIf!.questions[0]!.description = null;
      render(<FlowDiagram model={model} />);
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      expect(screen.getByRole("heading", { name: "What if reads were strongly consistent?" })).toBeInTheDocument();
      expect(screen.queryByText("How strongly the store orders reads.")).not.toBeInTheDocument();
   });

   it("hides What moves in the What if view", () => {
      const model = modelWithExtras();
      model.steps[0]!.whatMoves = [{ source: "a", target: "b", label: "sends requests" }];
      render(<FlowDiagram model={model} />);
      expect(screen.getByText(/What moves in this step/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      expect(screen.queryByText(/What moves in this step/)).not.toBeInTheDocument();
   });

   it("Show all parts then What if lights the question's parts again", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      fireEvent.click(screen.getByRole("button", { name: "Show all parts" }));
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      // Back in the question's own view: its title and lit-line are here, not the all view's.
      expect(screen.getByRole("heading", { name: "What if reads were strongly consistent?" })).toBeInTheDocument();
      expect(screen.getByText("The parts it touches are lit in the diagram.")).toBeInTheDocument();
   });

   it("a part view inside What if shows the part as in the other views, and closing returns to the question", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      const partButton = screen.getAllByRole("button", { name: "Service" })[0]!;
      fireEvent.click(partButton);
      // The part view takes over the header — the question no longer does.
      expect(screen.queryByRole("heading", { name: "What if reads were strongly consistent?" })).not.toBeInTheDocument();
      // Closing it returns to the question.
      fireEvent.click(screen.getAllByRole("button", { name: "Service" })[0]!);
      expect(screen.getByRole("heading", { name: "What if reads were strongly consistent?" })).toBeInTheDocument();
   });

   it("a decision view inside What if shows the decision as in the other views", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      const decisionButton = screen.getByRole("button", { name: "Why queues" });
      fireEvent.click(decisionButton);
      expect(screen.queryByRole("heading", { name: "What if reads were strongly consistent?" })).not.toBeInTheDocument();
      expect(screen.getByText("Key decision")).toBeInTheDocument();
   });

   it("an opened full answer closes again for the next question", () => {
      const model = modelWithExtras();
      model.whatIf!.questions.push({ ...model.whatIf!.questions[0]!, stopId: "stop-eventual", question: "What if reads were eventually consistent?" });
      render(<FlowDiagram model={model} />);
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      const summary = screen.getByText("Read the full answer");
      fireEvent.click(summary);
      expect(summary.closest("details")).toHaveAttribute("open");
      fireEvent.click(screen.getByRole("button", { name: "What if reads were eventually consistent?" }));
      expect(screen.getByText("Read the full answer").closest("details")).not.toHaveAttribute("open");
   });

   it("the box's accessible name carries its state tag", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      fireEvent.click(screen.getByRole("button", { name: "When something breaks" }));
      expect(screen.getAllByRole("button", { name: "Store, down" }).length).toBeGreaterThan(0);
   });

   it("a single drill still shows its button so its name is somewhere", () => {
      const model = modelWithExtras();
      model.breaks = model.breaks.slice(0, 1);
      render(<FlowDiagram model={model} />);
      fireEvent.click(screen.getByRole("button", { name: "When something breaks" }));
      expect(screen.getByRole("button", { name: "The store is lost" })).toBeInTheDocument();
   });

   it("the description and the answer show only while the question itself is shown — part, decision and all cases", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      expect(screen.getByText(/Write latency \(moderate\)/)).toBeInTheDocument();
      // Part case.
      fireEvent.click(screen.getAllByRole("button", { name: "Service" })[0]!);
      expect(screen.queryByText(/Write latency \(moderate\)/)).not.toBeInTheDocument();
      expect(screen.queryByText("How strongly the store orders reads.")).not.toBeInTheDocument();
      fireEvent.click(screen.getAllByRole("button", { name: "Service" })[0]!);
      expect(screen.getByText(/Write latency \(moderate\)/)).toBeInTheDocument();
      // Decision case.
      fireEvent.click(screen.getByRole("button", { name: "Why queues" }));
      expect(screen.queryByText(/Write latency \(moderate\)/)).not.toBeInTheDocument();
      expect(screen.queryByText("How strongly the store orders reads.")).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Why queues" }));
      expect(screen.getByText(/Write latency \(moderate\)/)).toBeInTheDocument();
      // All case.
      fireEvent.click(screen.getByRole("button", { name: "Show all parts" }));
      expect(screen.queryByText(/Write latency \(moderate\)/)).not.toBeInTheDocument();
      expect(screen.queryByText("How strongly the store orders reads.")).not.toBeInTheDocument();
   });

   it("a requirement the reader selects in the prose wins in What if too", () => {
      const model = modelWithExtras();
      const interaction = {
         view: {
            requirement_map: [{ requirement_id: "r1", component_ids: ["a"] }],
         } as never,
         activeRequirement: "r1",
         toggleRequirement: () => {},
         lastPointed: null,
         pointAt: () => {},
         keepInView: false,
         setKeepInView: () => {},
      };
      render(
         <InteractionContext.Provider value={interaction}>
            <FlowDiagram model={model} />
         </InteractionContext.Provider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      // The question's badges are b and c; the requirement's a wins instead.
      const boxA = document.querySelector('[data-flow-box][aria-label="Client"]')!;
      const boxB = document.querySelector('[data-flow-box][aria-label="Service"]')!;
      expect(boxA.hasAttribute("data-lit")).toBe(true);
      expect(boxB.hasAttribute("data-lit")).toBe(false);
      // ...but no line of the hidden walkthrough step is drawn active while the question is shown (integrator, 8085333603):
      // step 1 activates e-ab, which the learner cannot see behind the question, so the pulse never renders.
      expect(document.querySelector("[data-flow-pulse]")).toBeNull();
   });

   it("a requirement in the visible walkthrough keeps the step's active lines", () => {
      const model = modelWithExtras();
      const interaction = {
         view: {
            requirement_map: [{ requirement_id: "r1", component_ids: ["a"] }],
         } as never,
         activeRequirement: "r1",
         toggleRequirement: () => {},
         lastPointed: null,
         pointAt: () => {},
         keepInView: false,
         setKeepInView: () => {},
      };
      render(
         <InteractionContext.Provider value={interaction}>
            <FlowDiagram model={model} />
         </InteractionContext.Provider>,
      );
      // In the walkthrough the step is what the learner sees: its active line stays drawn for the requirement too.
      expect(document.querySelector("[data-flow-pulse]")).not.toBeNull();
   });

   it("a kept question index that is too high is clamped, so the pressed button matches the question", () => {
      const model = modelWithExtras();
      window.sessionStorage.setItem("flow-extras:figure", JSON.stringify({ mode: "whatif", questionIndex: 99 }));
      render(<FlowDiagram model={model} storageId="figure" />);
      // One question only in the fixture: the clamp lands on index 0, its button pressed, its title shown.
      expect(screen.getByRole("heading", { name: "What if reads were strongly consistent?" })).toBeInTheDocument();
      const buttons = screen.getAllByRole("button", { name: "What if reads were strongly consistent?" });
      expect(buttons.some((button) => button.getAttribute("aria-pressed") === "true")).toBe(true);
   });

   it("How it works restores step 1 after What if", () => {
      render(<FlowDiagram model={modelWithExtras()} />);
      fireEvent.click(screen.getByRole("button", { name: "What if…" }));
      fireEvent.click(screen.getByRole("button", { name: "How it works" }));
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Next" })).toBeInTheDocument();
   });

   it("a decision with a comparison renders as a card: Used here with Serves and Costs beside the alternative with Pick it when", () => {
      const model = modelWithExtras();
      model.decisions[0].comparison = {
         chosen: "A queue absorbs bursts.",
         alternative: "Direct calls.",
         serves: "Spikes.",
         costs: "A moving part.",
         betterWhen: "Even load.",
      };
      render(<FlowDiagram model={model} />);
      expect(screen.getByRole("button", { name: "Why queues" })).toBeInTheDocument();
      expect(screen.getByText("Used here")).toBeInTheDocument();
      expect(screen.getByText("A queue absorbs bursts.")).toBeInTheDocument();
      expect(screen.getByText("Serves")).toBeInTheDocument();
      expect(screen.getByText("Spikes.")).toBeInTheDocument();
      expect(screen.getByText("Costs")).toBeInTheDocument();
      expect(screen.getByText("A moving part.")).toBeInTheDocument();
      expect(screen.getByText("The other option")).toBeInTheDocument();
      expect(screen.getByText("Direct calls.")).toBeInTheDocument();
      expect(screen.getByText("Pick it when")).toBeInTheDocument();
      expect(screen.getByText("Even load.")).toBeInTheDocument();
      // The disclosure presentation is gone: the comparison is the card's own content, shown once.
      expect(screen.queryByText("Compare with the other option")).not.toBeInTheDocument();
   });

   it("the depth switch is absent when a single card would leave it changing nothing", () => {
      const model = modelWithExtras();
      model.decisions[0].comparison = {
         chosen: "A queue absorbs bursts.",
         alternative: "Direct calls.",
         serves: "Spikes.",
         costs: "A moving part.",
         betterWhen: "Even load.",
      };
      render(<FlowDiagram model={model} />);
      expect(screen.getByText("Decisions in this design")).toBeInTheDocument();
      expect(screen.queryByRole("group", { name: "How many decisions" })).not.toBeInTheDocument();
   });

   it("the depth switch defaults to Essentials — the first card only, the hidden count named — and both switches stay in step", () => {
      render(<FlowDiagram model={modelWithDecisionCards(5)} />);
      // Two switches, both reading Essentials.
      const switches = screen.getAllByRole("group", { name: "How many decisions" });
      expect(switches).toHaveLength(2);
      for (const group of switches) {
         expect(within(group).getByRole("button", { name: "Essentials" })).toHaveAttribute("aria-pressed", "true");
         expect(within(group).getByRole("button", { name: "Standard" })).toHaveAttribute("aria-pressed", "false");
      }
      // One card visible, four hidden, the count copy exact.
      expect(document.querySelectorAll("[data-decision-card]")).toHaveLength(1);
      expect(screen.getByText("4 more decisions. Choose Standard or All, here or at the top.")).toBeInTheDocument();
      // Standard from the bottom switch: three cards, both switches in step — and the count line names
      // only the choice that shows more, never the one already chosen.
      fireEvent.click(within(switches[1]).getByRole("button", { name: "Standard" }));
      expect(document.querySelectorAll("[data-decision-card]")).toHaveLength(3);
      expect(screen.getByText("2 more decisions. Choose All, here or at the top.")).toBeInTheDocument();
      expect(screen.queryByText(/Choose Standard or All/)).not.toBeInTheDocument();
      for (const group of screen.getAllByRole("group", { name: "How many decisions" })) {
         expect(within(group).getByRole("button", { name: "Standard" })).toHaveAttribute("aria-pressed", "true");
      }
      // All from the top switch: every card, no hidden count.
      fireEvent.click(within(screen.getAllByRole("group", { name: "How many decisions" })[0]).getByRole("button", { name: "All" }));
      expect(document.querySelectorAll("[data-decision-card]")).toHaveLength(5);
      expect(screen.queryByText(/more decision/)).not.toBeInTheDocument();
      // Fewer again: the authored order holds — the first card is the same decision throughout.
      fireEvent.click(within(screen.getAllByRole("group", { name: "How many decisions" })[1]).getByRole("button", { name: "Essentials" }));
      expect(document.querySelectorAll("[data-decision-card]")).toHaveLength(1);
      expect(screen.getByRole("button", { name: "Decision one" })).toBeInTheDocument();
   });

   it("hiding the selected decision's card closes its view exactly as a toggle-off would", () => {
      render(<FlowDiagram model={modelWithDecisionCards(5)} />);
      const bottomSwitch = screen.getAllByRole("group", { name: "How many decisions" })[1];
      fireEvent.click(within(bottomSwitch).getByRole("button", { name: "All" }));
      expect(document.querySelectorAll("[data-decision-card]")).toHaveLength(5);
      // Select the fourth decision: its view opens.
      fireEvent.click(screen.getByRole("button", { name: "Decision four" }));
      expect(screen.getByText("Key decision")).toBeInTheDocument();
      // Reduce to Essentials: the card disappears, and the view closes with it — no lit selection
      // is left open without its toggle control.
      fireEvent.click(within(bottomSwitch).getByRole("button", { name: "Essentials" }));
      expect(document.querySelectorAll("[data-decision-card]")).toHaveLength(1);
      expect(screen.queryByText("Key decision")).not.toBeInTheDocument();
   });

   it("a visible selected decision survives a reduction that does not hide it", () => {
      render(<FlowDiagram model={modelWithDecisionCards(5)} />);
      const bottomSwitch = screen.getAllByRole("group", { name: "How many decisions" })[1];
      fireEvent.click(within(bottomSwitch).getByRole("button", { name: "All" }));
      fireEvent.click(screen.getByRole("button", { name: "Decision one" }));
      expect(screen.getByText("Key decision")).toBeInTheDocument();
      fireEvent.click(within(bottomSwitch).getByRole("button", { name: "Essentials" }));
      expect(screen.getByText("Key decision")).toBeInTheDocument();
   });

   it("keyboard expansion from the bottom switch moves focus to the first newly revealed card; mouse expansion does not", () => {
      render(<FlowDiagram model={modelWithDecisionCards(5)} />);
      const bottomSwitch = screen.getAllByRole("group", { name: "How many decisions" })[1];
      const allButton = within(bottomSwitch).getByRole("button", { name: "All" });
      // Keyboard: Enter on All, then the click the key causes — focus lands in the second card
      // (the first newly revealed one), never skipping the inserted cards.
      fireEvent.keyDown(allButton, { key: "Enter" });
      fireEvent.click(allButton);
      expect(document.querySelectorAll("[data-decision-card]")).toHaveLength(5);
      const focused = document.activeElement;
      expect(focused).not.toBeNull();
      const secondCard = document.querySelectorAll("[data-decision-card]")[1];
      expect(secondCard.contains(focused)).toBe(true);
      // Mouse: collapse and expand again without a keypress — focus is not moved.
      fireEvent.click(within(bottomSwitch).getByRole("button", { name: "Essentials" }));
      (document.activeElement as HTMLElement | null)?.blur?.();
      fireEvent.click(within(bottomSwitch).getByRole("button", { name: "All" }));
      const afterMouse = document.activeElement;
      const cards = document.querySelectorAll("[data-decision-card]");
      expect([...cards].some((card) => card.contains(afterMouse))).toBe(false);
   });

   it("a decision without a comparison keeps its plain pin button, earning no card", () => {
      render(<FlowDiagram model={makeModel()} />);
      expect(screen.getByText("Decisions in this design")).toBeInTheDocument();
      expect(document.querySelectorAll("[data-decision-card]")).toHaveLength(0);
      const pin = screen.getByRole("button", { name: "Why queues" });
      fireEvent.click(pin);
      expect(pin).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText("Key decision")).toBeInTheDocument();
   });
   it("a withheld capability hides the choice completely — nothing of it enters the rendered page data", () => {
      // The Free-reader shape (integrator 8078435537): the server computed no what-if model at all, so the
      // island — server-rendered into the first paint — carries no trace of the choice in the document.
      const model = modelWithExtras();
      model.whatIf = null;
      const { container } = render(<FlowDiagram model={model} />);
      expect(screen.queryByRole("button", { name: "What if…" })).not.toBeInTheDocument();
      expect(container.textContent).not.toContain("What if");
      expect(container.querySelector("[data-flow-whatif-answer]")).toBeNull();
   });

});

describe("FlowDiagram narrow and empty-lane corrections", () => {
   function buildupFixture(): BuildupModel {
      return {
         nodeCount: 3,
         coveredElsewhere: 0,
         steps: [
            {
               index: 0,
               requirementId: "r1",
               title: "Read your own writes",
               sentence: "A reader sees their own write.",
               traceNote: "Synthetic trace.",
               newNodeIds: ["a", "b"],
               visibleNodeIds: ["a", "b"],
               alsoCovers: [],
               connections: [],
            },
         ],
      };
   }

   it("Follow a request never opens an empty Step 1 of 0 lane when no walkthrough is served", () => {
      const model = { ...makeModel(), steps: [], howItWorks: [], breaks: [], stepCount: 0 };
      const { container } = render(<FlowDiagram model={model} buildup={buildupFixture()} />);
      fireEvent.click(screen.getByRole("button", { name: "Follow a request" }));
      expect(screen.getByRole("heading", { name: "All 3 parts" })).toBeInTheDocument();
      expect(container.textContent).not.toContain("Step 1 of 0");
      expect(container.querySelector("[data-flow-root]")).toHaveAttribute("data-flow-lane", "request");
      fireEvent.keyDown(container.querySelector("[data-flow-root]")!, { key: "Home" });
      expect(container.textContent).not.toContain("Step 1 of 0");
      fireEvent.click(screen.getByRole("button", { name: "Show all parts" }));
      expect(container.textContent).not.toContain("Step 1 of 0");
      expect(screen.getByRole("heading", { name: "All 3 parts" })).toBeInTheDocument();
   });

   it("marks the build-up lane for its lane-specific text alternative", () => {
      const { container } = render(<FlowDiagram model={makeModel()} buildup={buildupFixture()} />);
      expect(container.querySelector("[data-flow-root]")).toHaveAttribute("data-flow-lane", "buildup");
   });

   it("steps as text uses the complete authored row, not the shorter step explanation", () => {
      const model = makeModel();
      model.howItWorks = [{ scenarioId: "s", title: "Normal", kind: "normal_flow", steps: model.steps, textByStepId: { st1: "The complete authored request row." } }];
      render(<FlowDiagram model={model} />);
      fireEvent.click(screen.getByRole("button", { name: "Steps as text" }));
      expect(screen.getByText("The complete authored request row.")).toBeInTheDocument();
      const body = document.querySelector("[data-flow-root] [data-buildup-text-body]")!;
      expect(body.querySelector("ol")).toHaveAttribute("role", "list");
      expect(body.querySelector("ol li")).toHaveAttribute("role", "listitem");
   });

   it("leaves room for two-digit ordered-list markers in the narrow parts list", () => {
      const { container } = render(<FlowDiagram model={makeModel()} />);
      expect(container.querySelector("[data-flow-narrow] ol")).toHaveClass("pl-7");
   });
});
