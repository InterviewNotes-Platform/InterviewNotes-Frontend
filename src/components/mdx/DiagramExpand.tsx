"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { inertPage } from "@/lib/inertPage";
import { usePhoneFullscreen } from "@/lib/phoneFullscreen";
import { cn } from "@/lib/utils";
import { fitZoom, showDiagram, zoomStep } from "./diagram-svg";
import { viewerReturn } from "./diagramLoad";

interface DiagramExpandProps {
   /** Inline controls shown in the same header row, before Expand. */
   controls?: ReactNode;
   /** Accessible name of the diagram: text alternative, else caption, else "Diagram". */
   name: string;
   caption?: string;
   /** Id of the visible caption, so the button is described by it. */
   captionId?: string;
   /** Draws the diagram under the given Mermaid render id and returns its SVG. Changes when the theme does. */
   draw: (id: string) => Promise<string>;
   /** Id of the inline diagram's render, so the dialog's own id can never collide with it. */
   renderId: string;
}

/** Zoom resizes the vector drawing itself (no bitmap, no scale transform); the region's own scroll is the pan. */
function sizeDrawing(container: HTMLElement | null, zoom: number) {
   const svg = container?.querySelector("svg");
   const width = Number(svg?.getAttribute("data-natural-width") || svg?.viewBox.baseVal?.width || 0);
   if (!svg || !width) return;
   svg.setAttribute("data-natural-width", String(width));
   svg.style.width = `${width * zoom}px`;
   svg.style.maxWidth = "none";
   svg.style.height = "auto";
}

/** The largest outer size the dialog may have, in unrotated layout units: the whole window for the phone
    full-screen modes — where the sideways rotation paints, in a portrait window, its width IS the window's
    height and the sides swap — and the window minus the centering margin (max-w/max-h of 100% − 2rem) for
    the centered dialog. */
function outerSpace(rotateMode: "none" | "real" | "sideways"): { width: number; height: number } {
   // Swap the sides only where the rotation really paints: the sideways layout turns the content only in a
   // portrait window (its own media query drops the turn in landscape) — a phone turned while the view is
   // open re-measures to the window as it is, exactly as FlowDiagram does it. Every other full-screen case
   // is the window as it is.
   if (rotateMode === "sideways" && window.matchMedia("(orientation: portrait)").matches) return { width: window.innerHeight, height: window.innerWidth };
   if (rotateMode !== "none") return { width: window.innerWidth, height: window.innerHeight };
   return { width: window.innerWidth - 32, height: window.innerHeight - 32 };
}

/* The drawing wrapper's own padding (p-4, both sides). Measured frame + this padding is what the fit subtracts. */
const DRAWING_PADDING = 32;

/** The fitted zoom, measured never assumed (integrator review): the largest outer size the dialog may have,
    minus the frame's own chrome — dialog.offsetWidth − region.clientWidth, which the paddings, borders, gaps,
    title and zoom rows make up exactly, constant whatever size the drawing has — minus the drawing's own
    padding. Layout sizes throughout, so the sideways rotation changes nothing. A wrapping caption is part of
    the measured chrome at the moment of measurement. */
function measuredFit(dialog: HTMLElement, region: HTMLElement, natural: { width: number; height: number }, rotateMode: "none" | "real" | "sideways"): number {
   const space = outerSpace(rotateMode);
   const frameWidth = dialog.offsetWidth - region.clientWidth;
   const frameHeight = dialog.offsetHeight - region.clientHeight;
   return fitZoom(natural.width, natural.height, space.width - frameWidth - DRAWING_PADDING, space.height - frameHeight - DRAWING_PADDING);
}

