import type { ComponentProps, ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPracticeClient } from "@/lib/practice-workspace/client";
import { createFakePracticeApi } from "@/lib/practice-workspace/fakeApi";
import { installFakeAttempts } from "@/lib/practice-workspace/fakeAttempts";
import { installFakeDiagram } from "@/lib/practice-graph/fakeDiagram";
import { addNode } from "@/lib/practice-graph/model";
import type { GraphEditor } from "@/components/practice-graph/useGraphEditor";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// The canvas view (React Flow) is stubbed, but the toolbar extras and the zoom bridge are rendered and captured
// exactly as the production editor hands them over — the full-screen bar's half of the wiring is the real one.
const editors: GraphEditor[] = [];
// The canvas's captured props: the naming signal is the toolbar/keyboard add's channel, driven straight from the tests.
const canvasProps: Record<string, unknown>[] = [];
const zoomCalls: string[] = [];
vi.mock("@/components/practice-graph/DiagramEditor", async () => {
   const { createElement, useEffect } = await import("react");
   return {
      DiagramEditorView: (props: { editor: GraphEditor; canvasOverlay?: ReactNode; toolbarEnd?: ReactNode; zoomRef?: { current: { smaller: () => void; fit: () => void; bigger: () => void } | null } }) => {
         editors.push(props.editor);
         canvasProps.push(props);
         const zoomRef = props.zoomRef;
         // The bridge is a captured mock: the bar's presses and the phone's fit-on-entry are testable without React Flow.
            useEffect(() => {
            if (zoomRef) zoomRef.current = { smaller: () => zoomCalls.push("smaller"), fit: () => zoomCalls.push("fit"), bigger: () => zoomCalls.push("bigger") };
            return () => {
               if (zoomRef) zoomRef.current = null;
            };
         });
         return createElement("div", null, props.canvasOverlay, props.toolbarEnd, createElement("div", { "data-diagram-stub": "design" }));
      },
      default: () => null,
   };
});
vi.mock("@/components/practice-workspace/MarginBoardLoader", async () => {
   const { MarginBoard } = await import("@/components/practice-workspace/MarginBoard");
   return { MarginBoardLoader: MarginBoard };
});

import { AttemptRoute } from "./AttemptRoute";
import { PracticeGate } from "./PracticeGate";

const API = "https://api.example.test";
const SD = "problem.llm-attribute-extraction-pipeline";

const PHONE_QUERY = "(max-width: 767px), (orientation: landscape) and (max-height: 500px) and (pointer: coarse)";
const stubMatchMedia = (phone: boolean) => {
   vi.stubGlobal("matchMedia", (query: string) => ({
      matches: phone && query === PHONE_QUERY,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
   }));
};

// A matchMedia the test can turn mid-session: the query object live-reads the variable and the change listeners
// actually fire, so a rotation's effect on an open full screen is testable.
let mediaPhone = false;
const mediaListeners = new Set<() => void>();
const stubLiveMedia = () => {
   vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
         return mediaPhone && query === PHONE_QUERY;
      },
      media: query,
      addEventListener: (_: string, listener: () => void) => mediaListeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => mediaListeners.delete(listener),
   }));
};
const turnPhone = (landscape: boolean) => {
   mediaPhone = !landscape;
   mediaListeners.forEach((listener) => listener());
};

async function open() {
   const api = createFakePracticeApi();
   const store = installFakeAttempts(api, { consent: { requiredVersion: "v1", accepted: true } });
   installFakeDiagram(api, store);
   const token = api.signIn("ada");
   const client = createPracticeClient({ baseUrl: API, getAccessToken: async () => token, fetch: api.fetch });
   const created = await client.createAttempt({ content_id: SD, mode: "self", target_seniority: "senior" }, "seed-key-aaaaaaaaaaaa");
   if (created.status !== "ok") throw new Error("seed failed");
   render(
      <PracticeGate apiUrl={API} owner="ada" getAccessToken={async () => token} fetch={api.fetch}>
         <AttemptRoute attemptId={created.data.id} />
      </PracticeGate>,
   );
   await screen.findByRole("heading", { level: 1 });
   await screen.findByText("", { selector: "[data-diagram-stub=design]" });
   const editor = editors.at(-1)!;
   act(() => editor.apply((draft) => addNode(draft, "service", { label: "Loans service", at: { x: 100, y: 100 } })));
   return { api, store, id: created.data.id, editor: () => editors.at(-1)! };
}

// Captured before any test narrows it: the harness default starts the margin open.
const ORIGINAL_INNER_WIDTH = window.innerWidth;

