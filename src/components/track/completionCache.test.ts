import { beforeEach, describe, expect, it } from "vitest";
import { cachedCompletion, claimCompletions, completionSession, forgetCompletions, rememberCompletion } from "./completionCache";
import { publishCompletion } from "./completionEvents";

beforeEach(() => forgetCompletions());

describe("completion cache across sessions", () => {
   it("keeps an answer asked before the first claim", () => {
      const asked = completionSession();
      claimCompletions("ada");
      rememberCompletion("lesson.a", true, asked);
      expect(cachedCompletion("lesson.a")).toBe(true);
   });

   it.each([
      ["another learner", ["grace"]],
      ["a sign-out and then another learner", [null, "grace"]],
   ])("drops an answer asked before %s claimed", (_who, claims) => {
      claimCompletions("ada");
      const asked = completionSession();
      claims.forEach((token) => claimCompletions(token));
      rememberCompletion("lesson.a", true, asked);
      expect(cachedCompletion("lesson.a")).toBeUndefined();
      publishCompletion("lesson.b", true);
      expect(cachedCompletion("lesson.b")).toBe(claims.at(-1) ? true : undefined);
   });
});
