import type { ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryDiagramFakeApi } from "@/lib/memory-diagrams/fake";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: async () => ({ data: { session: { access_token: "ada", user: { id: "ada" } } }, error: null }),
         onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
   }),
}));

import { MemoryDiagramEntry } from "./MemoryDiagramEntry";

const API = "https://api.example.test";
const CONTENT = "problem.synthetic-memory-diagram";
const INTERACTION = "shape.main";

function rig(fetchImpl?: typeof fetch) {
   const api = createMemoryDiagramFakeApi();
   const view = render(<MemoryDiagramEntry contentId={CONTENT} interactionId={INTERACTION} title="Synthetic request path" apiUrl={API} getAccessToken={async () => "ada"} fetch={fetchImpl ?? api.fetch} />);
   return { api, view };
}

beforeEach(() => {
   process.env.NEXT_PUBLIC_PREP_ENABLED = "true";
   process.env.NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED = "true";
   process.env.NEXT_PUBLIC_PREPARATION_MEMORY_DIAGRAM_ENABLED = "true";
   push.mockReset();
});

describe("memory diagram entry", () => {
   it("starts exactly one empty attempt with a fresh idempotency key and navigates to its canonical address", async () => {
      const { api } = rig();
      await screen.findByText("No unfinished drawing for this diagram.");
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1));
      const address = push.mock.calls[0][0] as string;
      expect(address).toMatch(/^\/progress\/drawings\/[0-9a-f-]{36}$/);
      expect(api.store.rows).toHaveLength(1);
      expect(api.store.rows[0].graph).toEqual({ schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] });
      const create = api.calls("/me/prep/preparation/memory-diagrams").find((call) => call.method === "POST");
      expect(create?.headers["idempotency-key"]).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
   });

   it("shows Continue for a matching active row from the complete bounded list", async () => {
      const api = createMemoryDiagramFakeApi();
      const row = api.seedAttempt();
      render(<MemoryDiagramEntry contentId={CONTENT} interactionId={INTERACTION} title="Synthetic request path" apiUrl={API} getAccessToken={async () => "ada"} fetch={api.fetch} />);
      const link = await screen.findByRole("link", { name: "Continue" });
      expect(link).toHaveAttribute("href", `/progress/drawings/${row.id}`);
      expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
   });

   it("uses the server active-exists answer as Continue when a start races another tab", async () => {
      const api = createMemoryDiagramFakeApi();
      render(<MemoryDiagramEntry contentId={CONTENT} interactionId={INTERACTION} title="Synthetic request path" apiUrl={API} getAccessToken={async () => "ada"} fetch={api.fetch} />);
      await screen.findByText("No unfinished drawing for this diagram.");
      const existing = api.seedAttempt();
      fireEvent.click(screen.getByRole("button", { name: "Start" }));
      await vi.waitFor(() => expect(push).toHaveBeenCalledWith(`/progress/drawings/${existing.id}`));
      expect(api.store.rows.filter((row) => row.status === "active")).toHaveLength(1);
   });


   it("explains the real active limit from the complete bounded page", async () => {
      const api = createMemoryDiagramFakeApi();
      for (let index = 0; index < 20; index += 1) api.seedAttempt({ content_id: `problem.other-${index}` });
      render(<MemoryDiagramEntry contentId={CONTENT} interactionId={INTERACTION} title="Synthetic request path" apiUrl={API} getAccessToken={async () => "ada"} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: "Start" }));
      expect(await screen.findByText("You can keep up to 20 not finished. Finish or give up on one before starting another.")).toBeInTheDocument();
   });

   it("explains the real total limit from the complete bounded page", async () => {
      const api = createMemoryDiagramFakeApi();
      for (let index = 0; index < 100; index += 1) api.seedAttempt({ content_id: `problem.other-${index}`, status: "completed" });
      render(<MemoryDiagramEntry contentId={CONTENT} interactionId={INTERACTION} title="Synthetic request path" apiUrl={API} getAccessToken={async () => "ada"} fetch={api.fetch} />);
      fireEvent.click(await screen.findByRole("button", { name: "Start" }));
      expect(await screen.findByText("You can keep 100 drawings. Delete one before starting another.")).toBeInTheDocument();
   });

   it("disappears when the server says the memory-diagram feature is off", async () => {
      const api = createMemoryDiagramFakeApi();
      const disabled: typeof fetch = async (input, init) => {
         if (String(input).includes("/memory-diagrams?") && (!init || !init.method || init.method === "GET")) {
            return new Response(JSON.stringify({ code: "preparation_feature_disabled" }), { status: 403, headers: { "content-type": "application/json" } });
         }
         return api.fetch(input, init);
      };
      rig(disabled);
      await screen.findByText("Draw this from memory");
      await vi.waitFor(() => expect(screen.queryByText("Draw this from memory")).toBeNull());
      expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Continue" })).toBeNull();
   });

   it("never guesses Start or a limit cause when the bounded list cannot be read", async () => {
      const api = createMemoryDiagramFakeApi();
      let failures = 1;
      const broken: typeof fetch = async (input, init) => {
         if (failures > 0 && String(input).includes("/memory-diagrams?") && (!init || !init.method || init.method === "GET")) {
            failures -= 1;
            return new Response("no", { status: 500 });
         }
         return api.fetch(input, init);
      };
      rig(broken);
      expect(await screen.findByText("We could not read your drawing state.")).toBeInTheDocument();
      expect(screen.queryByText(/20 not finished|100 drawings/)).toBeNull();
      expect(screen.queryByRole("button", { name: "Start" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Continue" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("No unfinished drawing for this diagram.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument();
   });
});
