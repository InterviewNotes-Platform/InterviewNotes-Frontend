import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { YourData } from "@/app/prepare/data/YourData";
import { forgetItemStateAvailability } from "@/components/prepare/reader/itemStateAvailable";
import { ReaderControls } from "@/components/prepare/reader/ReaderControls";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { CompletionMarksProvider, useCompletionMark } from "./CompletionMarks";
import { cachedCompletion, forgetCompletions } from "./completionCache";

// DEF-043: Delete all in one tab, with another tab open. The other tab is a second end of the browser's channel.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/lessons/alpha" }));

const BASE = "https://api.example.test";
const CHANNEL = "in:data-deleted";
const ITEM = "lesson.alpha";
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));

function Row() {
   return <p data-testid="row">{useCompletionMark(ITEM) ?? "unknown"}</p>;
}

async function learner(options: { completedList?: boolean } = {}) {
   const api = createFakePrepApi({ continuity: true, ...options });
   const token = api.signIn("ada");
   const getAccessToken = async () => token;
   const client = createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch });
   await client.updateItemState(ITEM, { version: 0, completed: true, note: "A private note" });
   const elsewhere = async () => {
      await client.deleteAll();
      new BroadcastChannel(CHANNEL).postMessage("deleted");
      await settle();
   };
   return { api, getAccessToken, client, elsewhere };
}

beforeEach(() => {
   forgetItemStateAvailability();
   forgetCompletions();
});

describe("a Delete all made in another tab", () => {
   it.each([
      ["from the completed list", true],
      ["read item by item", false],
   ])("clears completion marks %s", async (_case, completedList) => {
      const { api, getAccessToken, elsewhere } = await learner({ completedList });
      render(
         <CompletionMarksProvider apiUrl={BASE} getAccessToken={getAccessToken} fetch={api.fetch}>
            <Row />
         </CompletionMarksProvider>
      );
      await waitFor(() => expect(screen.getByTestId("row")).toHaveTextContent(/^complete$/));

      await elsewhere();

      await waitFor(() => expect(screen.getByTestId("row")).toHaveTextContent(/^incomplete$/));
      expect(cachedCompletion(ITEM)).not.toBe(true);
   });

   it("takes the deleted completion and note off an open reader without writing anything back", async () => {
      const { api, getAccessToken, client, elsewhere } = await learner();
      render(<ReaderControls contentId={ITEM} apiUrl={BASE} getAccessToken={getAccessToken} fetch={api.fetch} />);
      const complete = () => screen.getByRole("button", { name: "Mark complete" });
      await waitFor(() => expect(complete()).toHaveAttribute("aria-pressed", "true"));

      await elsewhere();

      await waitFor(() => expect(complete()).toHaveAttribute("aria-pressed", "false"));
      expect(screen.queryByText("Has a note")).not.toBeInTheDocument();
      // No visit is recorded for a page that was already open, so the deletion leaves no new row.
      const after = await client.getItemState(ITEM);
      expect(after).toMatchObject({ status: "ok", data: { version: 0, last_visited_at: null } });
   });
});

describe("the Delete all screen", () => {
   it("tells the other tabs once the server confirms", async () => {
      const { api, getAccessToken } = await learner();
      const heard = vi.fn();
      const otherTab = new BroadcastChannel(CHANNEL);
      otherTab.addEventListener("message", heard);
      render(<YourData apiUrl={BASE} getAccessToken={getAccessToken} fetch={api.fetch} saveFile={vi.fn()} />);
      await waitFor(() => expect(screen.getByRole("button", { name: "Delete all my data…" })).toBeEnabled());
      fireEvent.click(screen.getByRole("button", { name: "Delete all my data…" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete everything" }));
      await screen.findByText(/The server confirmed/);
      await waitFor(() => expect(heard).toHaveBeenCalledTimes(1));
      otherTab.close();
   });
});
