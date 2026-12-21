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
