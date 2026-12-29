"use client";

import { useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { DiagramExpand } from "./DiagramExpand";
import { DrawDiagramNow } from "./diagramLoad";
import { diagramName } from "./fence";
import { MAX_ZOOM, MIN_ZOOM, renderedScale, showDiagram, zoomDrawing, zoomStep } from "./diagram-svg";
import { Button } from "@/components/ui/button";
import { TechnicalScroll } from "@/components/ui/technical-scroll";

interface MermaidProps {
   /** The raw diagram source from a ```mermaid fence. */
   chart: string;
   /**
    * Lesson reading: draw the whole diagram fitted to its column (never wider than drawn), with zoom in, zoom out and
    * reset; zoomed past the column it is framed and scrolls sideways. Default: the shared box that scales a wide diagram down.
    */
   adaptive?: boolean;
   /**
    * Catalog bodies: the diagram is a named figure with its authored caption and text alternative (plain text).
    * Absent, the legacy `/learn` markup is unchanged. Adaptive (reading) diagrams are always catalog diagrams.
    */
   figure?: { caption?: string; alt?: string; diagramName?: string };
}

type Theme = "light" | "dark";

/**
 * Palette pulled from `src/app/globals.css` so diagrams read as part of the
 * page rather than as a pasted-in image. Mermaid needs literal colour values —
 * it renders into an SVG and cannot resolve CSS custom properties — so these
 * mirror the `:root` and `.dark` token values.
 */
export const PALETTE: Record<Theme, Record<string, string>> = {
   // Nodes: a tint of --primary edged in --primary; notes/secondary: --accent edged in amber; groups: --surface edged in a
   // deepened --border; text --foreground; lines --muted-foreground; the drawing's ground is --background.
   light: {
      primaryColor: "#e7edf3",
      primaryTextColor: "#1c1915",
      primaryBorderColor: "#486b8f",
      secondaryColor: "#fef9e7",
      secondaryBorderColor: "#b7791f",
      tertiaryColor: "#f4eee3",
      tertiaryBorderColor: "#675e53",
      lineColor: "#675e53",
      textColor: "#1c1915",
      background: "#fbf8f1",
      mainBkg: "#e7edf3",
      nodeBorder: "#486b8f",
      clusterBkg: "#f4eee3",
      clusterBorder: "#cfc3ae",
      titleColor: "#1c1915",
      edgeLabelBackground: "#fbf8f1",
   },
   dark: {
      primaryColor: "#29303a",
      primaryTextColor: "#ece5d8",
      primaryBorderColor: "#7f93a8",
      secondaryColor: "#422006",
      secondaryBorderColor: "#fbbf24",
      tertiaryColor: "#221d17",
      tertiaryBorderColor: "#a99d8c",
      lineColor: "#a99d8c",
      textColor: "#ece5d8",
      background: "#1a1612",
      mainBkg: "#29303a",
      nodeBorder: "#7f93a8",
      clusterBkg: "#221d17",
      clusterBorder: "#4d4236",
      titleColor: "#ece5d8",
      edgeLabelBackground: "#1a1612",
   },
};

/**
 * The Track's colours for a diagram under a `data-track` wrapper (FE-3 §8.2): nodes are tint edged in mark, labels and
 * arrows are ink. Read from the CSS tokens, since Mermaid needs literal values; null keeps the page palette.
 */
function trackPalette(element: Element | null): Record<string, string> | null {
   const host = element?.closest<HTMLElement>("[data-track]");
   if (!host || host.dataset.track === "neutral") return null;
   const style = getComputedStyle(host);
   const [ink, mark, tint] = ["--track-ink", "--track-mark", "--track-tint"].map((name) => style.getPropertyValue(name).trim());
   if (!ink || !mark || !tint) return null;
   return { primaryColor: tint, mainBkg: tint, primaryBorderColor: mark, nodeBorder: mark, primaryTextColor: ink, textColor: ink, titleColor: ink, lineColor: ink };
}

const CONTROL = "h-11 min-w-11 lg:h-9 lg:min-w-9 aria-disabled:cursor-not-allowed aria-disabled:opacity-45";

let draws = 0;

/**
 * Draws `chart` in a scratch box that the reduced-motion rule leaves alone (see globals.css). Mermaid draws nothing
 * into an id the document already holds, so a redraw (theme change) must not reuse the previous drawing's id.
 */
async function drawDiagram(id: string, chart: string, theme: Theme, host: Element | null): Promise<string> {
   const mermaid = (await import("mermaid")).default;

   mermaid.initialize({
      startOnLoad: false,
      securityLevel: "strict",
      theme: "base",
      fontFamily: "var(--font-sans, ui-sans-serif, system-ui, sans-serif)",
      themeVariables: { ...PALETTE[theme], ...trackPalette(host) },
   });

   const scratch = document.body.appendChild(document.createElement("div"));
   scratch.setAttribute("data-diagram-scratch", "");
   const { svg } = await mermaid.render(`${id}-${++draws}`, chart, scratch).finally(() => scratch.remove());
   return svg;
}

function currentTheme(): Theme {
   return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/** Tracks the dark-mode class on <html>. */
function subscribeToTheme(onChange: () => void) {
   const observer = new MutationObserver(onChange);
   observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
   return () => observer.disconnect();
}

/** How far ahead of the viewport a diagram starts loading Mermaid, so it is usually drawn before the reader reaches it. */
const LOAD_AHEAD = "600px 0px";

/**
 * True once `ref` comes within LOAD_AHEAD of the viewport, or once `now` is set. Mermaid and its layout engines are the
 * largest script on a Lesson or Problem page, so a diagram below the fold must not load them during the page's first load.
 */
function useNearViewport(ref: RefObject<HTMLElement | null>, now: boolean): boolean {
   const [near, setNear] = useState(false);
   // Latched, so a diagram that was drawn early keeps redrawing on theme changes after `now` clears (an unpin).
   if (now && !near) setNear(true);
   useEffect(() => {
      const element = ref.current;
      if (near || !element || typeof IntersectionObserver === "undefined") return;
      const observer = new IntersectionObserver(
         (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
               setNear(true);
               observer.disconnect();
            }
         },
         { rootMargin: LOAD_AHEAD }
      );
      observer.observe(element);
      return () => observer.disconnect();
   }, [ref, near]);
   // Without IntersectionObserver (older browsers, tests) the diagram loads at once, as it did before.
   return near || typeof IntersectionObserver === "undefined";
}

/**
 * Renders a Mermaid diagram client-side.
 *
 * `mermaid` is imported dynamically, only once the diagram nears the viewport, so it never loads on chapters without
 * a diagram, stays off the first load of chapters whose diagrams sit below the fold (unless pinned), and never runs during SSR — it reaches for `document`
 * at module scope, which would crash the server render.
 *
 * Re-renders when the dark-mode class flips, because the palette is baked into
 * the generated SVG rather than read from CSS at paint time.
 */
export function Mermaid({ chart, adaptive = false, figure }: MermaidProps) {
   const catalog = adaptive || figure !== undefined;
   const name = diagramName(figure ?? {});
   const containerRef = useRef<HTMLDivElement>(null);
   const [error, setError] = useState<string | null>(null);
   const [zoom, setZoom] = useState(1);
   const zoomNow = useRef(1);
   // FE-3L §6.5: the indicator shows the scale the drawing actually renders at — the 11 px floor can hold a wide
   // figure above what its column fit would give.
   const [scalePct, setScalePct] = useState(100);
   const measureScale = useCallback(() => {
      window.requestAnimationFrame(() => {
         const scale = renderedScale(containerRef.current);
         // Null before layout (or in a test renderer without one): the zoom factor is the closest available truth.
         setScalePct(Math.round((scale ?? zoomNow.current) * 100));
      });
   }, []);

   // Null on the server and until hydrated, so the first client render matches the server HTML.
   const theme = useSyncExternalStore<Theme | null>(subscribeToTheme, currentTheme, () => null);
   const near = useNearViewport(containerRef, useContext(DrawDiagramNow));

   // `useId` returns a value containing colons, which are invalid in the CSS
   // selectors Mermaid builds from the id.
   const rawId = useId();
   const diagramId = `mermaid-${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
   const captionId = `${diagramId}-caption`;
   const header = useRef<HTMLElement>(null);
   const [number, setNumber] = useState<number | null>(null);
   // The header's CSS counter does not reach the accessibility tree, so the region's name counts the same headers.
   const numberFigure = useCallback((scrolls: boolean) => {
      const headers = scrolls ? header.current?.closest("main")?.querySelectorAll("[data-figure-title]") : null;
      if (headers) setNumber(Array.from(headers).indexOf(header.current!) + 1);
   }, []);
   const drawExpanded = useCallback((id: string) => drawDiagram(id, chart, theme ?? "light", containerRef.current), [chart, theme]);

   useEffect(() => {
      zoomNow.current = zoom;
      if (adaptive) {
         zoomDrawing(containerRef.current, zoom);
         // Measurement is the truth once layout exists and falls back to the zoom factor before it;
         // setting state synchronously here would cascade a render inside the effect.
         measureScale();
      }
   }, [zoom, adaptive, measureScale]);
   useEffect(() => {
      if (!adaptive) return;
      const element = containerRef.current;
      if (!element || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(measureScale);
      observer.observe(element);
      return () => observer.disconnect();
   }, [adaptive, measureScale]);

   // The pan cue (owner decision 2026-12-27, point c): while the drawing pans inline, a soft fade marks the edge
   // that has more — both directions measured, so a drawing scrolled off its start fades on the left too — and one
   // short line under the drawing names the choice. Both disappear when the drawing fits. The fade is a mask on the
   // scroll box itself, so it never intercepts the pan.
   const [pans, setPans] = useState(false);
   useEffect(() => {
      if (!adaptive) return;
      const scroll = containerRef.current?.closest<HTMLElement>('[data-slot="technical-scroll"]');
      if (!scroll) return;
      const update = () => {
         // One threshold for the fade and the line alike (integrator review, point 4): an overflow too small
         // to reach for shows neither.
         const moreRight = scroll.scrollWidth - scroll.clientWidth - scroll.scrollLeft > 4;
         const moreLeft = scroll.scrollLeft > 4;
         const either = scroll.scrollWidth - scroll.clientWidth > 4;
         setPans(either);
         const left = moreLeft ? "transparent, black 28px" : "black, black";
         const right = moreRight ? "black calc(100% - 28px), transparent" : "black, black";
         scroll.style.maskImage = moreLeft || moreRight ? `linear-gradient(to right, ${left}, ${right})` : "";
      };
      update();
      scroll.addEventListener("scroll", update, { passive: true });
      const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
      observer?.observe(scroll);
      // The drawing arrives after this effect runs and the container is a block box that never grows with the
      // overflowing svg, so neither a mount-time measurement nor the container's own resize can carry the cue:
      // the svg's insertion and its own size (zoom changes it) are what re-measure.
      const watchDrawing = () => {
         const svg = containerRef.current?.querySelector("svg");
         if (svg) observer?.observe(svg);
      };
      watchDrawing();
      const mutations = typeof MutationObserver !== "undefined" && containerRef.current
         ? new MutationObserver(() => {
              watchDrawing();
              update();
           })
         : null;
      if (containerRef.current) mutations?.observe(containerRef.current, { childList: true });
      return () => {
         scroll.removeEventListener("scroll", update);
         observer?.disconnect();
         mutations?.disconnect();
         scroll.style.maskImage = "";
      };
   }, [adaptive, error]);

   // Zoom changes are user events, so the label's percentage is set here in the handler: the effect only
   // re-measures against real layout, which is the truth once it exists and the zoom factor before it.
   const applyZoom = (next: number) => {
      setZoom(next);
      setScalePct(Math.round(next * 100));
   };
   const zoomBy = (factor: number) => applyZoom(zoomStep(zoom, factor));
   const resetZoom = () => applyZoom(1);

   useEffect(() => {
      if (theme === null || !near) return;

      let cancelled = false;

      (async () => {
         try {
            const svg = await drawDiagram(diagramId, chart, theme, containerRef.current);
            if (cancelled || !containerRef.current) return;

            // The container's name speaks for the diagram; the drawing is not announced a second time.
            showDiagram(containerRef.current, svg, { natural: false, hidden: catalog });
            if (adaptive) {
               zoomDrawing(containerRef.current, zoomNow.current);
               measureScale();
            }
            setError(null);
         } catch (err) {
            if (cancelled) return;
            // A malformed diagram should not blank the chapter around it.
            console.error("Mermaid render failed:", err);
            setError(err instanceof Error ? err.message : "Diagram failed to render");
         }
      })();

      return () => {
         cancelled = true;
      };
   }, [chart, theme, near, diagramId, adaptive, catalog]);

   const caption = figure?.caption ? (
      <figcaption className="mt-3 text-supporting text-pretty text-muted-foreground">
         {figure.caption}
      </figcaption>
   ) : null;

   if (error) {
      const failed = (
         <div
            {...(catalog ? { role: "img", "aria-label": name } : {})}
            className={`${catalog ? "" : "my-6 "}rounded-lg border border-destructive/40 bg-destructive/5 p-4`}
         >
            <p className="mb-2 text-sm font-semibold text-destructive">
               Diagram failed to render
            </p>
            <pre className="overflow-x-auto text-xs font-mono text-muted-foreground">
               {chart}
            </pre>
         </div>
      );
      return catalog ? (
         <figure className="my-6">
            {failed}
            {caption}
         </figure>
      ) : (
         failed
      );
   }

   if (adaptive) {
      return (
         <figure className="my-6 grid grid-cols-1 overflow-hidden rounded-xl border border-border sm:grid-cols-[minmax(0,1fr)_auto]">
            {/* The header: the figure's number and caption (the number is a CSS counter), then its controls. */}
            <figcaption
               ref={header}
               data-figure-title
               className="flex items-center px-4 pt-3 pb-1 text-supporting font-semibold text-pretty sm:border-b sm:border-border sm:py-2"
            >
               {figure?.diagramName}
            </figcaption>
            <DiagramExpand
               controls={
                  <div role="group" aria-label="Zoom" className="flex items-center gap-1">
                     <Button variant="outline" size="sm" className={CONTROL} onClick={() => zoomBy(0.8)} aria-disabled={zoom <= MIN_ZOOM} aria-label="Zoom out">−</Button>
                     <span className="min-w-12 text-center text-supporting tabular-nums" aria-live="polite">{scalePct}%</span>
                     <Button variant="outline" size="sm" className={CONTROL} onClick={() => zoomBy(1.25)} aria-disabled={zoom >= MAX_ZOOM} aria-label="Zoom in">+</Button>
                     <Button variant="outline" size="sm" className={CONTROL} onClick={() => resetZoom()}>Reset</Button>
                  </div>
               }
               name={name}
               caption={figure?.caption}
               captionId={figure?.caption ? captionId : undefined}
               draw={drawExpanded}
               renderId={diagramId}
            />
            <div className="min-w-0 bg-surface/60 p-3 sm:col-span-2">
               <TechnicalScroll
                  // The figure and what to do (FE-3 §8.2), never the diagram's long text alternative.
                  label={`${number ? `Figure ${number}` : "Figure"}, ${zoom > 1 ? "zoomed, " : ""}scroll to pan`}
                  onScrollsChange={numberFigure}
                  className="rounded-lg data-[scrolls=true]:border data-[scrolls=true]:border-border data-[scrolls=true]:p-4"
               >
                  <div ref={containerRef} role="img" aria-label={name} className="[&_svg]:mx-auto [&_svg]:block [&_svg]:h-auto" />
               </TechnicalScroll>
               {pans ? (
                  <p data-pan-cue="" className="m-0 mt-2 text-supporting text-muted-foreground">
                     Scroll sideways, or enlarge to see all of it.
                  </p>
               ) : null}
               {/* FE-3L §6.5: a longer caption sentence goes under the figure, never squeezed beside the controls. */}
               {figure?.caption ? (
                  <p id={captionId} className="m-0 mt-3 text-supporting text-pretty text-muted-foreground">
                     {figure.caption}
                  </p>
               ) : null}
            </div>
         </figure>
      );
   }

   if (catalog) {
      return (
         <figure className="my-6">
            <div
               ref={containerRef}
               role="img"
               aria-label={name}
               className="flex justify-center overflow-x-auto rounded-lg border border-border bg-card/40 p-4 [&_svg]:max-w-full [&_svg]:h-auto"
            />
            {caption}
         </figure>
      );
   }

   return (
      <div
         ref={containerRef}
         role="img"
         aria-label="Architecture diagram"
         className="my-6 flex justify-center overflow-x-auto rounded-lg border border-border bg-card/40 p-4 [&_svg]:max-w-full [&_svg]:h-auto"
      />
   );
}

export default Mermaid;
