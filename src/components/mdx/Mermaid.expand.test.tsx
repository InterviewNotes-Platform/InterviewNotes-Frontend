import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockOverflow } from "@/test/overflow";

/** A drawing whose generated ids derive from the render id, as Mermaid's do (svg id, markers, scoped style). */
const svgFor = (id: string) =>
   `<svg id="${id}" viewBox="0 0 1400 120"><style>#${id}{fill:red}</style><marker id="${id}_arrow"/><g/></svg>`;
const render_ = vi.fn();
const initialize = vi.fn();
vi.mock("mermaid", () => ({ default: { initialize: (...args: unknown[]) => initialize(...args), render: (...args: unknown[]) => render_(...args) } }));

import { CopyCode } from "./CopyCode";
import { DiagramExpand } from "./DiagramExpand";
import { viewerReturn } from "./diagramLoad";
import { Mermaid } from "./Mermaid";

const WIDE = { scrollWidth: 1400, clientWidth: 736 };
const FITS = { scrollWidth: 700, clientWidth: 736 };
const figure = { caption: "Requests share KV blocks", alt: "Three requests point into a shared pool." };

// Like Mermaid, draw nothing (an svg without a viewBox) into an id the document already holds.
beforeEach(() => render_.mockImplementation(async (id: string) => ({ svg: document.getElementById(id) ? `<svg id="${id}"></svg>` : svgFor(id) })));
afterEach(async () => {
   cleanup();
   await new Promise((resolve) => setTimeout(resolve, 50)); // let a draw still in flight finish before the mocks reset
   document.documentElement.classList.remove("dark");
   vi.unstubAllGlobals();
   vi.restoreAllMocks();
   render_.mockReset();
   initialize.mockReset();
});

/** The render ids drawn so far, in order. */
const drawn = () => render_.mock.calls.map(([id]) => id as string).filter((id) => typeof id === "string");

/** A Lesson (reading mode) diagram whose frame has been measured. */
async function shown(widths = WIDE, given: { caption?: string; alt?: string } = figure) {
   const measure = mockOverflow(widths);
   const { container } = render(<Mermaid chart="graph LR" adaptive figure={given} />);
   await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
   measure();
   return { container, measure };
}

const expand = () => screen.getByRole("button", { name: "Expand diagram" });
const open = async () => {
   fireEvent.click(expand());
   return screen.findByRole("dialog");
};

describe("Expand control (S-DGM-6)", () => {
   it("is offered, as a button in the figure, when the diagram does not fit its column", async () => {
      const { container } = await shown(WIDE);
      expect(expand().closest("figure")).toBe(container.querySelector("figure"));
   });

   it("is offered when the diagram fits too, beside the zoom controls", async () => {
      const { container } = await shown(FITS);
      expect(expand().closest("figure")).toBe(container.querySelector("figure"));
      expect(within(container).getByRole("group", { name: "Zoom" })).toBeInTheDocument();
   });

   it("stays when the column is resized", async () => {
      const { measure } = await shown(WIDE);
      measure(FITS);
      expect(expand()).toBeInTheDocument();
      measure(WIDE);
      expect(expand()).toBeInTheDocument();
   });

   it("is described by the caption when there is one", async () => {
      await shown();
      expect(expand()).toHaveAccessibleDescription(figure.caption);
   });

   it("has no description without a caption", async () => {
      await shown(WIDE, {});
      expect(expand()).toHaveAccessibleDescription("");
   });

   it("is not offered outside reading mode", async () => {
      const measure = mockOverflow(WIDE);
      const { container } = render(<Mermaid chart="graph LR" figure={figure} />);
      await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
      measure();
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
   });
});

