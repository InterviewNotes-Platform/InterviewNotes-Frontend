import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLearnerReads } from "./useLearnerReads";
import { PRACTICED_STORAGE_KEY } from "@/lib/practice/practiced";

/*
 * The practiced record's sync (the launch-layout decision): a signed-in attempts read of any status with one
 * item or more sets both flag and record in one step; a zero-item read, a sign-out, an account change and no
 * session remove both; a failed read keeps the current view exactly as it stands.
 */

const session = vi.hoisted(() => ({ owner: undefined as string | null | undefined }));
vi.mock("@/hooks/use-session-owner", () => ({ useSessionOwner: () => session.owner }));

const indexRow = { content_id: "lesson.one", type: "lesson", slug: "one", title: "Lesson one", summary: "", tags: [], access: "free", href: "/lessons/one", placements: [] };
vi.mock("@/lib/search/indexClient", () => ({
   loadSearchIndex: vi.fn(async () => ({ items: [indexRow], tracks: [] })),
}));
vi.mock("@/lib/prep-flag", () => ({ prepEnabled: () => false, prepApiUrl: () => null }));
vi.mock("@/lib/practice-flag", () => ({ practiceEnabled: () => true }));
vi.mock("@/lib/preparation/flag", () => ({ preparationExperienceEnabled: () => false }));
vi.mock("@/lib/preparation/client", () => ({ preparationRepository: () => null }));
vi.mock("@/components/layout/usePremiumEntitlement", () => ({ usePremiumEntitlement: () => "free" }));

const attempts = vi.hoisted(() => ({ items: [] as object[], fails: false }));
vi.mock("@/components/practice-workspace/practiceSession", async (importOriginal) => {
   const original = await importOriginal<typeof import("@/components/practice-workspace/practiceSession")>();
   return {
      ...original,
      useBoundPractice: () => ({
         client: {
            listAttempts: async () => {
               if (attempts.fails) return { status: "error" };
               return { status: "ok", data: { items: attempts.items, next_cursor: null } };
            },
         },
         signal: new AbortController().signal,
      }),
   };
});

function attempt(id: string) {
   return { id, content_id: `problem.${id}`, status: "active", stages_done: 1, stages_total: 4, updated_at: new Date().toISOString() };
}

beforeEach(() => {
   session.owner = undefined;
   attempts.items = [];
   attempts.fails = false;
   window.localStorage.clear();
   delete document.documentElement.dataset.practiced;
});

describe("the practiced record's sync", () => {
   it("an attempts read with one item or more sets both flag and record", async () => {
      attempts.items = [attempt("a")];
      session.owner = "user-ada";
      renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1"));
      expect(document.documentElement.dataset.practiced).toBeDefined();
   });

   it("a zero-item read removes both", async () => {
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      document.documentElement.dataset.practiced = "";
      attempts.items = [];
      session.owner = "user-ada";
      renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBeNull());
      expect(document.documentElement.dataset.practiced).toBeUndefined();
   });

   it("a failed read keeps the current view exactly as it stands", async () => {
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      document.documentElement.dataset.practiced = "";
      attempts.fails = true;
      session.owner = "user-ada";
      const { result } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(result.current.status).toBe("ready"));
      expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1");
      expect(document.documentElement.dataset.practiced).toBeDefined();
   });

   it("no session removes both", async () => {
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      document.documentElement.dataset.practiced = "";
      session.owner = null;
      renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBeNull());
      expect(document.documentElement.dataset.practiced).toBeUndefined();
   });

   it("an account change removes both at once, and the new account's own zero read keeps them off", async () => {
      attempts.items = [attempt("a")];
      session.owner = "user-ada";
      const { rerender } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1"));
      attempts.items = [];
      session.owner = "user-ben";
      rerender();
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBeNull());
      expect(document.documentElement.dataset.practiced).toBeUndefined();
   });

   it("the flag holds only '1' — never a richer value", async () => {
      attempts.items = [attempt("a")];
      session.owner = "user-ada";
      renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1"));
      expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1");
   });
});
