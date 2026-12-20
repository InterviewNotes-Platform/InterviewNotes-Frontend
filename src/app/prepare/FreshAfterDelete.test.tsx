import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StoryBank } from "@/components/prepare/stories/StoryBank";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import PrepareLayout from "./layout";
import { PrepareWorkspace } from "./PrepareWorkspace";

// DEF-043: the preparation screens open in another tab when everything is deleted.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/prepare" }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: async () => ({ data: { session: null } }),
         onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      },
   }),
}));

const BASE = "https://api.example.test";

async function learner() {
   const api = createFakePrepApi({ continuity: true });
   const token = api.signIn("ada");
   const getAccessToken = async () => token;
   const client = createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch });
   const elsewhere = async () => {
      await client.deleteAll();
      new BroadcastChannel("in:data-deleted").postMessage("deleted");
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));
   };
   return { api, client, props: { apiUrl: BASE, getAccessToken, fetch: api.fetch }, elsewhere };
}

describe("a Delete all made in another tab", () => {
   it("takes the deleted answer off the open workspace", async () => {
      const { client, props, elsewhere } = await learner();
      const created = await client.createAnswer({ source: "custom", question_snapshot: "A deleted question", framework: "star" });
      expect(created.status).toBe("ok");
      render(
         <PrepareLayout>
            <PrepareWorkspace {...props} />
         </PrepareLayout>
      );
      await waitFor(() => expect(screen.getAllByText("A deleted question").length).toBeGreaterThan(0));

      await elsewhere();

      await waitFor(() => expect(screen.queryByText("A deleted question")).not.toBeInTheDocument());
   });

   it("takes the deleted story off the open story bank", async () => {
      const { client, props, elsewhere } = await learner();
      const created = await client.createStory({ title: "A deleted story", framework: "star" });
      expect(created.status).toBe("ok");
      render(
         <PrepareLayout>
            <StoryBank {...props} />
         </PrepareLayout>
      );
      await screen.findByText("A deleted story");

      await elsewhere();

      await waitFor(() => expect(screen.queryByText("A deleted story")).not.toBeInTheDocument());
   });
});
