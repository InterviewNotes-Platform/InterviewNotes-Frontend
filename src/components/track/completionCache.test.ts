import { beforeEach, describe, expect, it } from "vitest";
import { cachedCompletion, claimCompletions, completionSession, forgetCompletions, rememberCompletion } from "./completionCache";
import { publishCompletion } from "./completionEvents";

beforeEach(() => forgetCompletions());

const jwt = (sub: string, issued: number) => `head.${btoa(JSON.stringify({ sub, iat: issued }))}.sig`;

describe("completion cache across sessions", () => {
   it("treats a refreshed token as the same learner, and another user's as a handover", () => {
      claimCompletions(jwt("ada", 1));
      const asked = completionSession();
      claimCompletions(jwt("ada", 2));
      rememberCompletion("lesson.a", true, asked);
      expect(cachedCompletion("lesson.a")).toBe(true);
      claimCompletions(jwt("grace", 3));
      expect(cachedCompletion("lesson.a")).toBeUndefined();
   });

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
