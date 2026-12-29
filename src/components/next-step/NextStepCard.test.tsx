import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { NextStepCard, QuietRow } from "./NextStepCard";

// The launch-layout card, pinned at the render: content height (never the fixed reservation), the dotted
// kicker and the meter rail exactly where the model wears a Track, the skeleton shaped like the standard card.
describe("the next-step card's launch layout", () => {
   const model = {
      title: "The lesson",
      kicker: "Main Track · Lesson 2",
      trackSlug: "genai-system-design",
      meter: { read: 1, total: 3 },
      primary: { label: "Continue reading", href: "/lessons/two" },
   };

   it("a loaded card wears its Track: the family record, the dotted kicker, the meter rail with its fill", () => {
      const { container } = render(<NextStepCard state={{ status: "ready", model }} areaLabel="test" />);
      const card = container.querySelector("[data-next-step-card]")!;
      expect(card.getAttribute("data-track")).toBe("violet");
      expect(card.hasAttribute("data-track-card")).toBe(true);
      const kicker = container.querySelector("[data-card-kicker]")!;
      expect(kicker.textContent).toContain("Main Track · Lesson 2");
      expect(kicker.querySelector("span[aria-hidden]")).not.toBeNull();
      const meter = container.querySelector("[data-card-meter]")!;
      expect(meter.textContent).toContain("1 of 3 read");
      // The fill is one full-width bar scaled to the fraction (the site-wide motion rules); 1 of 3 reads as a third.
      const fill = meter.querySelector("[data-progress-fill]") as HTMLElement;
      expect(fill.style.transform).toBe(`scaleX(${1 / 3})`);
   });

   it("a card without a Track wears no colour, no dot, no rail — and the detail stands where the meter would", () => {
      const { container } = render(<NextStepCard state={{ status: "ready", model: { title: "A problem", detail: "Stage 2 of 5", primary: { label: "Open", href: "/problems/x" } } }} areaLabel="test" />);
      const card = container.querySelector("[data-next-step-card]")!;
      expect(card.getAttribute("data-track")).toBeNull();
      expect(container.querySelector("[data-card-kicker]")).toBeNull();
      expect(container.querySelector("[data-card-meter]")).toBeNull();
      expect(container.textContent).toContain("Stage 2 of 5");
   });

   it("a plain kicker renders without the dot where no Track answers for it", () => {
      const { container } = render(<NextStepCard state={{ status: "ready", model: { title: "Plan item", kicker: "From today's plan", detail: "About 30 minutes", primary: { label: "Open", href: "/x" } } }} areaLabel="test" />);
      const kicker = container.querySelector("[data-card-kicker]")!;
      expect(kicker.textContent).toBe("From today's plan");
      expect(kicker.querySelector("span[aria-hidden]")).toBeNull();
   });

   it("never the fixed height and never bottom-pinned buttons: the card is as tall as its content", () => {
      const { container } = render(<NextStepCard state={{ status: "ready", model }} areaLabel="test" />);
      const card = container.querySelector("[data-next-step-card]")!;
      expect(card.className).not.toContain("h-[22rem]");
      expect(card.className).not.toContain("md:h-[15rem]");
      expect(container.querySelector(".mt-auto")).toBeNull();
   });

   it("the skeleton is shaped like the standard card at its own fixed height", () => {
      const { container } = render(<NextStepCard state={{ status: "loading" }} areaLabel="test" />);
      const skeleton = container.querySelector("[role='status']")!;
      expect(skeleton.className).toContain("h-[13.5rem]");
      expect(skeleton.className).toContain("md:h-48");
      expect(skeleton.querySelectorAll(".animate-pulse").length).toBe(4);
   });

   it("a Track's quiet row wears the ten-pixel dot; any other row never does", () => {
      const { container } = render(
         <ul>
            <QuietRow title="Main Track" detail="Started · 1 of 3 read" action={{ label: "Open", href: "/tracks/main" }} trackSlug="llm-inference-and-serving" />
            <QuietRow title="All Tracks" detail="Every published Track, in order." action={{ label: "See all", href: "/tracks/all" }} />
         </ul>
      );
      const rows = container.querySelectorAll("[data-quiet-row]");
      expect(rows[0].getAttribute("data-track")).toBe("teal");
      expect(rows[0].querySelector("span[aria-hidden]")).not.toBeNull();
      expect(rows[1].getAttribute("data-track")).toBeNull();
      expect(rows[1].querySelector("span[aria-hidden]")).toBeNull();
   });
});
