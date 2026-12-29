import { describe, expect, it } from "vitest";
import { LABEL_MIN_SCALE, zoomDrawing } from "./diagram-svg";

const drawing = (viewBox: string) => {
   const container = document.createElement("div");
   container.innerHTML = `<svg viewBox="${viewBox}"><g/></svg>`;
   return { container, svg: container.querySelector("svg")! };
};

describe("zoomDrawing", () => {
   it("keeps the height cap inside the fit so a tall drawing fits the usable viewport, keeping the aspect ratio", () => {
      const { container, svg } = drawing("0 0 400 1600");
      zoomDrawing(container, 1);
      // The height cap is one term of the fit: aspect ratio 400/1600 = 0.25 against the usable viewport height.
      expect(svg.style.width).toContain("0.25");
      expect(svg.style.width).toContain("100svh");
      expect(svg.style.width).toContain("100%");
   });

   it("scales the height cap with zoom so a deliberate zoom-in grows past one screen", () => {
      const { container, svg } = drawing("0 0 400 1600");
      zoomDrawing(container, 2);
      expect(svg.style.width).toContain("200%");
      expect(svg.style.width).toContain("0.5");
   });

   it("never scales a wide drawing below the 11 px label floor at zoom 1 (FE-3L §6.5)", () => {
      const { container, svg } = drawing("0 0 400 160");
      zoomDrawing(container, 1);
      expect(svg.style.width).toContain(`max(${+(400 * LABEL_MIN_SCALE).toFixed(2)}px`);
   });

   it("scales the floor with zoom, so a deliberate zoom out may go below 11 px by the reader's own choice", () => {
      const { container, svg } = drawing("0 0 400 160");
      zoomDrawing(container, 0.5);
      expect(svg.style.width).toContain(`max(${+(400 * LABEL_MIN_SCALE * 0.5).toFixed(2)}px`);
   });

   it("caps the fit at the natural size times zoom, so a small drawing is never stretched", () => {
      const { container, svg } = drawing("0 0 400 160");
      zoomDrawing(container, 1);
      expect(svg.style.width).toContain("400px");
   });

   it("keeps a width fit when the drawing has no height", () => {
      const { container, svg } = drawing("0 0 400 0");
      zoomDrawing(container, 1);
      expect(svg.style.width).toContain("400px");
   });
});

import { fitZoom, zoomStep } from "./diagram-svg";

describe("the fitted enlarge (owner decision 2026-12-27)", () => {
   it("fitZoom fits the whole drawing inside the window, never above 1", () => {
      // A 3,000 px drawing in a 390 px phone window fits far below the inline floor — exactly the case the
      // lowered minimum exists for.
      expect(fitZoom(3000, 1000, 350, 500)).toBeCloseTo(0.11, 2);
      // Height binds when the drawing is tall.
      expect(fitZoom(1000, 2000, 800, 500)).toBeCloseTo(0.25, 2);
      // A drawing that already fits opens at its drawn size, never enlarged.
      expect(fitZoom(400, 300, 800, 600)).toBe(1);
      // Degenerate measurements keep the drawn size rather than collapsing the drawing.
      expect(fitZoom(0, 300, 800, 600)).toBe(1);
      expect(fitZoom(400, 300, 0, 600)).toBe(1);
   });

   it("the zoom floor follows the fit, so the way back always exists", () => {
      // Below the inline 0.5 floor, zooming out stops at the fit itself rather than stranding the reader above it.
      expect(zoomStep(0.2, 0.8, 0.11)).toBe(0.16);
      expect(zoomStep(0.11, 0.8, 0.11)).toBe(0.11);
      // The default floor is unchanged for the inline zoom.
      expect(zoomStep(0.5, 0.8)).toBe(0.5);
   });
});
