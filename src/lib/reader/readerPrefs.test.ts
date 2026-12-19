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
});

describe("in_reader_prefs", () => {
   it("round-trips every mode and size, auto included", () => {
      for (const mode of ["study", "read"] as const) {
         for (const chosenSize of [null, ...READ_SIZES]) {
            expect(parseReaderPrefs(serializeReaderPrefs({ mode, chosenSize }))).toEqual({ mode, chosenSize });
         }
      }
      expect(serializeReaderPrefs({ mode: "read", chosenSize: null })).toBe("v1.read.auto");
      expect(serializeReaderPrefs({ mode: "study", chosenSize: 21.5 })).toBe("v1.study.21.5");
   });

   it.each([undefined, "", "v2.read.auto", "v1.focus.auto", "v1.read.18", "v1.read", "v1.read.21.5.x", " v1.read.auto", "v1.read.215"])(
      "ignores %j as a whole",
      (value) => expect(parseReaderPrefs(value)).toEqual(DEFAULT_READER_PREFS)
   );

   it("reads the request's cookie by name", () => {
      expect(readReaderPrefs({ get: (name) => (name === "in_reader_prefs" ? { value: "v1.read.19.5" } : undefined) })).toEqual({ mode: "read", chosenSize: 19.5 });
      expect(readReaderPrefs({ get: () => undefined })).toEqual(DEFAULT_READER_PREFS);
   });

   it("writes the one cookie, and only a tab that has written it reads it back over the served value", () => {
      const served = { mode: "study", chosenSize: null } as const;
      document.cookie = "in_reader_prefs=v1.read.auto; Path=/";
      expect(initialReaderPrefs(served)).toBe(served);
      writeReaderPrefs({ mode: "read", chosenSize: null });
      expect(document.cookie).toBe("in_reader_prefs=v1.read.auto");
      expect(initialReaderPrefs(served)).toEqual({ mode: "read", chosenSize: null });
   });
});
