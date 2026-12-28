import { describe, expect, it } from "vitest";
import { readTransition, subscribeTransition, transitionDone, transitionStarted } from "@/lib/navigation/transitionStore";

describe("the transition store (MO-1 v1.1 §6)", () => {
   it("remembers the newest start with a rising generation", () => {
      transitionStarted("/tracks", "push");
      const first = readTransition();
      expect(first?.url).toBe("/tracks");
      expect(first?.type).toBe("push");
      transitionStarted("/practice", "traverse");
      const second = readTransition();
      expect(second?.url).toBe("/practice");
      expect(second?.type).toBe("traverse");
      expect(second!.seq).toBeGreaterThan(first!.seq);
   });

   it("notifies subscribers on a start and on done", () => {
      let calls = 0;
      const unsubscribe = subscribeTransition(() => {
         calls += 1;
      });
      transitionStarted("/x", "push");
      transitionDone();
      unsubscribe();
      expect(calls).toBe(2);
      expect(readTransition()).toBeNull();
   });

   it("done without a pending start is a no-op", () => {
      transitionDone();
      transitionDone();
      expect(readTransition()).toBeNull();
   });
});
