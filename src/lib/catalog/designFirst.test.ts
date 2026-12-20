import { describe, expect, it } from "vitest";
import { isDesignFirstTrackSlug, isWorkedDesignEntry } from "./designFirst";

describe("design-first Tracks", () => {
   it("uses design-first paths for exactly the five system-design families", () => {
      for (const slug of ["genai-system-design", "llm-inference-and-serving", "production-ai-agents-and-evaluation", "ml-infrastructure-and-mlops-system-design", "applied-ml-system-design"]) {
         expect(isDesignFirstTrackSlug(slug)).toBe(true);
      }
      for (const slug of ["ml-and-ai-coding", "behavioral-interview-preparation", "a-new-track"]) expect(isDesignFirstTrackSlug(slug)).toBe(false);
   });

   it("keeps interim worked-design identity on the existing Problem type until progress_role exists", () => {
      expect(isWorkedDesignEntry({ type: "problem" })).toBe(true);
      expect(isWorkedDesignEntry({ type: "lesson" })).toBe(false);
      expect(isWorkedDesignEntry({ type: "knowledge" })).toBe(false);
   });
});