describe("Expanded view (S-DGM-7)", () => {
   it("is a modal dialog labelled by the caption", async () => {
      await shown();
      const dialog = await open();
      expect(dialog).toHaveAccessibleName(figure.caption);
      expect(screen.getByRole("heading", { name: figure.caption })).toBeInTheDocument();
   });

   it("is labelled Diagram without a caption", async () => {
      await shown(WIDE, {});
      expect(await open()).toHaveAccessibleName("Diagram");
   });

   it("shows the diagram at natural size in a focusable, named scroll region", async () => {
      await shown();
      const dialog = await open();
      const region = within(dialog).getByRole("region", { name: figure.alt });
      expect(region).toHaveAttribute("tabindex", "0");
      await waitFor(() => expect(region.querySelector("svg")).not.toBeNull());
      const svg = region.querySelector("svg")!;
      expect(svg.style.width).toBe("1400px");
      expect(svg.style.maxWidth).toBe("none");
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(region).toHaveClass("overflow-auto");
   });

   it("the region's touch-action keeps one-finger panning and never lets the browser zoom the page under the pinch", async () => {
      // Integrator review, point 3: React's touchmove listener is passive, so without this the browser
      // zooms the page at the same time as the drawing. pan-x pan-y keeps the region's own native pan.
      await shown();
      const dialog = await open();
      await waitFor(() => expect(dialog.querySelector("svg")).not.toBeNull());
      const region = dialog.querySelector<HTMLElement>("[role='region']");
      expect(region?.style.touchAction).toBe("pan-x pan-y");
      for (const element of [dialog, ...dialog.querySelectorAll<HTMLElement>("*")]) {
         if (element === region) continue;
         expect(element.style.touchAction).toBe("");
         expect(element.getAttribute("class") ?? "").not.toMatch(/touch-(none|pan|manipulation|pinch)/);
      }
   });

   it("draws nothing extra, and makes no request, until it is opened", async () => {
      const fetched = vi.fn();
      vi.stubGlobal("fetch", fetched);
      await shown();
      expect(drawn()).toHaveLength(1);
      await open();
      await waitFor(() => expect(drawn()).toHaveLength(2));
      expect(fetched).not.toHaveBeenCalled();
   });
});

describe("Focus", () => {
   it("moves into the dialog, onto the scroll region", async () => {
      await shown();
      const dialog = await open();
      await waitFor(() => expect(within(dialog).getByRole("region", { name: figure.alt })).toHaveFocus());
   });

   it("reaches Close with Tab and stays inside the dialog", async () => {
      await shown();
      const dialog = await open();
      const region = within(dialog).getByRole("region", { name: figure.alt });
      const close = within(dialog).getByRole("button", { name: "Close" });
      await waitFor(() => expect(region).toHaveFocus());

      // Close is the first stop and the region the last: Tab from the region reaches Close, and both ends wrap.
      fireEvent.keyDown(region, { key: "Tab" });
      expect(close).toHaveFocus();
      fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
      expect(region).toHaveFocus();
   });

   it("hides the page behind from assistive technology while open", async () => {
      await shown();
      await open();
      expect(screen.queryByRole("button", { name: "Expand diagram" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
   });

   it("closes with Escape and returns focus to Expand", async () => {
      await shown();
      await open();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(expand()).toHaveFocus());
   });

   it("returns focus to the slip it was opened from, not to Expand", async () => {
      await shown();
      const slip = document.body.appendChild(document.createElement("button"));
      viewerReturn.set(expand(), slip);
      await open();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(slip).toHaveFocus());
      slip.remove();
   });

   it("closes with Close and returns focus to Expand", async () => {
      await shown();
      await open();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(expand()).toHaveFocus());
   });

   it("closes on backdrop activation and returns focus to Expand", async () => {
      await shown();
      await open();
      const backdrop = document.querySelector("[data-state=open].fixed.inset-0")!;
      expect(backdrop).not.toBeNull();
      fireEvent.pointerDown(backdrop);
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(expand()).toHaveFocus());
   });
});

