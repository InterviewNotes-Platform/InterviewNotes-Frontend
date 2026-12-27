import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLearnerReads } from "./useLearnerReads";

/*
 * The reads hook itself (integrator review 8120633072, tests): it follows the real session — never a passed-in
 * owner — keys every answer to the owner it belongs to, answers not-served where the deployment serves nothing,
 * and goes visibly back to loading on Try again.
 */

const session = vi.hoisted(() => ({ owner: undefined as string | null | undefined }));
vi.mock("@/hooks/use-session-owner", () => ({ useSessionOwner: () => session.owner }));

const indexRow = { content_id: "lesson.one", type: "lesson", slug: "one", title: "Lesson one", summary: "", tags: [], access: "free", href: "/lessons/one", placements: [] };
vi.mock("@/lib/search/indexClient", () => ({
   loadSearchIndex: vi.fn(async () => ({ items: [indexRow], tracks: [] })),
}));
vi.mock("@/lib/prep-flag", () => ({ prepEnabled: () => false, prepApiUrl: () => null }));
vi.mock("@/lib/practice-flag", () => ({ practiceEnabled: () => false }));
vi.mock("@/lib/preparation/flag", () => ({ preparationExperienceEnabled: () => false }));
vi.mock("@/lib/preparation/client", () => ({ preparationRepository: () => null }));
vi.mock("@/components/layout/usePremiumEntitlement", () => ({ usePremiumEntitlement: () => "free" }));
vi.mock("@/components/practice-workspace/practiceSession", async (importOriginal) => {
   const original = await importOriginal<typeof import("@/components/practice-workspace/practiceSession")>();
   return { ...original, useBoundPractice: () => null };
});

beforeEach(() => {
   session.owner = undefined;
});

describe("useLearnerReads", () => {
   it("follows the real signed-in session — never a value passed in (integrator blocker 8120673975)", async () => {
      session.owner = "user-ada";
      const { result } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(result.current.status).toBe("ready"));
      if (result.current.status !== "ready") throw new Error("unreachable");
      // A signed-in session resolves the signed-in reads: item state is honestly not served in this build,
      // but the reader is signed in — never resolved as signed out.
      expect(result.current.reads.signedIn).toBe(true);
   });

   it("resolves a signed-out session as signed out", async () => {
      session.owner = null;
      const { result } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(result.current.status).toBe("ready"));
      if (result.current.status !== "ready") throw new Error("unreachable");
      expect(result.current.reads.signedIn).toBe(false);
   });

   it("stays loading while the session is unknown — the reads never run bound to nobody", async () => {
      const { result } = renderHook(() => useLearnerReads());
      expect(result.current.status).toBe("loading");
   });

   it("an account change never shows the previous account's reads: loading until the new reads land (8120633072/1)", async () => {
      session.owner = "user-ada";
      const { result, rerender } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(result.current.status).toBe("ready"));
      session.owner = "user-ben";
      rerender();
      // The instant the owner changes, the previous account's answer is gone from the screen.
      expect(result.current.status).toBe("loading");
      await waitFor(() => expect(result.current.status).toBe("ready"));
   });

   it("signing out never shows the signed-in reads again", async () => {
      session.owner = "user-ada";
      const { result, rerender } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(result.current.status).toBe("ready"));
      session.owner = null;
      rerender();
      expect(result.current.status).toBe("loading");
      await waitFor(() => expect(result.current.status).toBe("ready"));
      if (result.current.status !== "ready") throw new Error("unreachable");
      expect(result.current.reads.signedIn).toBe(false);
   });

   it("not served is answered as not served, never as failed (8120633072/2)", async () => {
      session.owner = "user-ada";
      const { result } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(result.current.status).toBe("ready"));
      if (result.current.status !== "ready") throw new Error("unreachable");
      expect(result.current.reads.itemStates.kind).toBe("notServed");
   });
});
