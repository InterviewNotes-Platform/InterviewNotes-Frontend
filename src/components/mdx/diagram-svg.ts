/** Mermaid sets `width: 100%; max-width: <natural>`; pinning the natural width keeps text at its drawn size. */
export function pinNaturalSize(container: HTMLElement) {
   const svg = container.querySelector("svg");
   const width = Number(svg?.getAttribute("viewBox")?.trim().split(/[\s,]+/)[2]);
   if (!svg || !(width > 0)) return;
   svg.style.width = `${width}px`;
   svg.style.maxWidth = "none";
}

/** Puts a drawn diagram into its container; `natural` pins its drawn size, `hidden` leaves it to the container's name. */
export function showDiagram(container: HTMLElement, svg: string, { natural, hidden }: { natural: boolean; hidden: boolean }) {
   container.innerHTML = svg;
   if (natural) pinNaturalSize(container);
   if (hidden) container.querySelector("svg")?.setAttribute("aria-hidden", "true");
}

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 4;
export const zoomStep = (zoom: number, factor: number, floor: number = MIN_ZOOM) => Math.min(MAX_ZOOM, Math.max(floor, Math.round(zoom * factor * 100) / 100));

/** The zoom that fits a drawing of `natural` size inside `available`: never above 1 — a drawing that already
    fits opens at its drawn size. The floor of 0.02 keeps the fit finite for very wide drawings. */
export function fitZoom(naturalWidth: number, naturalHeight: number, availableWidth: number, availableHeight: number): number {
   if (!(naturalWidth > 0) || !(naturalHeight > 0) || !(availableWidth > 0) || !(availableHeight > 0)) return 1;
   return Math.max(0.02, Math.min(1, Math.floor(Math.min(availableWidth / naturalWidth, availableHeight / naturalHeight) * 100) / 100));
}

/** Viewport height kept free at zoom 1 for the site header, the docked Lesson outline, the frame's padding and the zoom controls. */
export const FIT_HEIGHT_RESERVE = "16rem";
/** Smallest fitted height, so a very short viewport still draws the diagram rather than collapsing it. */
export const FIT_HEIGHT_FLOOR = "10rem";

/** Mermaid draws at 16 px; FE-3L §6.5 keeps labels at 11 px or larger at zoom 1, so the fit never scales below this. */
export const LABEL_MIN_SCALE = 11 / 16;

/**
 * Zoom 1 fits the whole drawing inside its column and the usable viewport height (never larger than drawn, aspect
 * ratio kept), except that the fit never shrinks labels below 11 px (FE-3L §6.5): a wide diagram renders at the floor
 * scale instead and pans natively in its scroll container. Other zooms scale that fit, so a deliberate zoom out may
 * go below 11 px — the floor governs the 100 % rendering only.
 */
export function zoomDrawing(container: HTMLElement | null, zoom: number) {
   const svg = container?.querySelector("svg");
   const [, , width, height] = (svg?.getAttribute("viewBox") ?? "").trim().split(/[\s,]+/).map(Number);
   if (!svg || !(width > 0)) return;
   const floor = width * LABEL_MIN_SCALE * zoom;
   const heightCap =
      height > 0
         ? `calc(max(${FIT_HEIGHT_FLOOR}, 100svh - ${FIT_HEIGHT_RESERVE}) * ${+((width / height) * zoom).toFixed(4)})`
         : `${width * zoom}px`;
   svg.style.width = `max(${+floor.toFixed(2)}px, min(${zoom * 100}%, ${width * zoom}px, ${heightCap}))`;
   svg.style.maxWidth = "none";
}

/** The scale the drawing actually rendered at: drawn pixels over natural viewBox width, null before layout. */
export function renderedScale(container: HTMLElement | null): number | null {
   const svg = container?.querySelector("svg");
   const width = Number(svg?.getAttribute("viewBox")?.trim().split(/[\s,]+/)[2]);
   if (!svg || !(width > 0)) return null;
   const drawn = svg.getBoundingClientRect().width;
   return drawn > 0 ? drawn / width : null;
}
