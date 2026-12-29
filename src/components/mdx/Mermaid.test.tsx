import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import type { CSSProperties } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockOverflow } from "@/test/overflow";

const svgOf = (width: number) => `<svg viewBox="0 0 ${width} 120" width="100%" style="max-width: ${width}px;"><g/></svg>`;
const render_ = vi.fn();
const initialize = vi.fn();
vi.mock("mermaid", () => ({ default: { initialize: (...args: unknown[]) => initialize(...args), render: (...args: unknown[]) => render_(...args) } }));

import { DrawDiagramNow } from "./diagramLoad";
import { Mermaid, PALETTE } from "./Mermaid";

beforeEach(() => render_.mockImplementation(async () => ({ svg: svgOf(1400) })));
afterEach(() => {
   vi.unstubAllGlobals();
   vi.restoreAllMocks();
   render_.mockReset();
});

const drawn = async (container: HTMLElement) => {
   await waitFor(() => expect(container.querySelector("svg")).not.toBeNull());
   return container.querySelector("svg")!;
};

describe("Mermaid, default", () => {
   it("keeps the shared box that scales a diagram to fit, exactly as before", async () => {
      const { container } = render(<Mermaid chart="graph LR" />);
      const svg = await drawn(container);
      expect(screen.getByRole("img", { name: "Architecture diagram" })).toHaveClass("overflow-x-auto", "border", "[&_svg]:max-w-full");
      expect(svg.style.width).toBe("");
      expect(container.querySelector("figure")).toBeNull();
   });
});

describe("Mermaid, scratch box", () => {
   it("draws in a body-level box the reduced-motion rule exempts, and removes it afterwards", async () => {
      let seen: Element | undefined;
      render_.mockImplementation(async (_id: string, _chart: string, scratch: Element) => {
         seen = scratch;
         expect(scratch).toHaveAttribute("data-diagram-scratch");
         expect(scratch.parentElement).toBe(document.body);
         return { svg: svgOf(300) };
      });
      const { container } = render(<Mermaid chart="graph LR" />);
      await drawn(container);
      expect(seen).toBeDefined();
      expect(seen!.isConnected).toBe(false);
      expect(document.querySelector("[data-diagram-scratch]")).toBeNull();
   });

   it("removes the box when the diagram fails to draw", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      render_.mockRejectedValue(new Error("Parse error"));
      render(<Mermaid chart="bad" />);
      await screen.findByText("Diagram failed to render");
      expect(document.querySelector("[data-diagram-scratch]")).toBeNull();
   });
});

describe("Mermaid, adaptive", () => {
   it("fits the whole diagram to its column and the usable viewport height, never larger than drawn", async () => {
      const measure = mockOverflow({ scrollWidth: 736, clientWidth: 736 });
      const { container } = render(<Mermaid chart="graph LR" adaptive />);
      const svg = await drawn(container);
      measure();
      expect(svg.style.width).toContain("100%");
      expect(svg.style.width).toContain("1400px");
      expect(svg.style.width).toContain("11.6667");
      expect(svg.style.width).toContain("max(962.5px");
      expect(screen.queryByRole("region")).not.toBeInTheDocument();
   });

   it("zooms in, out and back to the fit", async () => {
      const { container } = render(<Mermaid chart="graph LR" adaptive />);
      const svg = await drawn(container);
      const zoom = screen.getByRole("group", { name: "Zoom" });
      expect(zoom).toHaveTextContent("100%");

      fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
      expect(svg.style.width).toContain("125%");
      expect(svg.style.width).toContain("1750px");
      expect(svg.style.width).toContain("14.5833");
      expect(zoom).toHaveTextContent("125%");

      fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
      fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
      expect(svg.style.width).toContain("80%");

      fireEvent.click(screen.getByRole("button", { name: "Reset" }));
      expect(svg.style.width).toContain("100%");
      expect(zoom).toHaveTextContent("100%");
   });

   it("keeps the zoom when the diagram is redrawn in another theme", async () => {
      const { container } = render(<Mermaid chart="graph LR" adaptive />);
      await drawn(container);
      fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
      const before = render_.mock.calls.length;
      document.documentElement.classList.add("dark");
      await waitFor(() => expect(render_.mock.calls.length).toBeGreaterThan(before));
      await waitFor(() => expect(container.querySelector("svg")!.style.width).toContain("125%"));
      document.documentElement.classList.remove("dark");
   });

   it("frames a zoomed diagram that overflows its column, as a labelled, keyboard-reachable scroll region", async () => {
      const measure = mockOverflow({ scrollWidth: 1400, clientWidth: 736 });
      const { container } = render(<Mermaid chart="graph LR" adaptive />);
      await drawn(container);
      measure();

      const region = screen.getByRole("region", { name: "Figure, scroll to pan" });
      expect(region).toHaveAttribute("tabindex", "0");
      expect(region).toHaveAttribute("data-scrolls", "true");
      expect(region.className).toContain("data-[scrolls=true]:border");
      expect(region.closest("figure")).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "Diagram" })).toBeInTheDocument();
   });

   it("leaves a diagram that fits plain: no region, no tab stop, and the frame styles stay switched off", async () => {
      render_.mockImplementation(async () => ({ svg: svgOf(420) }));
      const measure = mockOverflow({ scrollWidth: 420, clientWidth: 736 });
      const { container } = render(<Mermaid chart="graph LR" adaptive />);
      const svg = await drawn(container);
      measure();

      expect(svg.style.width).toContain("100%");
      expect(screen.queryByRole("region")).not.toBeInTheDocument();
      expect(container.querySelector("[data-slot='technical-scroll']")).toHaveAttribute("data-scrolls", "false");
      expect(container.querySelector("[tabindex]")).toBeNull();
   });

   it("follows its column as it resizes: framed only while the diagram does not fit", async () => {
      const measure = mockOverflow({ scrollWidth: 900, clientWidth: 1000 });
      const { container } = render(<Mermaid chart="graph LR" adaptive />);
      await drawn(container);
      measure();
      expect(screen.queryByRole("region")).not.toBeInTheDocument();

      measure({ clientWidth: 360 });
      expect(screen.getByRole("region", { name: "Figure, scroll to pan" })).toBeInTheDocument();
      measure({ clientWidth: 1000 });
      expect(screen.queryByRole("region")).not.toBeInTheDocument();
   });

   it("uses no motion of its own", async () => {
      const { container } = render(<Mermaid chart="graph LR" adaptive />);
      await drawn(container);
      expect(container.querySelector("[data-slot='technical-scroll']")!.outerHTML).not.toMatch(/transition|animate|duration/);
   });

   it("still reports a diagram it cannot draw without blanking the page", async () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      render_.mockRejectedValue(new Error("Parse error"));
      render(<Mermaid chart="not a diagram" adaptive />);
      expect(await screen.findByText("Diagram failed to render")).toBeInTheDocument();
   });
});

