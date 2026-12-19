import { beforeEach, describe, expect, it } from "vitest";
import { cachedCompletion, claimCompletions, completionLearner, forgetCompletions, rememberCompletion } from "./completionCache";
import { publishCompletion } from "./completionEvents";

beforeEach(() => forgetCompletions());

const jwt = (sub: string, issued: number) => `head.${btoa(JSON.stringify({ sub, iat: issued }))}.sig`;

describe("completion cache across sessions", () => {
   it("treats a refreshed token as the same learner, and another user's as a handover", () => {
      claimCompletions(jwt("ada", 1));
      const asker = completionLearner();
      claimCompletions(jwt("ada", 2));
      rememberCompletion("lesson.a", true, asker);
      expect(cachedCompletion("lesson.a")).toBe(true);
      claimCompletions(jwt("grace", 3));
      expect(cachedCompletion("lesson.a")).toBeUndefined();
   });

   it.each([
      ["another learner", ["grace"]],
      ["a sign-out and then another learner", [null, "grace"]],
   ])("drops an answer asked before %s claimed", (_who, claims) => {
      claimCompletions("ada");
      const asker = completionLearner();
      claims.forEach((token) => claimCompletions(token));
      rememberCompletion("lesson.a", true, asker);
      publishCompletion("lesson.b", true, asker);
      expect(cachedCompletion("lesson.a")).toBeUndefined();
      expect(cachedCompletion("lesson.b")).toBeUndefined();
   });

   it("drops an answer whose asker was never the one to claim, even as the first claim", () => {
      claimCompletions("grace");
      publishCompletion("lesson.a", true, "ada");
      expect(cachedCompletion("lesson.a")).toBeUndefined();
      publishCompletion("lesson.b", true, "grace");
      expect(cachedCompletion("lesson.b")).toBe(true);
   });
});
