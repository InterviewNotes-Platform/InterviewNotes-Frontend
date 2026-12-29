import { beforeEach, describe, expect, it } from "vitest";
import { markPracticed, PRACTICED_STORAGE_KEY, syncPracticedAttribute, unmarkPracticed } from "./practiced";

// MO-1 v1.1 §4: the flag writers never touch the html record — only the pre-paint script and the mount sync
// may, so the view never changes while Practice is on screen.
beforeEach(() => {
   window.localStorage.clear();
   delete document.documentElement.dataset.practiced;
});

describe("the practiced record's writers", () => {
   it("markPracticed writes the flag alone, never the record", () => {
      markPracticed();
      expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1");
      expect(document.documentElement.dataset.practiced).toBeUndefined();
   });

   it("unmarkPracticed removes the flag alone, never the record", () => {
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      document.documentElement.dataset.practiced = "";
      unmarkPracticed();
      expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBeNull();
      expect(document.documentElement.dataset.practiced).toBeDefined();
   });

   it("the mount sync sets the record from the flag and removes it without one", () => {
      syncPracticedAttribute();
      expect(document.documentElement.dataset.practiced).toBeUndefined();
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      syncPracticedAttribute();
      expect(document.documentElement.dataset.practiced).toBeDefined();
      window.localStorage.removeItem(PRACTICED_STORAGE_KEY);
      syncPracticedAttribute();
      expect(document.documentElement.dataset.practiced).toBeUndefined();
   });
});
