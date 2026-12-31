import type { ComponentProps } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryDiagramFakeApi } from "@/lib/memory-diagrams/fake";

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn() }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
const auth = vi.hoisted(() => ({ user: "ada", listeners: new Set<(event: string, session: { user: { id: string } } | null) => void>() }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: async () => ({ data: { session: { access_token: auth.user, user: { id: auth.user } } }, error: null }),
         onAuthStateChange: (listener: (event: string, session: { user: { id: string } } | null) => void) => {
            auth.listeners.add(listener);
            return { data: { subscription: { unsubscribe: () => auth.listeners.delete(listener) } } };
         },
      },
   }),
}));
function authEvent(event: string, user: string | null) {
   for (const listener of auth.listeners) listener(event, user ? { user: { id: user } } : null);
}

import { MemoryDrawingsList } from "./MemoryDrawingsList";

const API = "https://api.example.test";

function titledFetch(api: ReturnType<typeof createMemoryDiagramFakeApi>): typeof fetch {
   return async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/catalog/items/problem/synthetic-memory-diagram/meta")) return Response.json({ title: "Synthetic memory problem" });
      if (url.includes("/catalog/items/")) return new Response("missing", { status: 404 });
      return api.fetch(input, init);
   };
}

beforeEach(() => {
   refresh.mockReset();
   auth.user = "ada";
});

describe("Your drawings", () => {
   it("lists active, finished and given-up rows in server order with words, titles and ordinary bounds", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: "00000000-0000-4000-8000-000000000001", status: "active", updated_at: "2026-12-30T10:00:00.000Z" });
      api.seedAttempt({ id: "00000000-0000-4000-8000-000000000002", status: "completed", updated_at: "2026-12-30T11:00:00.000Z", completed_at: "2026-12-30T11:00:00.000Z" });
      api.seedAttempt({ id: "00000000-0000-4000-8000-000000000003", status: "abandoned", content_id: "problem.withdrawn-example", updated_at: "2026-12-30T12:00:00.000Z", abandoned_at: "2026-12-30T12:00:00.000Z" });
      render(<MemoryDrawingsList apiUrl={API} getAccessToken={async () => "ada"} fetch={titledFetch(api)} />);
      expect(await screen.findByText("You can keep 100 drawings, and up to 20 not finished.")).toBeInTheDocument();
      expect(await screen.findAllByText("Synthetic memory problem")).toHaveLength(2);
      expect(screen.getAllByText("Not finished", { exact: false }).length).toBeGreaterThan(0);
      expect(screen.getAllByText("Finished", { exact: false }).length).toBeGreaterThan(0);
      expect(screen.getAllByText("Gave up", { exact: false }).length).toBeGreaterThan(0);
      expect(screen.getByText("A diagram that is not available now")).toBeInTheDocument();
      expect(screen.queryByText(/problem\.withdrawn-example|shape\.main/)).toBeNull();
      const items = screen.getAllByRole("listitem");
      expect(within(items[0]).getByText("Gave up", { exact: false })).toBeInTheDocument();
      expect(within(items[1]).getByText("Finished", { exact: false })).toBeInTheDocument();
      expect(within(items[2]).getByText("Not finished", { exact: false })).toBeInTheDocument();
   });

   it("deletes only after one explicit confirmation", async () => {
      const api = createMemoryDiagramFakeApi();
      const row = api.seedAttempt();
      render(<MemoryDrawingsList apiUrl={API} getAccessToken={async () => "ada"} fetch={titledFetch(api)} />);
      fireEvent.click(await screen.findByRole("button", { name: /Delete: Synthetic memory problem/ }));
      expect(api.store.rows).toHaveLength(1);
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      await vi.waitFor(() => expect(api.store.rows.find((candidate) => candidate.id === row.id)).toBeUndefined());
      await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
   });

   it("closes the confirmation and shows the failure when delete cannot complete", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt();
      const base = titledFetch(api);
      const failingDelete: typeof fetch = async (input, init) => {
         if ((init?.method ?? "GET") === "DELETE") throw new TypeError("synthetic offline delete");
         return base(input, init);
      };
      render(<MemoryDrawingsList apiUrl={API} getAccessToken={async () => "ada"} fetch={failingDelete} />);
      fireEvent.click(await screen.findByRole("button", { name: /Delete: Synthetic memory problem/ }));
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      expect(await screen.findByText("We could not delete that drawing. Try again.")).toBeInTheDocument();
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(api.store.rows).toHaveLength(1);
   });

   it("shows the approved empty state without inventing a drawing", async () => {
      const api = createMemoryDiagramFakeApi();
      render(<MemoryDrawingsList apiUrl={API} getAccessToken={async () => "ada"} fetch={api.fetch} />);
      expect(await screen.findByRole("heading", { name: "No drawings yet" })).toBeInTheDocument();
      expect(screen.getByText(/Open a diagram in a Problem or a Lesson/)).toBeInTheDocument();
   });

   it("never reuses one account's rows while another account is read", async () => {
      const api = createMemoryDiagramFakeApi();
      api.seedAttempt({ id: "00000000-0000-4000-8000-000000000001", status: "active" });
      render(<MemoryDrawingsList apiUrl={API} getAccessToken={async () => "ada"} fetch={titledFetch(api)} />);
      expect(await screen.findByText("Synthetic memory problem")).toBeInTheDocument();
      act(() => authEvent("SIGNED_IN", "ada"));
      expect(await screen.findByText("Synthetic memory problem")).toBeInTheDocument();
      api.store.rows = [];
      auth.user = "bob";
      act(() => authEvent("SIGNED_IN", "bob"));
      expect(screen.queryByText("Synthetic memory problem")).toBeNull();
      expect(await screen.findByRole("heading", { name: "No drawings yet" })).toBeInTheDocument();
   });
});