describe("Page behind", () => {
   const writeText = vi.fn();
   beforeEach(() => {
      writeText.mockReset().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
   });
   afterEach(() => document.querySelectorAll("body > header").forEach((element) => element.remove()));

   /** A Lesson diagram beside a Copy button (its status is a live region), and a page element outside the React root. */
   async function pageBehind() {
      const measure = mockOverflow(WIDE);
      const header = document.body.appendChild(document.createElement("header"));
      const { container, unmount } = render(
         <>
            <CopyCode source="const a = 1;" label="TypeScript" />
            <Mermaid chart="graph LR" adaptive figure={figure} />
         </>,
      );
      await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
      measure();
      return { container, header, unmount };
   }
   const status = () => screen.getByRole("status", { hidden: true });
   const backdrop = () => document.querySelector("[data-state=open].fixed.inset-0")!;
   const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

   it("is inert while the dialog is open, the dialog and its backdrop are not, and the Copy status shell is behind it", async () => {
      const { container, header } = await pageBehind();
      expect(status().closest("[inert]")).toBeNull();

      const dialog = await open();
      expect(container).toHaveAttribute("inert");
      expect(header).toHaveAttribute("inert");
      expect(status().closest("[inert]")).toBe(container);
      expect(dialog.closest("[inert]")).toBeNull();
      expect(backdrop().closest("[inert]")).toBeNull();
   });

   it.each([
      ["Escape", () => fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" })],
      ["Close", () => fireEvent.click(screen.getByRole("button", { name: "Close" }))],
      ["the backdrop", () => fireEvent.pointerDown(backdrop())],
   ])("is restored exactly when the dialog closes with %s", async (_, close) => {
      await pageBehind();
      const before = document.body.innerHTML;
      await open();
      close();
      await closed();
      expect(document.body.innerHTML).toBe(before);
      expect(document.querySelectorAll("[inert]")).toHaveLength(0);
      await waitFor(() => expect(expand()).toHaveFocus());
   });

   it("leaves an element that was already inert as it found it", async () => {
      const { container, header } = await pageBehind();
      header.setAttribute("inert", "");
      await open();
      expect(container).toHaveAttribute("inert");
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await closed();
      expect(header).toHaveAttribute("inert");
      expect(container).not.toHaveAttribute("inert");
   });

   it("is released if the diagram unmounts while the dialog is open", async () => {
      const { header, unmount } = await pageBehind();
      await open();
      expect(header).toHaveAttribute("inert");
      unmount();
      expect(header).not.toHaveAttribute("inert");
   });

   it("keeps Copy's live region and announcement as they are before and after the dialog", async () => {
      await pageBehind();
      const press = () => fireEvent.click(screen.getByRole("button", { name: "Copy TypeScript code" }));
      expect(status()).toHaveAttribute("aria-live", "polite");
      expect(status()).toBeEmptyDOMElement();

      await open();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      await closed();
      expect(status()).toHaveAttribute("role", "status");
      expect(status()).toHaveAttribute("aria-live", "polite");
      expect(status().closest("[inert]")).toBeNull();

      press();
      await waitFor(() => expect(status()).toHaveTextContent("Copied"));
      expect(writeText).toHaveBeenCalledExactlyOnceWith("const a = 1;");
   });
});

describe("Integrity", () => {
   it("gives the expanded drawing its own render id, so no id repeats while it is open", async () => {
      await shown();
      await open();
      await waitFor(() => expect(drawn()).toHaveLength(2));
      const [inline, expanded] = drawn();
      expect(expanded).not.toBe(inline);
      expect(expanded).toContain("-expanded-");
      await waitFor(() => expect(document.querySelectorAll("svg").length).toBe(2));

      const ids = [...document.querySelectorAll("[id]")].map((element) => element.id);
      expect(ids.length).toBeGreaterThan(2);
      expect(new Set(ids).size).toBe(ids.length);
   });

   it("leaves the inline diagram's own drawing untouched by opening the dialog", async () => {
      const { container } = await shown();
      const [inline] = drawn();
      await open();
      await waitFor(() => expect(drawn()).toHaveLength(2));
      expect(container.querySelector("svg")).toHaveAttribute("id", inline);
      expect(container.querySelector("svg")).toHaveAttribute("viewBox");
   });
});

describe("Theme", () => {
   it("redraws the inline diagram in the new theme under an id the document does not hold", async () => {
      const { container } = await shown();
      expect(initialize.mock.calls.at(-1)![0].themeVariables.background).toBe("#fbf8f1");

      act(() => document.documentElement.classList.add("dark"));
      await waitFor(() => expect(drawn()).toHaveLength(2));
      expect(initialize.mock.calls.at(-1)![0].themeVariables.background).toBe("#1a1612");
      const [light, dark] = drawn();
      expect(dark).not.toBe(light);
      await waitFor(() => expect(container.querySelector("svg")).toHaveAttribute("id", dark));
      expect(container.querySelector("svg")).toHaveAttribute("viewBox");
   });

   // A theme change gives <DiagramExpand> a new `draw`; the open dialog must follow it, not close and reopen.
   it("redraws the open dialog from a new draw, in place", async () => {
      const draw = (theme: string) => vi.fn(async (id: string) => `<svg id="${id}" viewBox="0 0 1400 120" data-theme="${theme}"></svg>`);
      const light = draw("light");
      const props = { overflows: true, name: "Diagram", renderId: "mermaid-r0" };
      const { rerender } = render(<DiagramExpand {...props} draw={light} />);
      const dialog = await open();
      await waitFor(() => expect(dialog.querySelector("svg")).toHaveAttribute("data-theme", "light"));
      const first = dialog.querySelector("svg")!.id;

      const dark = draw("dark");
      rerender(<DiagramExpand {...props} draw={dark} />);
      await waitFor(() => expect(dialog.querySelector("svg")).toHaveAttribute("data-theme", "dark"));
      expect(screen.getByRole("dialog")).toBe(dialog);
      expect(dark).toHaveBeenCalledWith(first);
   });
});