function naturalSize(container: HTMLElement | null): { width: number; height: number } {
   const svg = container?.querySelector("svg");
   const [, , width, height] = (svg?.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
   return { width: width || 0, height: height || 0 };
}

/**
 * S-DGM-6 / S-DGM-7, revised by the owner decision of 2026-12-27: an "Expand diagram" button in the figure header on
 * every reading-mode diagram, and the view it opens. The view opens FITTED — the whole drawing inside the window's
 * width and height, even where the fit takes labels below the inline 11 px floor; plus and pinch zoom in to read, and
 * the zoom floor follows the fit so the way back always exists. On a phone the view goes full screen and sideways,
 * sharing the flow diagrams' rule and code: the orientation lock where the browser grants it, the sideways rotation
 * inside the upright window where it does not. Focus trap, Escape, backdrop, scroll lock and focus return are Radix's;
 * the page behind is inert for as long as the view is open.
 */
export function DiagramExpand({ controls, name, caption, captionId, draw, renderId }: DiagramExpandProps) {
   const [open, setOpen] = useState(false);
   const [zoom, setZoom] = useState(1);
   // The fitted opening zoom: the user's zoom-out floor, so the fit is always reachable again (order point a).
   const fit = useRef(1);
   const drag = useRef<{ x: number; y: number } | null>(null);
   const pinch = useRef<{ distance: number; zoom: number } | null>(null);
   const region = useRef<HTMLDivElement>(null);
   const diagram = useRef<HTMLDivElement>(null);
   const trigger = useRef<HTMLButtonElement>(null);
   const releasePage = useRef<() => void>(undefined);
   // Taken before the dialog's own layers are in the document, so they are never part of the page. Released
   // before Radix returns focus to the button, and if the diagram unmounts (navigation) while the dialog is open.
   function changeOpen(next: boolean) {
      releasePage.current?.();
      releasePage.current = next ? inertPage() : undefined;
      setOpen(next);
   }

   // The hook watches `open` and ends the phone state itself when the view closes — the close path never
   // calls back into it. Back closes the view through the handler.
   const phone = usePhoneFullscreen(open, () => changeOpen(false));

   const zoomNow = useRef(1);
   useEffect(() => {
      zoomNow.current = zoom;
      sizeDrawing(diagram.current, zoom);
   }, [zoom, open]);
   const zoomBy = (factor: number) => setZoom((current) => zoomStep(current, factor, Math.min(fit.current, 0.5)));
   const zoomTo = (next: number) => setZoom(zoomStep(next, 1, Math.min(fit.current, 0.5)));
   useEffect(() => () => releasePage.current?.(), []);

   // The dialog copy is its own Mermaid render, so none of its generated ids repeat the inline diagram's.
   const expandedId = `${renderId}-expanded`;

   // The fitted opening (owner decision 2026-12-27): once the drawing exists, measure it and the region and open
   // at the zoom that fits both window dimensions. Re-measured when the window changes shape — a rotation, the
   // sideways layout landing — but never once the reader has zoomed themselves: their reading size wins.
   useEffect(() => {
      if (!open) return;
      let cancelled = false;
      draw(expandedId)
         .then((svg) => {
            if (cancelled || !diagram.current) return;
            showDiagram(diagram.current, svg, { natural: true, hidden: true });
            const measure = () => {
               if (!diagram.current || !region.current) return;
               const dialog = region.current.closest<HTMLElement>("[data-diagram-expand]");
               if (!dialog) return;
               const natural = naturalSize(diagram.current);
               // Up to four passes over consecutive frames: a caption that wraps narrower at the new width is
               // part of the next pass's measured chrome, so the fit converges instead of assuming (point 1).
               let passes = 0;
               const pass = () => {
                  if (!diagram.current || !region.current || cancelled) return;
                  const fitted = measuredFit(dialog, region.current, naturalSize(diagram.current), phone.rotateMode);
                  const settled = Math.abs(fitted - fit.current) < 0.005;
                  fit.current = fitted;
                  zoomNow.current = fitted;
                  setZoom(fitted);
                  sizeDrawing(diagram.current, fitted);
                  passes += 1;
                  if (!settled && passes < 4) window.requestAnimationFrame(pass);
               };
               window.requestAnimationFrame(pass);
            };
            window.requestAnimationFrame(measure);
         })
         .catch((err) => console.error("Mermaid render failed:", err));
      return () => {
         cancelled = true;
      };
   }, [open, draw, expandedId, phone.rotateMode]);

   useEffect(() => {
      if (!open) return;
      const onResize = () => {
         if (!diagram.current) return;
         const natural = naturalSize(diagram.current);
         const dialog = region.current?.closest<HTMLElement>("[data-diagram-expand]");
         if (!dialog || !region.current) return;
         // The zoom follows the re-fit only while the reader has not zoomed away from it — their reading
         // size wins — but the fit itself is re-measured either way: it is a fact about the window, so
         // reset and the zoom-out floor never answer with a size the window no longer has.
         const zoomedAway = Math.abs(zoomNow.current - fit.current) > 0.005;
         const fitted = measuredFit(dialog, region.current, natural, phone.rotateMode);
         // Rounding down can lose a percent per event — a change too small to see is not re-fitted.
         if (Math.abs(fitted - fit.current) < 0.005) return;
         fit.current = fitted;
         if (!zoomedAway) {
            zoomNow.current = fitted;
            setZoom(fitted);
         }
      };
      window.addEventListener("resize", onResize);
      return () => window.removeEventListener("resize", onResize);
   }, [open, phone.rotateMode]);

   const sideways = phone.rotateMode === "sideways";

   return (
      <Dialog.Root open={open} onOpenChange={changeOpen}>
         <div className="flex flex-wrap items-center gap-1 px-3 py-2 sm:justify-end sm:border-b sm:border-border">
            {controls}
            <Dialog.Trigger asChild>
               <Button
                  ref={trigger}
                  variant="outline"
                  size="sm"
                  className="h-11 min-w-11 lg:h-9 lg:min-w-9"
                  aria-label="Expand diagram"
                  aria-describedby={captionId}
                  onClick={() => phone.openFullscreen()}
               >
                  {/* A CSS mask, so the drawing stays the figure's only svg. */}
                  <span aria-hidden="true" className="expand-icon" />
               </Button>
            </Dialog.Trigger>
         </div>
         <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content
               aria-describedby={undefined}
               onCloseAutoFocus={(event) => {
                  const back = trigger.current && viewerReturn.get(trigger.current);
                  if (trigger.current) viewerReturn.delete(trigger.current);
                  if (!back?.isConnected) return;
                  event.preventDefault();
                  back.focus({ preventScroll: true });
               }}
               onOpenAutoFocus={(event) => {
                  event.preventDefault();
                  region.current?.focus();
               }}
               data-diagram-expand=""
               data-sideways={sideways ? "" : undefined}
               className={cn(
                  "bg-background fixed z-50 flex flex-col gap-3 rounded-lg border p-4 shadow-lg",
                  phone.rotateMode !== "none" && "gap-2 p-2",
                  // Phones (the rotation modes) take the whole window; larger windows keep the centered dialog.
                  phone.rotateMode === "none"
                     ? "top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-max max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2"
                     : "inset-0 h-dvh w-dvw max-h-none max-w-none rounded-none border-0",
                  sideways && "diagram-expand-sideways",
               )}
            >
               {/* Phone full screen (design review, item 2): one compact row — the caption on one line,
                   ellipsized, its full text the dialog's accessible name, then the zoom and Close in the
                   same row, every control at least 44 px. The centered dialog keeps the two-row layout. */}
               {phone.rotateMode === "none" ? (
                  <>
                     <div className="flex items-start justify-between gap-4">
                        <Dialog.Title className="text-foreground text-supporting font-semibold text-pretty">{caption ?? "Diagram"}</Dialog.Title>
                        <Dialog.Close asChild>
                           <Button variant="outline" size="sm" className="shrink-0 min-h-11">
                              Close
                           </Button>
                        </Dialog.Close>
                     </div>
                     <p id={`${renderId}-keys`} className="sr-only">Arrow keys pan; plus and minus zoom; 0 returns to the fitted size.</p>
                     <div role="group" aria-label="Zoom" className="flex items-center justify-end gap-2">
                        <Button variant="outline" className="min-h-11 min-w-11" onClick={() => zoomBy(0.8)} aria-label="Zoom out">−</Button>
                        <span className="min-w-14 text-center text-supporting tabular-nums" aria-live="polite">{Math.round(zoom * 100)}%</span>
                        <Button variant="outline" className="min-h-11 min-w-11" onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</Button>
                     </div>
                  </>
               ) : (
                  <>
                     <Dialog.Title className="sr-only">{caption ?? "Diagram"}</Dialog.Title>
                     <p id={`${renderId}-keys`} className="sr-only">Arrow keys pan; plus and minus zoom; 0 returns to the fitted size.</p>
                     <div className="flex items-center gap-1">
                        <p aria-hidden="true" className="m-0 min-w-0 flex-1 truncate text-supporting font-semibold">{caption ?? "Diagram"}</p>
                        <div role="group" aria-label="Zoom" className="flex shrink-0 items-center gap-1">
                           <Button variant="outline" className="min-h-11 min-w-11 px-0" onClick={() => zoomBy(0.8)} aria-label="Zoom out">−</Button>
                           <span className="min-w-12 text-center text-supporting tabular-nums" aria-live="polite">{Math.round(zoom * 100)}%</span>
                           <Button variant="outline" className="min-h-11 min-w-11 px-0" onClick={() => zoomBy(1.25)} aria-label="Zoom in">+</Button>
                        </div>
                        <Dialog.Close asChild>
                           <Button variant="outline" size="sm" className="min-h-11 shrink-0">
                              Close
                           </Button>
                        </Dialog.Close>
                     </div>
                  </>
               )}
               <div ref={region} role="region" aria-label={name} aria-describedby={`${renderId}-keys`} tabIndex={0}
                  onKeyDown={(event) => {
                     if (event.key === "+" || event.key === "=") zoomBy(1.25);
                     else if (event.key === "-") zoomBy(0.8);
                     else if (event.key === "0") zoomTo(fit.current);
                     else return;
                     event.preventDefault();
                  }}
                  onWheel={(event) => {
                     if (!event.ctrlKey) return;
                     event.preventDefault();
                     zoomBy(event.deltaY < 0 ? 1.1 : 0.9);
                  }}
                  onDoubleClick={() => zoomBy(1.5)}
                  onPointerDown={(event) => {
                     if (event.pointerType === "mouse") drag.current = { x: event.clientX, y: event.clientY };
                  }}
                  onPointerMove={(event) => {
                     const start = drag.current;
                     if (!start || !region.current) return;
                     region.current.scrollBy(start.x - event.clientX, start.y - event.clientY);
                     drag.current = { x: event.clientX, y: event.clientY };
                  }}
                  onPointerUp={() => (drag.current = null)}
                  onPointerLeave={() => (drag.current = null)}
                  onTouchMove={(event) => {
                     // Pinch zooms the drawing itself (order point a): two fingers' distance ratio scales
                     // the zoom they started from; one finger keeps the region's native pan.
                     if (event.touches.length !== 2 || !region.current) return;
                     const [a, b] = [event.touches[0], event.touches[1]];
                     const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
                     if (!pinch.current) {
                        pinch.current = { distance, zoom: zoomNow.current };
                        return;
                     }
                     if (pinch.current.distance > 0) zoomTo(pinch.current.zoom * (distance / pinch.current.distance));
                     event.preventDefault();
                  }}
                  onTouchEnd={(event) => {
                     if (event.touches.length < 2) pinch.current = null;
                  }}
                  style={{ touchAction: "pan-x pan-y" }}
                  className="min-h-0 min-w-0 flex-1 cursor-grab overflow-auto rounded-md border active:cursor-grabbing">
                  <div ref={diagram} role="img" aria-label={name} className="w-max p-4" />
               </div>
            </Dialog.Content>
         </Dialog.Portal>
      </Dialog.Root>
   );
}