describe("Mermaid, figure header and Track colours (FE-3 §8.2)", () => {
   it("disables zoom at its limits without dropping focus, and names a zoomed scroll box as one", async () => {
      const measure = mockOverflow({ scrollWidth: 1400, clientWidth: 736 });
      const { container } = render(<Mermaid chart="graph LR" adaptive />);
      await drawn(container);
      const out = screen.getByRole("button", { name: "Zoom out" });
      const into = screen.getByRole("button", { name: "Zoom in" });
      expect(into).toHaveAttribute("aria-disabled", "false");
      for (let i = 0; i < 8; i++) fireEvent.click(into);
      measure();
      expect(into).toHaveAttribute("aria-disabled", "true");
      expect(into).not.toBeDisabled();
      expect(screen.getByRole("group", { name: "Zoom" })).toHaveTextContent("400%");
      expect(screen.getByRole("region", { name: "Figure, zoomed, scroll to pan" })).toBeInTheDocument();
      for (let i = 0; i < 12; i++) fireEvent.click(out);
      expect(out).toHaveAttribute("aria-disabled", "true");
      expect(into).toHaveAttribute("aria-disabled", "false");
   });

   it("names the zoomed box by the figure's place on the page, not its long text alternative", async () => {
      const measure = mockOverflow({ scrollWidth: 1400, clientWidth: 736 });
      const long = "A request passes the gateway, waits in a queue, and is batched with others before the model runs it.";
      const { container } = render(
         <main>
            {/* An earlier figure's header, which the CSS counter would have numbered first. */}
            <figcaption data-figure-title>Intake</figcaption>
            <Mermaid chart="graph LR" adaptive figure={{ alt: long, caption: "Request flow" }} />
         </main>
      );
      await drawn(container);
      fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
      measure();
      expect(screen.getByRole("region", { name: "Figure 2, zoomed, scroll to pan" })).toBeInTheDocument();
      expect(screen.getByRole("img", { name: long })).toBeInTheDocument();
   });

   const themeVariables = async (track: string | null) => {
      const style = { "--track-ink": "#5b45a8", "--track-mark": "#8a74d6", "--track-tint": "#eeeaf8" } as CSSProperties;
      const { container } = render(
         <div {...(track ? { "data-track": track, style } : {})}>
            <Mermaid chart="graph LR" adaptive />
         </div>,
      );
      await drawn(container);
      return initialize.mock.lastCall![0].themeVariables as Record<string, string>;
   };

   it("draws nodes in the Track's tint and mark, with ink labels and arrows", async () => {
      expect(await themeVariables("violet")).toMatchObject({ mainBkg: "#eeeaf8", nodeBorder: "#8a74d6", textColor: "#5b45a8", lineColor: "#5b45a8" });
   });

   it.each([null, "neutral"])("keeps the page palette with no Track family (%s)", async (track) => {
      expect(await themeVariables(track)).toEqual(PALETTE.light);
   });
});

