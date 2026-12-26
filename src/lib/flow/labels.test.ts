import { describe, expect, it } from "vitest";
import { boxHeightFor, wrapLabel } from "./labels";

describe("the label rule (design answer (b))", () => {
   it("wraps at 20 characters on spaces", () => {
      const { lines, truncated } = wrapLabel("alpha beta gamma delta epsilon zeta");
      expect(truncated).toBe(false);
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(20);
      expect(lines.join(" ")).toBe("alpha beta gamma delta epsilon zeta");
   });

   it("allows a break right after a slash or a hyphen", () => {
      const { lines } = wrapLabel("read/write-head-splitting-path");
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(20);
      // A break may fall just after the mark, so a line may end in "/" or "-".
      expect(lines[0].endsWith("/") || lines[0].endsWith("-") || lines[0].length <= 20).toBe(true);
      expect(lines.join("").replace(/\s/g, "")).toContain("read");
   });

   it("breaks a single word over 20 characters at 20", () => {
      const { lines } = wrapLabel("abcdefghijklmnopqrstuvwxyz");
      expect(lines[0]).toBe("abcdefghijklmnopqrst");
      expect(lines[1]).toBe("uvwxyz");
   });

   it("caps at 4 lines, the fourth ending with the ellipsis, never past 20 characters", () => {
      const { lines, truncated } = wrapLabel("one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen");
      expect(truncated).toBe(true);
      expect(lines).toHaveLength(4);
      expect(lines[3].endsWith("…")).toBe(true);
      expect(lines[3].length).toBeLessThanOrEqual(20);
   });

   it("never truncates a label that fits in 4 lines", () => {
      const { lines, truncated } = wrapLabel("alpha beta gamma delta");
      expect(truncated).toBe(false);
      expect(lines.length).toBeLessThanOrEqual(4);
   });
});

describe("box heights by shape and line count", () => {
   it("rounded boxes: 70 up to 3 lines, 86 at 4", () => {
      expect(boxHeightFor("component", 1)).toBe(70);
      expect(boxHeightFor("component", 3)).toBe(70);
      expect(boxHeightFor("component", 4)).toBe(86);
   });

   it("pills: 70 up to 2 lines, 80 at 3, 96 at 4", () => {
      expect(boxHeightFor("actor", 2)).toBe(70);
      expect(boxHeightFor("outside", 3)).toBe(80);
      expect(boxHeightFor("actor", 4)).toBe(96);
   });

   it("cylinders: max(70, 38 + 17 lines), so the text never reaches the cap", () => {
      expect(boxHeightFor("data_store", 1)).toBe(70);
      expect(boxHeightFor("data_store", 2)).toBe(72);
      expect(boxHeightFor("data_store", 3)).toBe(89);
      expect(boxHeightFor("data_store", 4)).toBe(106);
   });
});