const fullScreenButton = () => screen.getByRole("button", { name: "Full screen" });
const dialog = () => screen.getByRole("dialog", { name: "Your drawing, full screen" });

beforeEach(() => {
   window.sessionStorage.clear();
   zoomCalls.length = 0;
   canvasProps.length = 0;
   // A wide-screen test's innerWidth must never leak into the next mount.
   Object.defineProperty(window, "innerWidth", { value: ORIGINAL_INNER_WIDTH, configurable: true, writable: true });
   stubMatchMedia(false);
   mediaPhone = false;
   mediaListeners.clear();
});
afterEach(() => {
   vi.restoreAllMocks();
});

describe("the drawing's full screen", () => {
   it("opens from the toolbar button as a labelled modal dialog with focus on Close", async () => {
      await open();
      fireEvent.click(fullScreenButton());
      const fs = dialog();
      expect(fs).toHaveAttribute("aria-modal", "true");
      expect(within(fs).getByRole("button", { name: "Close" })).toHaveFocus();
      // The bar carries the size group of the approved design.
      expect(within(fs).getByRole("group", { name: "Size" })).toBeInTheDocument();
      expect(within(fs).getByRole("button", { name: "Smaller" })).toBeInTheDocument();
      expect(within(fs).getByRole("button", { name: "Fit to the screen" })).toBeInTheDocument();
      expect(within(fs).getByRole("button", { name: "Bigger" })).toBeInTheDocument();
   });

   it("Close leaves it and focus returns to the button", async () => {
      await open();
      fireEvent.click(fullScreenButton());
      fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
      expect(fullScreenButton()).toHaveFocus();
   });

   it("Escape leaves it, and Alt+F opens and leaves", async () => {
      await open();
      fireEvent.keyDown(document, { key: "f", code: "KeyF", altKey: true });
      expect(dialog()).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
      fireEvent.keyDown(document, { key: "f", code: "KeyF", altKey: true });
      expect(dialog()).toBeInTheDocument();
      fireEvent.keyDown(document, { key: "f", code: "KeyF", altKey: true });
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
   });

   it("never opens from inside a text control", async () => {
      await open();
      const field = screen.getByRole("textbox", { name: "Restate the task" });
      field.focus();
      fireEvent.keyDown(field, { key: "f", code: "KeyF", altKey: true });
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
   });

   it("inerts the page outside the dialog and restores it on close", async () => {
      await open();
      const outside = screen.getByRole("heading", { level: 1 });
      const inertAncestor = () => {
         let node: HTMLElement | null = outside;
         while (node) {
            if (node.inert) return true;
            node = node.parentElement;
         }
         return false;
      };
      expect(inertAncestor()).toBe(false);
      fireEvent.click(fullScreenButton());
      expect(inertAncestor()).toBe(true);
      expect(dialog().inert).toBeFalsy();
      fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      expect(inertAncestor()).toBe(false);
   });

   it("folds the margin to the strip even when it started open, and a strip icon opens the slip rather than the margin", async () => {
      await open();
      // Wide enough that the margin started open: the fold button is in it.
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
      fireEvent.click(fullScreenButton());
      const fs = dialog();
      // In full screen the margin is the strip: the open panel is gone, the part icons stay one press away.
      expect(screen.queryByRole("button", { name: "Fold the margin" })).not.toBeInTheDocument();
      fireEvent.click(within(fs).getByRole("button", { name: /Loans service: open its note/ }));
      // The slip opens with the part's note; the margin itself stays folded.
      expect(within(fs).getByRole("region", { name: "Note: Loans service" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Fold the margin" })).not.toBeInTheDocument();
   });

   it("the slip edits the same shared draft as the margin and the canvas", async () => {
      await open();
      fireEvent.click(fullScreenButton());
      const fs = dialog();
      fireEvent.click(within(fs).getByRole("button", { name: /Loans service: open its note/ }));
      const slip = within(fs).getByRole("region", { name: "Note: Loans service" });
      fireEvent.change(within(slip).getByRole("textbox", { name: /what it does|explanation/i }), { target: { value: "Keeps the loans." } });
      expect(editors.at(-1)!.draft.graph.nodes.find((node) => node.label === "Loans service")!.explanation).toBe("Keeps the loans.");
   });

   it("closing the slip clears the pick", async () => {
      await open();
      fireEvent.click(fullScreenButton());
      const fs = dialog();
      fireEvent.click(within(fs).getByRole("button", { name: /Loans service: open its note/ }));
      expect(editors.at(-1)!.selection?.kind).toBe("node");
      fireEvent.click(within(fs).getByRole("button", { name: "Close this note" }));
      expect(screen.queryByRole("region", { name: "Note: Loans service" })).not.toBeInTheDocument();
      expect(editors.at(-1)!.selection).toBeNull();
   });

   it("picking a part on the canvas in full screen opens its slip", async () => {
      await open();
      const nodeId = editors.at(-1)!.draft.graph.nodes.find((node) => node.label === "Loans service")!.id;
      fireEvent.click(fullScreenButton());
      act(() => editors.at(-1)!.select({ kind: "node", id: nodeId }));
      expect(within(dialog()).getByRole("region", { name: "Note: Loans service" })).toBeInTheDocument();
   });
});

describe("full screen on a phone", () => {
   it("fits the drawing when the looking glass opens: the narrow canvas's zoom would leave it tiny", async () => {
      stubMatchMedia(true);
      await open();
      expect(zoomCalls).toEqual([]);
      fireEvent.click(fullScreenButton());
      expect(zoomCalls).toContain("fit");
   });

   it("fits on a computer too: the initial fit races the layout often enough to open tiny", async () => {
      await open();
      fireEvent.click(fullScreenButton());
      expect(zoomCalls).toContain("fit");
   });

   it("is for looking and reading: the note reads, and choosing to write returns the page upright", async () => {
      stubMatchMedia(true);
      await open();
      fireEvent.click(fullScreenButton());
      const fs = dialog();
      fireEvent.click(within(fs).getByRole("button", { name: /Loans service: open its note/ }));
      const slip = within(fs).getByRole("region", { name: "Note: Loans service" });
      // Reading, not editing: no written field in the slip, and the Write way back.
      expect(within(slip).queryByRole("textbox")).not.toBeInTheDocument();
      expect(within(slip).getByText("No note yet.")).toBeInTheDocument();
      fireEvent.click(within(slip).getByRole("button", { name: "Write" }));
      // Upright again: full screen is gone, the margin is open with the same part's note ready for writing.
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
      expect(await screen.findByRole("textbox", { name: /what it does|explanation/i })).toBeInTheDocument();
   });

   it("writing returns to the part's note even when the margin was on the Outline", async () => {
      stubMatchMedia(true);
      await open();
      // The margin on its Outline view: the writing surfaces are hidden behind the switch.
      fireEvent.click(screen.getByRole("button", { name: "Outline" }));
      fireEvent.click(fullScreenButton());
      const fs = dialog();
      fireEvent.click(within(fs).getByRole("button", { name: /Loans service: open its note/ }));
      fireEvent.click(within(fs).getByRole("button", { name: "Write" }));
      // Upright, the learner asked to write the note — landing on the Outline would leave it nowhere.
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
      expect(await screen.findByRole("textbox", { name: /what it does|explanation/i })).toBeInTheDocument();
   });

   it("the strip scrolls its icons when the parts outgrow it", async () => {
      await open();
      fireEvent.click(fullScreenButton());
      const strip = dialog().querySelector("[aria-label='Notes in the margin']");
      expect(strip?.className).toContain("overflow-y-auto");
   });

   it("unfolding into writing inside the looking glass first returns the page upright", async () => {
      stubMatchMedia(true);
      await open();
      fireEvent.click(fullScreenButton());
      // The same path the save-problem button travels: a press that would unfold the margin. Inside the rotated sheet
      // writing is never offered — the page returns upright and the margin opens there (contract 5.1).
      fireEvent.click(within(dialog()).getByRole("button", { name: "Open the margin" }));
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
   });

   it("the canvas itself only looks inside the looking glass", async () => {
      stubMatchMedia(true);
      await open();
      fireEvent.click(fullScreenButton());
      // Dragging parts and connecting are editing too: the view-only flag reaches the canvas, whatever the width.
      expect(canvasProps.at(-1)!.canvasViewOnly).toBe(true);
      fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      expect(canvasProps.at(-1)!.canvasViewOnly).toBe(false);
   });

   it("adding a part inside the looking glass returns upright before the naming lands in the margin", async () => {
      stubMatchMedia(true);
      await open();
      fireEvent.click(fullScreenButton());
      act(() => editors.at(-1)!.apply((draft) => addNode(draft, "service", { label: "Billing service", at: { x: 200, y: 200 } })));
      const added = editors.at(-1)!.draft.graph.nodes.find((node) => node.label === "Billing service")!;
      act(() => (canvasProps.at(-1)!.onNamingAdd as (id: string) => void)(added.id));
      expect(screen.queryByRole("dialog", { name: "Your drawing, full screen" })).not.toBeInTheDocument();
      // Upright, the margin is open with the new part's note ready for its name.
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
   });
});

describe("one note editor at a time in full screen", () => {
   it("unfolding the margin inside full screen retires the slip — the margin is the note editor", async () => {
      await open();
      const nodeId = editors.at(-1)!.draft.graph.nodes.find((node) => node.label === "Loans service")!.id;
      fireEvent.click(fullScreenButton());
      act(() => editors.at(-1)!.select({ kind: "node", id: nodeId }));
      expect(within(dialog()).getByRole("region", { name: "Note: Loans service" })).toBeInTheDocument();
      fireEvent.click(within(dialog()).getByRole("button", { name: "Open the margin" }));
      // The margin unfolds as the note surface: no second editor of the same note survives beside it.
      expect(within(dialog()).queryByRole("region", { name: "Note: Loans service" })).not.toBeInTheDocument();
      expect(await within(dialog()).findByRole("textbox", { name: /what it does|explanation/i })).toBeInTheDocument();
   });

   it("no slip while the unfolded margin is on the Outline — the pick's own row carries the fields", async () => {
      await open();
      const nodeId = editors.at(-1)!.draft.graph.nodes.find((node) => node.label === "Loans service")!.id;
      fireEvent.click(fullScreenButton());
      fireEvent.click(within(dialog()).getByRole("button", { name: "Open the margin" }));
      fireEvent.click(within(dialog()).getByRole("button", { name: "Outline" }));
      act(() => editors.at(-1)!.select({ kind: "node", id: nodeId }));
      // The Outline expands the picked component's row with the same fields — a slip beside them would be a second
      // editor of one note, and keyboard users would tab through both copies.
      expect(within(dialog()).queryByRole("region", { name: "Note: Loans service" })).not.toBeInTheDocument();
      expect(await within(dialog()).findByRole("textbox", { name: /what it does|explanation/i })).toBeInTheDocument();
   });
});

describe("the fold the full screen borrowed", () => {
   const wideScreen = () => {
      Object.defineProperty(window, "innerWidth", { value: 1440, configurable: true, writable: true });
   };

   it("Close restores the open margin a wide screen started with", async () => {
      wideScreen();
      await open();
      // Wide screens start with the margin open beside the drawing.
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
      fireEvent.click(fullScreenButton());
      // Entering folds it for the drawing's sake: the strip answers inside the full screen.
      expect(within(dialog()).getByRole("button", { name: "Open the margin" })).toBeInTheDocument();
      fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      // The fold was the full screen's own arrangement, never the learner's: leaving puts the open margin back.
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
   });

   it("Close keeps the learner's own unfolding inside the full screen", async () => {
      wideScreen();
      await open();
      fireEvent.click(fullScreenButton());
      fireEvent.click(within(dialog()).getByRole("button", { name: "Open the margin" }));
      fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
   });

   it("Close keeps the fold folded where the margin started folded", async () => {
      Object.defineProperty(window, "innerWidth", { value: 1024, configurable: true, writable: true });
      await open();
      // 1024 sits in the folding range: the strip is what the page started with.
      expect(screen.queryByRole("button", { name: "Fold the margin" })).not.toBeInTheDocument();
      fireEvent.click(fullScreenButton());
      fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      expect(screen.queryByRole("button", { name: "Fold the margin" })).not.toBeInTheDocument();
   });

   it("a naming add inside the full screen keeps the margin open after Close — the name field is mid-writing", async () => {
      Object.defineProperty(window, "innerWidth", { value: 1024, configurable: true, writable: true });
      await open();
      fireEvent.click(fullScreenButton());
      act(() => editors.at(-1)!.apply((draft) => addNode(draft, "service", { label: "Billing service", at: { x: 200, y: 200 } })));
      const added = editors.at(-1)!.draft.graph.nodes.find((node) => node.label === "Billing service")!;
      act(() => (canvasProps.at(-1)!.onNamingAdd as (id: string) => void)(added.id));
      fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      // Folding it back over the name field the learner is writing in is not restoring anything — it is losing it.
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
   });

   it("a media query turning while open never re-records the entry fold", async () => {
      Object.defineProperty(window, "innerWidth", { value: 1440, configurable: true, writable: true });
      stubLiveMedia();
      await open();
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
      fireEvent.click(fullScreenButton());
      // The phone question flips mid-session — a rotation, a resize across the breakpoint: the entry fold was
      // recorded on entering and nothing inside the full screen records it again over the top.
      act(() => turnPhone(true));
      act(() => turnPhone(false));
      fireEvent.click(within(dialog()).getByRole("button", { name: "Close" }));
      expect(screen.getByRole("button", { name: "Fold the margin" })).toBeInTheDocument();
   });
});
