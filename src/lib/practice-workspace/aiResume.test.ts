import { afterEach, describe, expect, it } from "vitest";
import { clearAiResume, readAiResume, writeAiResume } from "./aiResume";

const original = Object.getOwnPropertyDescriptor(window, "sessionStorage");

afterEach(() => {
   if (original) Object.defineProperty(window, "sessionStorage", original);
});

describe("AI resume storage", () => {
   it("falls back to empty state when the browser blocks session storage", () => {
      Object.defineProperty(window, "sessionStorage", {
         configurable: true,
         get() {
            throw new DOMException("blocked", "SecurityError");
         },
      });

      expect(readAiResume("ada", "attempt")).toEqual({ drafts: {}, operations: {} });
      expect(() => writeAiResume("ada", "attempt", { drafts: { frame: "draft" }, operations: {} })).not.toThrow();
      expect(() => clearAiResume("ada")).not.toThrow();
   });
});