describe("Mermaid, catalog figure", () => {
   const figure = { caption: "Requests share KV blocks", alt: "Three requests point into a shared pool." };

   it("is a figure whose named image container and caption are present before any client render", () => {
      const html = renderToString(<Mermaid chart="graph LR" figure={figure} />);
      const doc = document.createElement("div");
      doc.innerHTML = html;
      expect(doc.querySelector("figure > [role=img]")).toHaveAttribute("aria-label", figure.alt);
      expect(doc.querySelector("figure > figcaption")).toHaveTextContent(figure.caption);
   });

   it.each([
      ["the text alternative", figure, figure.alt],
      ["the caption without one", { caption: figure.caption }, figure.caption],
      ["Diagram with neither", {}, "Diagram"],
   ])("names the image with %s", async (_, given, name) => {
      const { container } = render(<Mermaid chart="graph LR" figure={given} />);
      await drawn(container);
      expect(screen.getByRole("img", { name })).toBeInTheDocument();
      expect(screen.queryByRole("img", { name: "Architecture diagram" })).not.toBeInTheDocument();
   });

   it("keeps the fit-to-column box and hides the drawing from assistive technology", async () => {
      const { container } = render(<Mermaid chart="graph LR" figure={figure} />);
      const svg = await drawn(container);
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(screen.getByRole("img")).toHaveClass("overflow-x-auto", "border", "[&_svg]:max-w-full");
      expect(svg.style.width).toBe("");
   });

   it("renders a caption as text, never as markup or Markdown", () => {
      render(<Mermaid chart="graph LR" figure={{ caption: "**bold** <b>x</b>" }} />);
      expect(screen.getByText("**bold** <b>x</b>").tagName).toBe("FIGCAPTION");
      expect(document.querySelector("figcaption b, figcaption strong")).toBeNull();
   });

   it("hides the drawing and names the frame in reading mode too", async () => {
      const measure = mockOverflow({ scrollWidth: 1400, clientWidth: 736 });
      const { container } = render(<Mermaid chart="graph LR" adaptive figure={figure} />);
      const svg = await drawn(container);
      measure();
      expect(svg).toHaveAttribute("aria-hidden", "true");
      expect(screen.getByRole("region", { name: "Figure, scroll to pan" })).toHaveAttribute("tabindex", "0");
      // FE-3L §6.5: a longer caption goes under the figure as plain text, never squeezed beside the controls.
      expect(screen.getByText(figure.caption).tagName).toBe("P");
   });

   it.each([
      ["the text alternative", figure, figure.alt],
      ["the caption without one", { caption: figure.caption }, figure.caption],
      ["Diagram with neither", {}, "Diagram"],
   ])("when the diagram cannot be drawn, still shows the source and is a named image: %s", async (_, given, name) => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      render_.mockRejectedValue(new Error("Parse error"));
      render(<Mermaid chart="not a diagram" figure={given} />);
      await screen.findByText("Diagram failed to render");

      const image = screen.getByRole("img", { name });
      expect(image).toHaveTextContent("not a diagram");
      expect(image.closest("figure")).toContainElement(image);
      expect(screen.queryByRole("group")).not.toBeInTheDocument();
      // The error fallback is the plain catalog figure, whose caption stays a figcaption.
      if ("caption" in given) expect(screen.getByText((given as { caption?: string }).caption!).tagName).toBe("FIGCAPTION");
      else expect(document.querySelector("figcaption")).toBeNull();
      // The one pre-existing log of a failed render, and nothing else (no React warning).
      expect(error.mock.calls.map(([message]) => message)).toEqual(["Mermaid render failed:"]);
   });

   it("leaves the legacy box without a figure", async () => {
      const { container } = render(<Mermaid chart="graph LR" />);
      const svg = await drawn(container);
      expect(svg).not.toHaveAttribute("aria-hidden");
      expect(container.querySelector("figure, figcaption")).toBeNull();
   });
});

describe("Mermaid, deferred load", () => {
   it("does not draw (or load Mermaid) until the diagram nears the viewport", async () => {
      let notify: (entries: Partial<IntersectionObserverEntry>[]) => void = () => {};
      const observe = vi.fn();
      vi.stubGlobal(
         "IntersectionObserver",
         class {
            constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
               notify = callback;
            }
            observe = observe;
            disconnect = vi.fn();
         }
      );
      // A chart of its own: an earlier test's draw may still settle on the shared mock.
      const chart = "graph TD; deferred";
      const drew = () => render_.mock.calls.filter((call) => call[1] === chart).length;
      const { container } = render(<Mermaid chart={chart} />);
      await waitFor(() => expect(observe).toHaveBeenCalled());
      expect(drew()).toBe(0);
      expect(container.querySelector("svg")).toBeNull();

      notify([{ isIntersecting: true }]);
      await drawn(container);
      expect(drew()).toBe(1);
   });

   it("draws at once where it must be drawn now (a pinned exhibit), even far from the viewport", async () => {
      const observe = vi.fn();
      vi.stubGlobal(
         "IntersectionObserver",
         class {
            observe = observe;
            disconnect = vi.fn();
         }
      );
      const chart = "graph TD; pinned";
      const { container } = render(
         <DrawDiagramNow value>
            <Mermaid chart={chart} adaptive />
         </DrawDiagramNow>
      );
      await drawn(container);
      expect(render_.mock.calls.filter((call) => call[1] === chart)).toHaveLength(1);
      expect(observe).not.toHaveBeenCalled();
   });
});
