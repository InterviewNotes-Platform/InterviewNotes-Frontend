import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cachedCompletion, claimCompletions, forgetCompletions } from "@/components/track/completionCache";
import { CompletionMarksProvider, useCompletionMark } from "@/components/track/CompletionMarks";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { forgetItemStateAvailability } from "./itemStateAvailable";
import { ReaderControls } from "./ReaderControls";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/lessons/alpha" }));

const BASE = "https://api.example.test";
const [CURRENT, OTHER] = ["lesson.alpha", "lesson.gamma"];

function Row({ id }: { id: string }) {
   return <p data-testid={id}>{useCompletionMark(id) ?? "unknown"}</p>;
}

/** Ada's completed current item, with the reader's own requests for it held until `release`. */
async function setup() {
   const api = createFakePrepApi({ continuity: true });
   const session = { token: api.signIn("ada") };
   const getAccessToken = async () => session.token;
   await createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch }).updateItemState(CURRENT, { version: 0, completed: true });
   const held: (() => void)[] = [];
   let answered = 0;
   const slow = (async (input, init) => {
      const response = await api.fetch(input, init);
      if (String(input).includes(CURRENT)) await new Promise<void>((resolve) => held.push(resolve));
      answered += 1;
      return response;
   }) as typeof fetch;
   const props = { apiUrl: BASE, getAccessToken };
   const reader = <ReaderControls contentId={CURRENT} {...props} fetch={slow} />;
   const page = (
      <CompletionMarksProvider {...props} fetch={api.fetch} skip={CURRENT}>
         <Row id={CURRENT} />
         <Row id={OTHER} />
         {reader}
      </CompletionMarksProvider>
   );
   const release = async () => {
      const before = answered;
      await act(async () => held.splice(0).forEach((resolve) => resolve()));
      await waitFor(() => expect(answered).toBeGreaterThan(before));
      await settle();
   };
   return { api, session, page, reader, held, release };
}

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

beforeEach(() => {
   forgetItemStateAvailability();
   forgetCompletions();
});

describe("whose completion the reader reports", () => {
   it("drops a read begun before any claim once another learner is signed in, even as the first to claim", async () => {
      const { api, session, reader, held, release } = await setup();
      // The reader alone: nothing has claimed the cache when its read goes out. It stays open while the account changes.
      render(reader);
      await waitFor(() => expect(held.length).toBeGreaterThan(0));
      session.token = api.signIn("grace");
      claimCompletions(session.token);
      render(
         <CompletionMarksProvider apiUrl={BASE} getAccessToken={async () => session.token} fetch={api.fetch} skip={CURRENT}>
            <Row id={CURRENT} />
         </CompletionMarksProvider>
      );
      await release();
      expect(cachedCompletion(CURRENT)).toBeUndefined();
      expect(screen.getByTestId(CURRENT)).toHaveTextContent("unknown");
   });

   it("still ticks the current item when the first claim lands while its read is out", async () => {
      const { page, held, release } = await setup();
      render(page);
      // The other row's read shows the claim has landed; the current item's answer is still out.
      await waitFor(() => expect(screen.getByTestId(OTHER)).toHaveTextContent("incomplete"));
      await waitFor(() => expect(held.length).toBeGreaterThan(0));
      expect(screen.getByTestId(CURRENT)).toHaveTextContent("unknown");
      await release();
      await waitFor(() => expect(screen.getByTestId(CURRENT)).toHaveTextContent(/^complete$/));
      expect(cachedCompletion(CURRENT)).toBe(true);
   });
});
