/**
 * The two read-infrastructure behaviours the Devin Review round pinned: a sign-out must clear every
 * preparation surface (security finding), and a session expiring between pages must read as signed out,
 * never as a retryable list failure (bug finding).
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { usePaginatedRead, useSignin } from "./reads";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";

const authCallback = vi.hoisted(() => ({ current: null as null | ((event: string) => void) }));

vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: () => Promise.resolve({ data: { session: { user: { id: "tester" } } }, error: null }),
         onAuthStateChange: (callback: (event: string) => void) => {
            authCallback.current = callback;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
         },
      },
   }),
}));

describe("useSignin auth changes", () => {
   it("a sign-out after the first check turns the surface signed out — private rows never survive it", async () => {
      const { result } = renderHook(() => useSignin());
      await waitFor(() => expect(result.current).toBe("signed-in"));
      expect(authCallback.current).not.toBeNull();
      act(() => authCallback.current?.("SIGNED_OUT"));
      expect(result.current).toBe("signed-out");
   });
});

describe("usePaginatedRead session expiry between pages", () => {
   it("an unauthenticated failure while appending reads as unauthenticated, not as a retryable list failure", async () => {
      const first = { items: ["a"], total: 2 };
      const expired = new PreparationReadError("expired", { unauthenticated: true });
      const repository = { read: vi.fn() } as unknown as PreparationRepository;
      let calls = 0;
      const readPage = () => {
         calls += 1;
         return calls === 1 ? Promise.resolve(first) : Promise.reject(expired);
      };
      const { result } = renderHook(() => usePaginatedRead(repository, readPage, 0));
      await waitFor(() => expect(result.current[0].kind).toBe("ready"));
      act(() => result.current[1]());
      await waitFor(() => expect(result.current[0].kind).toBe("unauthenticated"));
   });
});
describe("usePaginatedRead deletion inside the loaded window", () => {
   it("the next page skips nothing after a loaded row is removed", async () => {
      // Server rows shift up when one is deleted; the offset the hook reads at is the loaded count, so the
      // removed row must leave the window or exactly one remaining row is skipped.
      const server = { rows: ["a", "b", "c", "d", "e"] };
      const repository = { read: vi.fn() } as unknown as PreparationRepository;
      const readPage = (_repo: PreparationRepository, offset: number) => Promise.resolve({ items: server.rows.slice(offset, offset + 2), total: server.rows.length });
      const { result } = renderHook(() => usePaginatedRead(repository, readPage, 0));
      await waitFor(() => expect(result.current[0].kind).toBe("ready"));
      act(() => result.current[1]());
      await waitFor(() => expect(result.current[0].kind === "ready" && result.current[0].items.length).toBe(4));
      // Delete "b" on the server and in the window, as the delete dialog does.
      server.rows.splice(server.rows.indexOf("b"), 1);
      act(() => result.current[2]((item) => item === "b"));
      act(() => result.current[1]());
      await waitFor(() => expect(result.current[0].kind === "ready" && result.current[0].items.length).toBe(4));
      const items = result.current[0].kind === "ready" ? result.current[0].items : [];
      expect(items).toEqual(["a", "c", "d", "e"]);
   });
});
