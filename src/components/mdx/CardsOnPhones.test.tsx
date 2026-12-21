import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CardsOnPhones, readTableShape } from "./CardsOnPhones";

function sampleTable() {
   return (
      <CardsOnPhones>
         <caption>Latency budget</caption>
         <thead>
            <tr>
               <th>Phase</th>
               <th>Time</th>
               <th>Notes</th>
            </tr>
         </thead>
         <tbody>
            <tr>
               <td>Prefill</td>
               <td>120 ms</td>
               <td>
                  scales with <code>input tokens</code>
               </td>
            </tr>
            <tr>
               <td>Decode</td>
               <td>340 ms</td>
               <td>per output token</td>
            </tr>
         </tbody>
      </CardsOnPhones>
   );
}

describe("CardsOnPhones (FE-3L §5.6)", () => {
   it("reads the table shape: caption, headers and rows", () => {
      const shape = readTableShape([
         <caption key="c">C</caption>,
         <thead key="h"><tr><th>A</th><th>B</th></tr></thead>,
         <tbody key="b"><tr><td>a1</td><td>b1</td></tr></tbody>,
      ]);
      expect(shape?.headers).toHaveLength(2);
      expect(shape?.rows).toHaveLength(1);
   });

   it("renders the cards list named by the table caption", () => {
      render(sampleTable());
      expect(screen.getByRole("list", { name: "Latency budget" })).toBeInTheDocument();
   });

   it("makes the first column the card title and labels every other value with its column header", () => {
      render(sampleTable());
      const list = screen.getByRole("list", { name: "Latency budget" });
      expect(list.textContent).toContain("Prefill");
      expect(list.textContent).toContain("Time");
      expect(list.textContent).toContain("120 ms");
      expect(list.textContent).toContain("Notes");
      // label above value: the dt precedes the dd in the text flow
      expect(list.textContent!.indexOf("Time")).toBeLessThan(list.textContent!.indexOf("120 ms"));
   });

   it("keeps inline markdown (code) inside card values", () => {
      render(sampleTable());
      const list = screen.getByRole("list", { name: "Latency budget" });
      expect(list.querySelector("code")?.textContent).toBe("input tokens");
   });

   it("exposes exactly one form per size class through display classes, never both", () => {
      const { container } = render(sampleTable());
      const desktopWrap = container.querySelector(".hidden.min-\\[640px\\]\\:block");
      const cards = screen.getByRole("list", { name: "Latency budget" });
      expect(desktopWrap).not.toBeNull();
      expect(cards.className).toContain("min-[640px]:hidden");
   });

   it("falls back to the plain table at every width when the table is not shaped", () => {
      const { container } = render(
         <CardsOnPhones>
            <tbody>
               <tr><td>only</td></tr>
            </tbody>
         </CardsOnPhones>,
      );
      expect(container.querySelector("table")).not.toBeNull();
      expect(screen.queryByRole("list")).toBeNull();
   });
});
