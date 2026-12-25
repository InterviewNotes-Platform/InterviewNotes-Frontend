import { afterEach, describe, expect, it } from "vitest";
import {
   DEFAULT_READER_PREFS,
   forgetWrittenReaderPrefs,
   initialReaderPrefs,
   parseReaderPrefs,
   READ_SIZES,
   readReaderPrefs,
   serializeReaderPrefs,
   writeReaderPrefs,
} from "./readerPrefs";

afterEach(() => {
   forgetWrittenReaderPrefs();
   document.cookie = "in_reader_prefs=; Path=/; Max-Age=0";
   delete document.documentElement.dataset.readerSidebarOverride;
});

describe("in_reader_prefs", () => {
   it("round-trips every mode, size and fold, auto included", () => {
      for (const mode of ["study", "read"] as const) {
         for (const chosenSize of [null, ...READ_SIZES]) {
            for (const sidebar of [null, "open", "closed"] as const) {
               expect(parseReaderPrefs(serializeReaderPrefs({ mode, chosenSize, sidebar }))).toEqual({ mode, chosenSize, sidebar });
            }
         }
      }
      expect(serializeReaderPrefs({ mode: "read", chosenSize: null, sidebar: null })).toBe("v1.read.auto.auto");
      expect(serializeReaderPrefs({ mode: "study", chosenSize: 21.5, sidebar: "open" })).toBe("v1.study.21.5.open");
   });

   it("reads a three-part value from before the fold was stored as never chosen", () => {
      expect(parseReaderPrefs("v1.read.auto")).toEqual({ mode: "read", chosenSize: null, sidebar: null });
      expect(parseReaderPrefs("v1.study.19.5")).toEqual({ mode: "study", chosenSize: 19.5, sidebar: null });
   });

   it.each([undefined, "", "v2.read.auto", "v1.focus.auto", "v1.read.18", "v1.read", "v1.read.21.5.x", " v1.read.auto", "v1.read.215", "v1.read.auto.folded"])(
      "ignores %j as a whole",
      (value) => expect(parseReaderPrefs(value)).toEqual(DEFAULT_READER_PREFS)
   );

   it("mirrors the fold onto <html> when written, so statically rendered pages in this tab adopt it (N2)", () => {
      writeReaderPrefs({ mode: "study", chosenSize: null, sidebar: "closed" });
      expect(document.documentElement.dataset.readerSidebarOverride).toBe("closed");
      writeReaderPrefs({ mode: "study", chosenSize: null, sidebar: "open" });
      expect(document.documentElement.dataset.readerSidebarOverride).toBe("open");
      writeReaderPrefs({ mode: "study", chosenSize: null, sidebar: null });
      expect(document.documentElement.dataset.readerSidebarOverride).toBeUndefined();
   });

   it("reads the request's cookie by name", () => {
      expect(readReaderPrefs({ get: (name) => (name === "in_reader_prefs" ? { value: "v1.read.19.5.open" } : undefined) })).toEqual({ mode: "read", chosenSize: 19.5, sidebar: "open" });
      expect(readReaderPrefs({ get: () => undefined })).toEqual(DEFAULT_READER_PREFS);
   });

   it("writes the one cookie, and only a tab that has written it reads it back over the served value", () => {
      const served = { mode: "study", chosenSize: null, sidebar: null } as const;
      document.cookie = "in_reader_prefs=v1.read.auto.closed; Path=/";
      expect(initialReaderPrefs(served)).toBe(served);
      writeReaderPrefs({ mode: "read", chosenSize: null, sidebar: "closed" });
      expect(document.cookie).toBe("in_reader_prefs=v1.read.auto.closed");
      expect(initialReaderPrefs(served)).toEqual({ mode: "read", chosenSize: null, sidebar: "closed" });
   });
});
