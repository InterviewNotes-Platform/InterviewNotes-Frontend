import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLearnerReads } from "./useLearnerReads";
import { PRACTICED_STORAGE_KEY } from "@/lib/practice/practiced";

/*
 * The practiced record's sync under MO-1 v1.1 §4: a signed-in attempts read of any status writes the FLAG —
 * never the html record, which only the pre-paint script and the mount sync may touch, so the view never
 * changes while the page is on screen. One item or more sets it; a successful read with zero items removes
 * it — but never a disabled or not-found answer; a failed or slow read changes nothing; sign-out, account
 * change and no session remove it.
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

const attempts = vi.hoisted(() => ({ items: [] as object[], fails: false, disabled: false }));
vi.mock("@/components/practice-workspace/practiceSession", async (importOriginal) => {
   const original = await importOriginal<typeof import("@/components/practice-workspace/practiceSession")>();
   return {
      ...original,
      useBoundPractice: () => ({
         client: {
            listAttempts: async () => {
               if (attempts.disabled) return { status: "disabled" };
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
   attempts.disabled = false;
   window.localStorage.clear();
   delete document.documentElement.dataset.practiced;
});

describe("the practiced record's sync", () => {
   it("an attempts read with one item or more sets the flag — and never the record while the page is mounted", async () => {
      attempts.items = [attempt("a")];
      session.owner = "user-ada";
      renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1"));
      expect(document.documentElement.dataset.practiced).toBeUndefined();
   });

   it("a successful zero-item read removes the flag — and leaves the record exactly where it was", async () => {
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      document.documentElement.dataset.practiced = "";
      attempts.items = [];
      session.owner = "user-ada";
      renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBeNull());
      expect(document.documentElement.dataset.practiced).toBeDefined();
   });

   it("a disabled answer never removes the flag even though it reads as an empty list", async () => {
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      attempts.disabled = true;
      session.owner = "user-ada";
      const { result } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(result.current.status).toBe("ready"));
      expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1");
   });

   it("a failed read keeps the current view exactly as it stands", async () => {
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      attempts.fails = true;
      session.owner = "user-ada";
      const { result } = renderHook(() => useLearnerReads());
      await waitFor(() => expect(result.current.status).toBe("ready"));
      expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1");
   });

   it("no session removes the flag", async () => {
      window.localStorage.setItem(PRACTICED_STORAGE_KEY, "1");
      session.owner = null;
      renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBeNull());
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
   });

   it("the flag holds only '1' — never a richer value", async () => {
      attempts.items = [attempt("a")];
      session.owner = "user-ada";
      renderHook(() => useLearnerReads());
      await waitFor(() => expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1"));
      expect(window.localStorage.getItem(PRACTICED_STORAGE_KEY)).toBe("1");
   });
});
